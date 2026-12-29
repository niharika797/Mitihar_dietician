from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
import re
from datetime import date
from decimal import Decimal
from typing import Literal

from sqlalchemy import and_, select, func, or_, delete as sa_delete, update as sa_update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import selectinload

from ..services.diet_plan_service import visible_combos, visible_plan
from ..core.clock import local_today
from ..services.user_service import get_current_user
from ..models.db_models import (
    Patient, WeeklyCombo,
    PatientDishPreferences, PatientMealChoice, PatientMealChoiceDish, FoodItem,
    RecipeIngredient, Ingredient, PatientPantry,
)
from ..services.diet_plan_service import DietPlanService
from ..services.meal_generator.meal_generator import is_staple
from ..services.dish_safety import dish_conflicts, label_problem, matches, restrictions
from ..services.ingredient_habits import load_habits
from ..services.progress_service import nutrition_by_day
from ..core.database import get_db

router = APIRouter()


def _norm_name(s: str) -> str:
    """Normalize an ingredient name for pantry↔recipe matching (collapse case + whitespace)."""
    return " ".join(str(s).strip().lower().split())


# "Has it" = ticked, and not used up. NULL means "have it, amount unknown". Defined once so
# coverage ranking, the pantry catalogue and the shopping list can never disagree.
_PANTRY_IN_STOCK = and_(PatientPantry.in_stock, or_(PatientPantry.quantity_g.is_(None), PatientPantry.quantity_g > 0))

# Serving multipliers per bowl size. MUST stay in sync with BOWL_FACTORS in
# mitihar-patient-app/app/meals/combo-detail.tsx — the app scales the calories it
# displays by these, and the pantry deduction below scales ingredient grams by
# the same factor, so a drift would silently mis-bill stock.
BOWL_FACTORS: dict[str, float] = {"small": 0.75, "medium": 1.0, "large": 1.25}



def _food_ids(dishes: list[dict] | None) -> list[int]:
    return [fid for d in dishes or [] if (fid := d.get("food_id"))]


def _scaled(dish: dict) -> float:
    return float(dish.get("scaled_calories", dish.get("calories", 0)) or 0)


def _portion(dishes: list[dict]) -> float:
    """How big the planned portions are compared with one standard serving of each dish."""
    standard = sum(float(d.get("calories", 0) or 0) for d in dishes)
    return sum(map(_scaled, dishes)) / standard if standard else 1.0


# ─── GET /api/v1/meal-plan/week ──────────────────────────────────────────

@router.get("/week")
async def get_week_plan(
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """The week's combinations, by day and meal, that this patient can choose from."""
    from collections import defaultdict

    rec, waiting = await visible_plan(session, current_user)
    if rec is None and not waiting:
        raise HTTPException(status_code=404, detail="No active meal plan found")
    if rec is None:
        return {
            "generation_version": 2,
            "approval_status": "pending",
            "message": "Plan awaiting doctor approval",
            "days": [],
        }
    combos = await visible_combos(session, current_user, rec.id)

    prefs_result = await session.execute(
        select(PatientDishPreferences.food_item_id)
        .where(
            PatientDishPreferences.patient_id == current_user.id,
            PatientDishPreferences.preference_type == "pin",
        )
    )
    pinned_ids: set = {row[0] for row in prefs_result}

    # ── Pantry coverage (pantry-first): rank combos by how much the patient can already cook.
    # Match by NORMALIZED NAME (not ingredient_id) to survive same-name/different-id dup rows.
    # Staples excluded via substring is_staple (exact-match undercounts badly: 6.8 vs 4.3/dish).
    pantry_rows = await session.execute(
        select(Ingredient.name)
        .join(PatientPantry, PatientPantry.ingredient_id == Ingredient.id)
        .where(PatientPantry.patient_id == current_user.id, _PANTRY_IN_STOCK)
    )
    pantry_names = {_norm_name(r[0]) for r in pantry_rows}

    # "Your usual": options containing an ingredient the patient has kept choosing. Needs 3+ weeks of
    # summaries; the pantry alone does not set it (it already drives `coverage`).
    habits = await load_habits(session, current_user.id)
    usual_names = habits.usual_names if habits.weeks >= 3 else frozenset()

    all_food_ids = {fid for combo in combos for fid in _food_ids(combo.dishes)}
    dish_reqs: dict = defaultdict(set)   # food_id -> {non-staple normalized ingredient names}
    if all_food_ids:
        ri_rows = await session.execute(
            select(RecipeIngredient.food_item_id, Ingredient.name)
            .join(Ingredient, Ingredient.id == RecipeIngredient.ingredient_id)
            .where(RecipeIngredient.food_item_id.in_(all_food_ids))
        )
        for fid, nm in ri_rows:
            if not is_staple(nm):
                dish_reqs[fid].add(_norm_name(nm))

    days_map: dict = defaultdict(lambda: defaultdict(list))
    min_date = None

    for combo in combos:
        date_str = str(combo.slot_date)
        if min_date is None or date_str < min_date:
            min_date = date_str
        dishes_out = []
        pinned_dish_ids = []
        for dish in (combo.dishes or []):
            fid = dish.get("food_id")
            if fid and fid in pinned_ids:
                pinned_dish_ids.append(fid)
            dishes_out.append({
                "food_item_id": fid,
                "recipe_name": dish.get("recipe_name", ""),
                "slot_type": dish.get("slot_type", ""),
                "calories": round(_scaled(dish), 1),
                "doctor_note": dish.get("doctor_note"),
            })
        required = set().union(*(dish_reqs.get(fid, set()) for fid in _food_ids(combo.dishes)))
        have = required & pantry_names
        missing = sorted(required - have)
        days_map[date_str][combo.meal_type].append({
            "combo_id": combo.id,
            "combo_index": combo.combo_index,
            "dishes": dishes_out,
            "total_calories": float(combo.total_calories or 0),
            "contains_doctor_pick": bool(pinned_dish_ids),
            "pinned_dish_ids": pinned_dish_ids,
            "coverage": round(len(have) / len(required), 3) if required else 0.0,
            "have_count": len(have),
            "required_count": len(required),
            "missing_ingredients": missing[:5],
            "cookable": bool(required) and not missing,
            "is_usual": bool(required & usual_names),
        })

    days = []
    for date_str in sorted(days_map.keys()):
        day_meals: dict = {}
        for mt in ("Breakfast", "Lunch", "Dinner"):
            # Pantry-first: highest coverage first, stable on combo_index.
            slot_combos = sorted(
                days_map[date_str].get(mt, []),
                key=lambda c: (-c["coverage"], c["combo_index"]),
            )
            day_meals[mt] = {"combos": slot_combos}
        days.append({"date": date_str, "meals": day_meals})

    return {
        "generation_version": 2,
        "approval_status": "approved",
        "week_start": min_date or "",
        "days": days,
    }


# ─── GET /api/v1/meal-plan/history ───────────────────────────────────────

@router.get("/history")
async def get_plan_history(
    limit: int = 10,
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """
    Returns metadata of past and current diet plans, newest first.
    Does not return full meals for performance (use /my-plan for active meals).
    """
    limit = min(max(limit, 1), 50)
    diet_service = DietPlanService()
    history = await diet_service.get_plan_history(
        str(current_user.id), session=session, limit=limit
    )
    return {"plans": history, "count": len(history)}


CATEGORIES: dict[str, list[str]] = {
    "Vegetables": ["onion", "tomato", "spinach", "palak", "methi", "potato", "carrot", "capsicum", "bell pepper",
                   "brinjal", "cauliflower", "gobi", "cabbage", "pea", "green peas", "bean", "cucumber", "pumpkin",
                   "gourd", "okra", "bhindi", "beetroot", "radish", "mushroom", "broccoli", "corn", "lettuce",
                   "garlic", "ginger", "green chilli", "coriander", "coriander leaves", "mint", "drumstick", "yam"],
    "Dairy": ["milk", "buttermilk", "curd", "yogurt", "paneer", "cheese", "butter", "ghee", "cream", "khoya"],
    "Grains & Pulses": ["rice", "wheat", "dal", "lentil", "flour", "bread", "roti", "oats", "poha", "semolina",
                        "suji", "sooji", "maida", "besan", "moong", "chana", "chickpea", "rajma", "urad", "ragi",
                        "jowar", "bajra", "millet", "quinoa", "vermicelli", "pasta", "noodles", "kidney bean"],
    "Proteins": ["chicken", "egg", "fish", "mutton", "lamb", "prawn", "tofu", "soya", "soy chunks"],
    "Fruits": ["banana", "apple", "mango", "orange", "papaya", "watermelon", "grape", "pomegranate", "guava",
               "lemon", "lime", "pineapple", "strawberry", "date", "pear", "coconut"],
    "Nuts & Seeds": ["almond", "cashew", "walnut", "pistachio", "peanut", "peanut butter", "sesame", "sesame seed",
                     "flax seed", "chia seed", "raisin", "sunflower seed", "melon seed", "pumpkin seed"],
    "Spices & Condiments": ["salt", "pepper", "cumin", "turmeric", "chilli", "masala", "oil", "sugar", "jaggery",
                            "honey", "vinegar", "sauce", "mustard", "coriander powder", "coriander seed", "tamarind"],
}
_CATEGORY_WORDS = sorted(((kw, cat) for cat, kws in CATEGORIES.items() for kw in kws), key=lambda x: -len(x[0]))


def shopping_category(name: str) -> str:
    """Whole words only, longest match first: "peanut butter" is a nut, "coconut oil" an oil.
    shortcut: keywords, not data; store a category per ingredient when the list needs to be exact."""
    n = _norm_name(name)
    if re.search(r"\b(?:oil|powder|sauce|masala)$", n) and "flour" not in n:
        return "Spices & Condiments"
    return next((cat for kw, cat in _CATEGORY_WORDS if re.search(rf"\b{kw}(?:e?s)?\b", n)), "Other")


# ─── GET /api/v1/meal-plan/shopping-list ─────────────────────────────────

@router.get("/shopping-list")
async def get_shopping_list(
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """
    What the patient still needs to buy, derived live from the plan.

    Replaces the old read of `recommendations.ingredient_checklist`, a blob
    frozen at plan-generation time: it ignored which combos the patient actually
    picked, carried no real quantities, and tracked `at_home` in the blob rather
    than in the pantry. The column itself is untouched — /diet-plans/my-plan, the
    doctor schema and the doctor dashboard still read it.

    Per meal slot from today onwards, the dish set is whichever combo the patient
    confirmed, falling back to combo_index=0 where they haven't chosen yet.
    Required grams come from recipe_ingredients scaled by the confirmed bowl
    size, then the pantry is subtracted.

    Returns 404 if no active plan exists.
    """
    rec, waiting = await visible_plan(session, current_user)
    if rec is None and not waiting:
        raise HTTPException(status_code=404, detail="No active meal plan found")

    today = local_today()

    # What the patient chose, then the first visible combination for every meal they haven't chosen yet.
    chosen = await _choice_portions(
        session, PatientMealChoice.patient_id == current_user.id, PatientMealChoice.date >= today)
    slots = {(c.date, c.meal_type): portion for c, portion in chosen}
    if rec is not None:
        for combo in await visible_combos(session, current_user, rec.id, WeeklyCombo.slot_date >= today):
            slots.setdefault((combo.slot_date, combo.meal_type), (_food_ids(combo.dishes), _portion(combo.dishes)))
    required = await _slots_ingredient_grams(session, list(slots.values()))

    if not required:
        return {"total_items": 0, "grouped": {}}

    # Subtract what's on hand, by name: the same food can have more than one ingredient row.
    # A NULL pantry quantity means the patient said they have it without saying how much -- take
    # them at their word and mark it at_home rather than guessing a shortfall.
    # What a chosen meal already took from the pantry counts as on hand for that meal.
    stock = list((await _pantry_quantities(session, current_user.id)).items())
    stock += [(int(iid), grams) for c, _ in chosen for iid, grams in (c.pantry_used or {}).items()]
    names: dict[int, str] = {
        iid: nm for iid, nm in (await session.execute(
            select(Ingredient.id, Ingredient.name).where(Ingredient.id.in_({*required, *(iid for iid, _ in stock)}))
        )).all()
    }
    on_hand: dict[str, float] = {}
    for iid, grams in stock:
        key = _norm_name(names[iid])
        on_hand[key] = on_hand.get(key, 0.0) + (float("inf") if grams is None else grams)
    needed: dict[str, tuple[str, float]] = {}
    for iid, needed_here in required.items():
        key = _norm_name(names[iid])
        name, so_far = needed.get(key, (names[iid], 0.0))
        needed[key] = (name, so_far + needed_here)

    items: list[dict] = []
    for key, (name, needed_g) in needed.items():
        still_needed = max(0.0, needed_g - on_hand.get(key, 0.0))
        items.append({
            "ingredient": name,
            "quantity": round(still_needed or needed_g),
            "unit": "g",
            "at_home": still_needed == 0,
        })

    grouped: dict[str, list] = {cat: [] for cat in CATEGORIES}
    grouped["Other"] = []

    for item in items:
        grouped[shopping_category(item["ingredient"])].append(item)

    # Remove empty categories
    grouped = {k: v for k, v in grouped.items() if v}

    total_items = sum(len(v) for v in grouped.values())
    return {
        "total_items": total_items,
        "grouped": grouped,
    }


# ─── POST /api/v1/meal-plan/shopping-list/toggle ─────────────────────────

@router.post("/shopping-list/toggle")
async def toggle_ingredient_at_home(
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
    ingredient_name: str = Query(..., min_length=1),
    at_home: bool = Query(...),
):
    """
    Mark an ingredient as 'available at home' or 'need to buy'.

    Writes to `patient_pantry`, the same store /pantry/toggle uses — previously
    this set an `at_home` flag inside the plan's ingredient_checklist JSONB, so
    ticking something here did nothing for combo coverage ranking and was lost
    on the next plan. Same thing, one source of truth.

    Marking at_home stores a NULL quantity ("have it, amount unknown"); use
    /pantry/toggle when the patient knows the grams.

    Returns 404 if the name matches no known ingredient.
    """
    ing = (await session.execute(
        select(Ingredient.id)
        .where(func.lower(func.trim(Ingredient.name)) == _norm_name(ingredient_name))
        .limit(1)
    )).scalars().first()
    if ing is None:
        raise HTTPException(
            status_code=404,
            detail=f"Ingredient '{ingredient_name}' not found",
        )

    await _pantry_set(session, current_user.id, ing, at_home)
    return {
        "ingredient": ingredient_name,
        "at_home": at_home,
        "message": f"Marked as {'available at home' if at_home else 'need to buy'}",
    }


# ─── GET /api/v1/meal-plan/pantry ────────────────────────────────────────
# Pantry-first meal planning: the ingredient catalogue the patient can mark as "have".
# Returns the top ~80 non-staple ingredients by recipe frequency (the ones that actually
# unlock dishes) — NOT all 705, which are noisy with synonym dupes and brand/malformed names.
# ?search= does a name lookup over the rest.

_PANTRY_CATALOGUE_LIMIT = 80
_PANTRY_SEARCH_LIMIT = 50


async def _pantry_have_ids(session: AsyncSession, patient_id: int) -> set[int]:
    """Ingredient ids the patient actually has — a row at quantity_g = 0 is
    excluded, so a depleted ingredient reads back as `have: false`."""
    rows = await session.execute(
        select(PatientPantry.ingredient_id)
        .where(PatientPantry.patient_id == patient_id, _PANTRY_IN_STOCK)
    )
    return {r[0] for r in rows}


async def _pantry_quantities(session: AsyncSession, patient_id: int) -> dict[int, float | None]:
    """ingredient_id -> grams on hand (None = have it, amount unknown). Only what is in stock."""
    rows = await session.execute(
        select(PatientPantry.ingredient_id, PatientPantry.quantity_g)
        .where(PatientPantry.patient_id == patient_id, _PANTRY_IN_STOCK)
    )
    return {iid: (float(q) if q is not None else None) for iid, q in rows}


async def _pantry_set(
    session: AsyncSession, patient_id: int, ingredient_id: int,
    have: bool, quantity_g: float | None = None,
) -> None:
    """Shared by /pantry/toggle and /shopping-list/toggle.

    Unticking keeps the row and its amount, so ticking again by mistake or after shopping brings
    the amount back. An amount that was used up (0) becomes NULL: "have it, amount unknown"."""
    if not have:
        await session.execute(sa_update(PatientPantry).values(in_stock=False).where(
            PatientPantry.patient_id == patient_id, PatientPantry.ingredient_id == ingredient_id))
        return
    if await session.get(Ingredient, ingredient_id) is None:
        raise HTTPException(status_code=404, detail="Ingredient not found")
    await session.execute(
        pg_insert(PatientPantry)
        .values(patient_id=patient_id, ingredient_id=ingredient_id, quantity_g=quantity_g, in_stock=True)
        .on_conflict_do_update(
            constraint="uq_patient_pantry",
            set_={"in_stock": True,
                  "quantity_g": func.nullif(PatientPantry.quantity_g, 0) if quantity_g is None else quantity_g},
        )
    )


async def _choice_portions(session: AsyncSession, *where) -> list[tuple[PatientMealChoice, tuple[list[int], float]]]:
    """Confirmed meals with their dish ids and size: 1.0 = one standard serving of each dish."""
    choices = (await session.execute(select(PatientMealChoice).where(*where))).scalars().all()
    dishes: dict[int, list] = {}
    for cid, fid, cal in await session.execute(
        select(PatientMealChoiceDish.choice_id, PatientMealChoiceDish.food_item_id, PatientMealChoiceDish.calories)
        .where(PatientMealChoiceDish.choice_id.in_([c.id for c in choices]))
    ):
        dishes.setdefault(cid, []).append((fid, float(cal or 0)))
    out = []
    for c in choices:
        standard = sum(cal for _, cal in dishes.get(c.id, []))
        scale = float(c.actual_calories or 0) / standard if standard and c.actual_calories else BOWL_FACTORS.get(c.bowl_size or "medium", 1.0)
        out.append((c, ([fid for fid, _ in dishes.get(c.id, [])], scale)))
    return out


async def _slots_ingredient_grams(
    session: AsyncSession, slots: list[tuple[list[int], float]],
) -> dict[int, float]:
    """ingredient_id -> total grams over many (food_item_ids, scale) meals, with one query.
    Staples are dropped: they never enter the pantry catalogue, so there is nothing to
    deduct from and nothing worth putting on a shopping list."""
    all_ids = {fid for ids, _ in slots for fid in ids}
    if not all_ids:
        return {}
    per_food: dict[int, list[tuple[int, float]]] = {}
    for fid, iid, name, grams in await session.execute(
        select(RecipeIngredient.food_item_id, RecipeIngredient.ingredient_id, Ingredient.name, RecipeIngredient.quantity_g)
        .join(Ingredient, Ingredient.id == RecipeIngredient.ingredient_id)
        .where(RecipeIngredient.food_item_id.in_(all_ids))
    ):
        if not is_staple(name):
            per_food.setdefault(fid, []).append((iid, float(grams or 0)))
    out: dict[int, float] = {}
    for ids, scale in slots:
        for fid in set(ids):
            for iid, grams in per_food.get(fid, ()):
                out[iid] = out.get(iid, 0.0) + grams * scale
    return out


async def _use_from_pantry(
    session: AsyncSession, patient_id: int, needed: dict[int, float], put_back: dict[str, float],
) -> dict[str, float]:
    """Return what the replaced choice took, take what the new one needs, and say what was really taken.

    Rows with an unknown amount are left alone: subtracting from an unknown would invent data.
    A row can't go below zero, so the real amount can be less than needed, and only that much
    may ever be put back."""
    rows = (await session.execute(
        select(PatientPantry).where(
            PatientPantry.patient_id == patient_id, PatientPantry.quantity_g.is_not(None),
            PatientPantry.ingredient_id.in_({*needed, *map(int, put_back)}),
        ).order_by(PatientPantry.id).with_for_update().execution_options(populate_existing=True)
    )).scalars().all()
    taken = {}
    for row in rows:
        stock = float(row.quantity_g or 0) + put_back.get(str(row.ingredient_id), 0.0)
        use = min(stock, needed.get(row.ingredient_id, 0.0)) if row.in_stock else 0.0
        row.quantity_g = Decimal(str(round(stock - use, 2)))
        if use:
            taken[str(row.ingredient_id)] = round(use, 2)
    await session.flush()
    return taken


@router.get("/pantry")
async def get_pantry(
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
    search: str | None = Query(None, max_length=100),
):
    quantities = await _pantry_quantities(session, current_user.id)
    have_ids = set(quantities)

    freq = func.count(RecipeIngredient.id)
    stmt = (
        select(Ingredient.id, Ingredient.name, Ingredient.name_hindi, freq.label("c"))
        .join(RecipeIngredient, RecipeIngredient.ingredient_id == Ingredient.id)
        .group_by(Ingredient.id, Ingredient.name, Ingredient.name_hindi)
        # what the patient has always comes first, however rare it is in recipes
        .order_by(Ingredient.id.in_(have_ids).desc(), freq.desc(), Ingredient.id)
    )
    if search and search.strip():
        word = search.strip()
        stmt = stmt.where(or_(Ingredient.name.icontains(word, autoescape=True),
                              Ingredient.name_hindi.icontains(word, autoescape=True))).limit(_PANTRY_SEARCH_LIMIT * 3)
    else:
        stmt = stmt.limit(_PANTRY_CATALOGUE_LIMIT * 3 + len(have_ids))   # over-fetch; staples are dropped below

    cap = _PANTRY_SEARCH_LIMIT if (search and search.strip()) else _PANTRY_CATALOGUE_LIMIT + len(have_ids)
    items = []
    for iid, name, name_hindi, _c in (await session.execute(stmt)).all():
        if is_staple(name) and iid not in have_ids:
            continue
        items.append({
            "ingredient_id": iid,
            "name": name,
            "name_hindi": name_hindi,
            "have": iid in have_ids,
            "quantity_g": quantities.get(iid),
        })
        if len(items) >= cap:
            break
    return {"items": items, "have_count": len(have_ids)}


# ─── POST /api/v1/meal-plan/pantry/toggle ────────────────────────────────

@router.post("/pantry/toggle")
async def toggle_pantry_item(
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
    ingredient_id: int = Query(...),
    have: bool = Query(...),
    quantity_g: float | None = Query(None, ge=0, le=100_000),
):
    """Tick or untick a pantry item. Idempotent. Without `quantity_g` a remembered amount is kept,
    or it is stored as "have it, amount unknown"."""
    await _pantry_set(session, current_user.id, ingredient_id, have, quantity_g)
    return {"ingredient_id": ingredient_id, "have": have, "quantity_g": quantity_g}


# ─── GET /api/v1/meal-plan/pantry/suggestions ────────────────────────────
# Condition-aware "worth buying" ingredients, ranked by the beneficial nutrient.
# Nutrient columns are the IFCT-backed per-100g values; thresholds/rationale in
# docs/MEDICAL_THRESHOLDS.md. Sodium/hypertension intentionally absent (unmodeled salt).

def _suggestion_plan(condition: str):
    if condition == "Anemia":
        return (Ingredient.iron_per_100g, "iron-rich")
    if condition == "Osteoporosis":
        return (Ingredient.calcium_per_100g, "calcium-rich")
    if condition in ("Type 2 Diabetes", "Pre-diabetes"):
        return (Ingredient.fiber_per_100g, "high-fibre")
    if condition == "PCOS/PCOD":
        return (Ingredient.fiber_per_100g, "high-fibre")
    if condition == "High Cholesterol":
        return (Ingredient.fiber_per_100g, "high-fibre")
    if condition == "Heart Disease":
        return (Ingredient.fiber_per_100g, "high-fibre")
    return None


@router.get("/pantry/suggestions")
async def pantry_suggestions(
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    have_ids = await _pantry_have_ids(session, current_user.id)
    plans, seen_cols = [], set()
    for cond in (current_user.medical_conditions or []):
        plan = _suggestion_plan(cond)
        if plan and plan[0].key not in seen_cols:   # dedupe: several conditions share fibre
            seen_cols.add(plan[0].key)
            plans.append(plan)
    if not plans:
        return {"items": []}

    avoid = restrictions(current_user.food_allergies, current_user.medical_conditions)
    out: dict = {}
    for col, reason in plans:
        # Require the ingredient to appear in >=3 recipes so we surface real foods, not
        # obscure spice artifacts (which win a naive per-100g ranking but aren't eaten in bulk).
        rows = await session.execute(
            select(Ingredient.id, Ingredient.name, Ingredient.name_hindi)
            .join(RecipeIngredient, RecipeIngredient.ingredient_id == Ingredient.id)
            .where(col.isnot(None))
            .group_by(Ingredient.id, Ingredient.name, Ingredient.name_hindi, col)
            .having(func.count(RecipeIngredient.id) >= 3)
            .order_by(col.desc())
            .limit(40)
        )
        added = 0
        for iid, name, name_hindi in rows:
            if (iid in have_ids or iid in out or is_staple(name)
                    or matches(avoid, name) or label_problem(current_user.diet_type, [name])):
                continue
            out[iid] = {"ingredient_id": iid, "name": name, "name_hindi": name_hindi, "reason": reason}
            added += 1
            if added >= 5:
                break
    return {"items": list(out.values())[:8]}


# ─── POST /api/v1/meal-plan/confirm-choice ───────────────────────────────

class ConfirmChoiceInput(BaseModel):
    weekly_combo_id: int
    date: date
    meal_type: Literal["Breakfast", "Lunch", "Dinner"]
    bowl_size: Literal["small", "medium", "large"] | None = None   # defaults to 'medium'


@router.post("/confirm-choice")
async def confirm_meal_choice(
    body: ConfirmChoiceInput,
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """
    Records the combination a patient picked for a meal (plan-time, not a consumption log).
    The dishes come from the plan, never from the request, so only food the doctor approved and
    that is still safe can be chosen. One choice per (patient, date, meal_type): choosing again
    replaces it.
    """
    rec, _ = await visible_plan(session, current_user)
    combos = [] if rec is None else await visible_combos(
        session, current_user, rec.id, WeeklyCombo.id == body.weekly_combo_id,
        WeeklyCombo.slot_date == body.date, WeeklyCombo.meal_type == body.meal_type)
    if not combos:
        raise HTTPException(status_code=404, detail="This option is no longer in your plan. Refresh to see today's options.")
    plan_dishes = [d for d in combos[0].dishes if d.get("food_id")]
    food_ids = _food_ids(plan_dishes)
    if not food_ids:
        raise HTTPException(status_code=422, detail="This option can't be saved. Ask your doctor to add it again.")

    total_calories = sum(map(_scaled, plan_dishes))
    primary_food_item_id = food_ids[0]
    resolved_bowl_size = body.bowl_size or "medium"
    bowl_factor = BOWL_FACTORS[resolved_bowl_size]

    # Two taps at once would both read the same old choice and take the ingredients out twice.
    await session.execute(select(func.pg_advisory_xact_lock(1, current_user.id)))
    # Read what the replaced choice took BEFORE the upsert overwrites it.
    put_back = await session.scalar(select(PatientMealChoice.pantry_used).where(
        PatientMealChoice.patient_id == current_user.id, PatientMealChoice.date == body.date,
        PatientMealChoice.meal_type == body.meal_type)) or {}

    stmt = pg_insert(PatientMealChoice).values(
        patient_id=current_user.id,
        food_item_id=primary_food_item_id,
        date=body.date,
        meal_type=body.meal_type,
        calories=total_calories,
        actual_calories=round(total_calories * bowl_factor, 2),
        weekly_combo_id=body.weekly_combo_id,
        bowl_size=resolved_bowl_size,
    ).on_conflict_do_update(
        constraint="uq_pmc_patient_date_meal",
        set_={
            "food_item_id": primary_food_item_id,
            "calories": total_calories,
            "actual_calories": round(total_calories * bowl_factor, 2),
            "weekly_combo_id": body.weekly_combo_id,
            "bowl_size": resolved_bowl_size,
            "confirmed_at": func.now(),
        },
    ).returning(PatientMealChoice.id)
    choice_id = (await session.execute(stmt)).scalar_one()

    # Rebuild child dish rows — delete-then-insert keeps re-confirm idempotent.
    # Both parent upsert and children commit or roll back together.
    await session.execute(
        sa_delete(PatientMealChoiceDish).where(PatientMealChoiceDish.choice_id == choice_id)
    )
    for d in plan_dishes:
        session.add(PatientMealChoiceDish(
            choice_id=choice_id, food_item_id=d["food_id"], slot_type=d.get("slot_type"),
            calories=float(d.get("calories", 0)),   # one standard serving; the parent has the real total
        ))
    await session.flush()

    # ── Pantry: put back what the previous choice for this meal took, then take this one's ingredients
    taken = await _use_from_pantry(
        session, current_user.id,
        await _slots_ingredient_grams(session, [(food_ids, _portion(plan_dishes) * bowl_factor)]), put_back)
    await session.execute(
        sa_update(PatientMealChoice).values(pantry_used=taken).where(PatientMealChoice.id == choice_id))

    eaten = (await nutrition_by_day(session, current_user.id, body.date, body.date)).get(body.date, {})
    calories_remaining = current_user.daily_calorie_target - eaten.get("calories", 0)

    return {
        "food_item_ids": food_ids,
        "date": str(body.date),
        "meal_type": body.meal_type,
        "calories": round(total_calories * bowl_factor, 2),
        "calories_remaining_today": round(calories_remaining, 1),
    }


# ─── GET /api/v1/meal-plan/choices/{plan_date} ───────────────────────────

@router.get("/choices/{plan_date}")
async def get_daily_choices(
    plan_date: date,
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """
    Returns confirmed meal choices for the patient on a given date.
    Joins with food_items to include recipe_name.
    Used by frontend to restore confirmed state on mount/refresh.
    """
    result = await session.execute(
        select(
            PatientMealChoice.id,
            PatientMealChoice.meal_type,
            PatientMealChoice.food_item_id,
            func.coalesce(PatientMealChoice.actual_calories, PatientMealChoice.calories),
            PatientMealChoice.weekly_combo_id,
            PatientMealChoice.bowl_size,
            FoodItem.recipe_name,
        )
        .join(FoodItem, FoodItem.id == PatientMealChoice.food_item_id)
        .where(
            PatientMealChoice.patient_id == current_user.id,
            PatientMealChoice.date == plan_date,
        )
    )
    rows = result.all()

    # Session 22E (Part 3): attach the per-dish breakdown from the child table.
    # recipe_name is a live join to food_items — Option B does not snapshot names,
    # so a renamed recipe reads with its new name here (acceptable for analytics).
    # Existing flat fields (food_item_id/calories/recipe_name) are preserved for
    # backward compatibility; `dishes` is additive.
    choice_ids = [r.id for r in rows]
    dishes_by_choice: dict[int, list] = {}
    if choice_ids:
        dish_result = await session.execute(
            select(
                PatientMealChoiceDish.choice_id,
                PatientMealChoiceDish.food_item_id,
                PatientMealChoiceDish.slot_type,
                PatientMealChoiceDish.calories,
                FoodItem.recipe_name,
            )
            .join(FoodItem, FoodItem.id == PatientMealChoiceDish.food_item_id)
            .where(PatientMealChoiceDish.choice_id.in_(choice_ids))
        )
        for choice_id, dish_food_id, slot_type, dish_cal, dish_name in dish_result:
            dishes_by_choice.setdefault(choice_id, []).append({
                "food_item_id": dish_food_id,
                "slot_type": slot_type,
                "calories": float(dish_cal) if dish_cal is not None else None,
                "recipe_name": dish_name,
            })

    choices = [
        {
            "meal_type": meal_type,
            "food_item_id": food_item_id,
            "calories": float(calories or 0),
            "bowl_size": bowl_size,
            "weekly_combo_id": weekly_combo_id,
            "recipe_name": recipe_name,
            "dishes": dishes_by_choice.get(cid, []),
        }
        for cid, meal_type, food_item_id, calories, weekly_combo_id, bowl_size, recipe_name in rows
    ]
    return {"date": str(plan_date), "choices": choices}


# ─── GET /api/v1/meal-plan/combo/{combo_id}/dishes ───────────────────────

@router.get("/combo/{combo_id}/dishes")
async def get_combo_dishes(
    combo_id: int,
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """
    Returns enriched dish data for a weekly combo — per-dish macros + ingredients.
    Only for combinations the patient can see in the week view.
    """
    rec, _ = await visible_plan(session, current_user)
    combos = [] if rec is None else await visible_combos(session, current_user, rec.id, WeeklyCombo.id == combo_id)
    if not combos:
        raise HTTPException(status_code=404, detail="This option is not in your current plan")

    dishes_jsonb: list[dict] = combos[0].dishes or []
    food_item_ids = _food_ids(dishes_jsonb)

    fi_result = await session.execute(
        select(FoodItem)
        .options(selectinload(FoodItem.recipe_ingredients).selectinload(RecipeIngredient.ingredient))
        .where(FoodItem.id.in_(food_item_ids))
    )
    fi_map = {fi.id: fi for fi in fi_result.scalars().all()}

    enriched = []
    for dish in dishes_jsonb:
        fid = dish.get("food_id")
        size = float(dish.get("factor") or 1)   # the plan's portion, as in the week view
        fi = fi_map.get(fid)  # type: ignore[arg-type]
        # fi_map keys off FoodItem.id, typed Column[int] on this legacy-style
        # class (DO NOT MODIFY, see CLAUDE.md); dict.get() works fine at runtime.
        enriched.append({
            "food_item_id": fid,
            "recipe_name": fi.recipe_name if fi else dish.get("recipe_name", ""),
            "slot_type": fi.slot_type if fi else dish.get("slot_type", ""),
            "calories": round(_scaled(dish), 1),
            "protein": float(fi.protein_per_serving) * size if fi else 0.0,
            "carbs": float(fi.carbs_per_serving) * size if fi else 0.0,
            "fat": float(fi.fat_per_serving) * size if fi else 0.0,
            # Stage 2: recipe_ingredients is authoritative; food_items.ingredients JSONB deprecated
            "ingredients": [
                {"name": ri.ingredient.name, "amount_g": round(float(ri.quantity_g) * size, 1)}
                for ri in fi.recipe_ingredients
            ] if fi else [],
        })

    return {"combo_id": combo_id, "dishes": enriched}


# ─── GET /api/v1/meal-plan/beverages ─────────────────────────────────────

@router.get("/beverages")
async def list_beverages(
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """
    Lists beverage options for ad-hoc patient logging.

    Session 22E (Part 2): beverages are no longer auto-generated into meal slots.
    Patients log a tea/coffee/shake on demand via the snack-style quick-log
    (POST /progress/log/meal with food_id set), following the Session 21 pattern.
    Queries food_items directly (slot_type='beverage') rather than seeding the
    empty `beverages` table — fewer moving parts, single source of truth.

    Presentation guard: rows with cal_per_serving >= 300 are excluded. Every
    legitimate beverage is <=199 kcal; the only rows above 300 are known data
    errors (id 591 Buttermilk Soup 2857.65, id 2447 Spiced Beetroot Buttermilk
    403.56) whose source quantity_g is whole-batch scale. This is a display guard
    only — the underlying nutrition is NOT overridden; those two need a doctor-review
    recipe re-entry through the IFCT-traced path (tracked in BUILD_TRACKER).
    """
    # Dedup by recipe_name: keep one row per name (lowest id = most original entry)
    dedup_subq = (
        select(func.min(FoodItem.id))
        .where(FoodItem.slot_type == "beverage", FoodItem.cal_per_serving < 300,
               FoodItem.is_verified.is_(True), FoodItem.deleted_at.is_(None))
        .group_by(FoodItem.recipe_name)
        .scalar_subquery()
    )
    rows = (await session.execute(
        select(
            FoodItem.id, FoodItem.recipe_name, FoodItem.cal_per_serving,
            FoodItem.protein_per_serving, FoodItem.carbs_per_serving,
            FoodItem.fat_per_serving, FoodItem.fiber_per_serving,
        )
        .where(FoodItem.id.in_(dedup_subq))
        .order_by(FoodItem.cal_per_serving.asc())
    )).all()
    unsafe = await dish_conflicts(session, current_user, [{"food_id": r.id} for r in rows])
    return {
        "beverages": [
            {
                "food_item_id": fid,
                "recipe_name": name,
                "calories": float(cal) if cal is not None else 0.0,
                "protein": float(p) if p is not None else 0.0,
                "carbs": float(c) if c is not None else 0.0,
                "fat": float(f) if f is not None else 0.0,
                "fiber": float(fb) if fb is not None else 0.0,
            }
            for (fid, name, cal, p, c, f, fb), conflicts in zip(rows, unsafe, strict=True) if not conflicts
        ]
    }
