"""
Diet-plan service — PostgreSQL via AsyncSession + Recommendation ORM.
"""

import logging
from typing import Dict, Optional
from datetime import datetime, date, timedelta

from sqlalchemy import or_, select, insert as sa_insert, func as sa_func
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.clock import age_on, local_today
from ..schemas.diet_plan import DietPlanResponse as DietPlan
from ..models.db_models import Patient, PatientDishPreferences, Recommendation, WeeklyCombo, Ingredient
from .dish_safety import hidden_from_patient
from .ingredient_habits import load_habits
from .meal_generator.meal_generator import meal_generator

logger = logging.getLogger(__name__)

EXPECTED_MEAL_COUNT = 7 * 3  # 7 days × 3 meal types (Breakfast, Lunch, Dinner) — v1 only
EXPECTED_COMBO_COUNT = 7 * 3 * 4  # 7 days × 3 meal types × 4 combos/slot (PD-1) — v2


def validate_plan(diet_plan: DietPlan, user_diet: str) -> str | None:
    """
    Validates a generated DietPlan against the required structure.
    Returns None if valid, or an error string describing the failure.

    R-2: dispatches on generation_version. v2 plans carry their dishes in
    `combos` (meals is always [] for v2) — validate combo count/shape instead
    of the old per-meal checks.
    """
    checklist = getattr(diet_plan, "ingredient_checklist", None) or []
    if not checklist:
        return "ingredient_checklist is empty"

    if getattr(diet_plan, "generation_version", 1) == 2:
        return _validate_generated_combos(diet_plan, user_diet)

    meals = getattr(diet_plan, "meals", None) or []

    # 1. Must have exactly 21 meals (7 days × 3 meal types × 1 option)
    if len(meals) != EXPECTED_MEAL_COUNT:
        return f"Expected {EXPECTED_MEAL_COUNT} meals, got {len(meals)}"

    # 2. Every meal must have a Date field
    missing_date = [i for i, m in enumerate(meals) if not m.get("Date")]
    if missing_date:
        return f"Meals at indices {missing_date[:5]} are missing the 'Date' field"

    # 3. Diet-type constraint validation
    diet_lower = user_diet.lower().strip()
    if diet_lower == "vegetarian":
        non_veg_meals = [m for m in meals if "Vegetarian" not in str(m)]
        if non_veg_meals:
            return f"{len(non_veg_meals)} meals do not contain 'Vegetarian' in their data"
    elif diet_lower in ["non-vegetarian", "non vegetarian", "non_vegetarian"]:
        has_non_veg = any(
            "Non-Vegetarian" in str(m) or "Non-Veg" in str(m) or "Non Vegetarian" in str(m)
            for m in meals
        )
        if not has_non_veg:
            return "No Non-Vegetarian meals found for non-vegetarian user"

    return None  # All checks passed


def _validate_generated_combos(diet_plan: DietPlan, user_diet: str) -> str | None:
    """v2 structural validation — combos replace meals (R-2)."""
    combos = getattr(diet_plan, "combos", None) or []

    # 1. Must have exactly 84 combo rows (7 days × 3 meal types × 4 combos)
    if len(combos) != EXPECTED_COMBO_COUNT:
        return f"Expected {EXPECTED_COMBO_COUNT} combos, got {len(combos)}"

    # 2. Every combo must have a slot_date and at least one dish
    missing_date = [i for i, c in enumerate(combos) if not c.get("slot_date")]
    if missing_date:
        return f"Combos at indices {missing_date[:5]} are missing 'slot_date'"
    empty_dishes = [i for i, c in enumerate(combos) if not c.get("dishes")]
    if empty_dishes:
        return f"Combos at indices {empty_dishes[:5]} have no dishes"

    # 3. Diet-type constraint validation — inspect dish.diet_type, not meal text
    all_dish_diets = {
        d.get("diet_type") for c in combos for d in c.get("dishes", [])
    }
    diet_lower = user_diet.lower().strip()
    if diet_lower == "vegetarian":
        non_veg = all_dish_diets - {"Vegetarian"}
        if non_veg:
            return f"Vegetarian user's plan contains non-Vegetarian dishes: {non_veg}"
    elif diet_lower in ["non-vegetarian", "non vegetarian", "non_vegetarian"]:
        if "Non-Vegetarian" not in all_dish_diets and "Eggetarian" not in all_dish_diets:
            return "No Non-Vegetarian/Eggetarian dishes found for non-vegetarian user"

    return None  # All checks passed


class PlanGenerationError(Exception):
    """No complete plan could be made. Nothing was saved."""


# A change to one of these changes which foods are allowed, so the plan is made again.
PLAN_FIELDS = ("diet_type", "health_condition", "region", "food_allergies", "medical_conditions")


def build_user_data(patient: Patient) -> dict:
    """Everything the generator needs to know about a patient. The only place that builds it."""
    return {
        "id": str(patient.id),
        "gender": patient.gender or "Other",
        "height": float(patient.height_cm),
        "weight": float(patient.weight_kg),
        "age": age_on(patient.date_of_birth),
        "activity_level": patient.activity_level or "LA",
        "diet": patient.diet_type or "Vegetarian",
        "health_condition": patient.health_condition or "Healthy",
        "region": patient.region or "North",
        "health_goals": list(patient.health_goals or []),
        "pace_preference": patient.pace_preference,
        "medical_conditions": list(patient.medical_conditions or []),
        "food_allergies": list(patient.food_allergies or []),
    }


async def visible_plan(session: AsyncSession, patient: Patient) -> tuple[Recommendation | None, bool]:
    """(the plan this patient may see, whether a new one waits for the doctor).

    While a new plan waits for approval the last approved one stays visible, but only until its week ends.
    """
    recs = (await session.execute(
        select(Recommendation)
        .where(Recommendation.patient_id == patient.id,
               or_(Recommendation.is_active.is_(True), Recommendation.approval_status == "approved"))
        .order_by(Recommendation.is_active.desc(), Recommendation.created_at.desc())
        .limit(2)
    )).scalars().all()
    if not recs or not recs[0].is_active:
        return None, False
    if recs[0].approval_status != "draft":
        return recs[0], False
    week_ago = local_today() - timedelta(days=7)
    return next((r for r in recs[1:] if r.approval_status == "approved" and (r.week_start_date or date.min) > week_ago), None), True


async def visible_combos(session: AsyncSession, patient: Patient, rec_id: int, *where) -> list[WeeklyCombo]:
    """The plan's combinations without any the patient must not eat: an allergy or diet conflict no
    doctor accepted, or a dish the doctor blocked. Checked on every read, so a change made after the
    plan was approved counts at once. One such dish hides the whole combination."""
    combos = (await session.execute(
        select(WeeklyCombo).where(WeeklyCombo.recommendation_id == rec_id, *where)
        .order_by(WeeklyCombo.slot_date, WeeklyCombo.meal_type, WeeklyCombo.combo_index)
    )).scalars().all()
    blocked = set((await session.execute(select(PatientDishPreferences.food_item_id).where(
        PatientDishPreferences.patient_id == patient.id, PatientDishPreferences.preference_type == "block"))).scalars())
    hidden = iter(await hidden_from_patient(session, patient, [d for c in combos for d in c.dishes or []]))
    return [c for c in combos if not any([next(hidden) or d.get("food_id") in blocked for d in c.dishes or []])]


class DietPlanService:

    async def create_plan(self, user_data: Dict, session: AsyncSession) -> DietPlan:
        """
        Make, check and save a new plan. The one way a plan gets into the database.

        Calls for the same patient wait for each other until commit, so two plans can never be
        active together. Works inside a savepoint: on failure the caller's own changes and the
        old plan are untouched, and PlanGenerationError is raised.
        """
        await session.execute(select(sa_func.pg_advisory_xact_lock(int(user_data["id"]))))
        for attempt in range(1, 4):
            try:
                async with session.begin_nested():
                    plan = await self.generate_diet_plan(user_data, session)
                    if problem := validate_plan(plan, user_data["diet"]):
                        raise PlanGenerationError(problem)
                    await self.store_diet_plan(plan, session=session)
                    return plan
            except Exception as exc:
                logger.warning("Plan attempt %s/3 for patient %s failed: %s", attempt, user_data["id"], exc,
                               exc_info=not isinstance(exc, PlanGenerationError))
        raise PlanGenerationError("no valid plan after 3 attempts")

    # ------------------------------------------------------------------
    # Generation (unchanged — delegates to meal_generator)
    # ------------------------------------------------------------------

    async def generate_diet_plan(self, user_data: Dict, session: AsyncSession) -> DietPlan:
        """Generate personalised diet plan using nutritional science principles."""
        # Cross-week seeding removed (Session 22A): seeding prior plans' used_food_ids
        # snowballed the exclusion set across regenerations until variety collapsed.
        # Within-week variety is handled by the generator's weekly_used_ids.

        # Habit learning: last 6 weekly summaries + in-stock pantry (soft preferences only)
        patient_id = user_data.get("id")
        habits = await load_habits(session, int(patient_id)) if patient_id else None
        if habits:
            user_data["preferred_food_ids"] = habits.preferred_food_ids
            user_data["avoided_food_ids"] = habits.avoided_food_ids
            user_data["habit_ingredient_ids"] = frozenset(
                (await session.execute(
                    select(Ingredient.id).where(
                        sa_func.lower(sa_func.trim(Ingredient.name)).in_(habits.names)
                    )
                )).scalars()
            ) if habits.names else frozenset()
        else:
            user_data["preferred_food_ids"] = frozenset()
            user_data["avoided_food_ids"] = frozenset()
            user_data["habit_ingredient_ids"] = frozenset()
        meal_plan = await meal_generator.generate_meal_plan(user_data, session)
        return DietPlan(
            user_id=str(user_data["id"]),
            created_at=datetime.now(),
            meals=meal_plan.get("meals", []),
            combos=meal_plan.get("combos", []),
            ingredient_checklist=meal_plan.get("ingredient_checklist", []),
            used_food_ids=meal_plan.get("used_food_ids", []),
            version=1,
            generation_version=2,
            # R-2: meal_generator now always produces the multi-combo (v2) shape.
        )

    # ------------------------------------------------------------------
    # CRUD — PostgreSQL recommendations table
    # ------------------------------------------------------------------

    async def store_diet_plan(self, diet_plan: DietPlan, *, session: AsyncSession) -> int:
        """
        Soft-delete any existing active plan, then insert a new one.
        New plan version = previous version + 1 (so version history is trackable).
        Returns the new recommendation id.
        """
        if diet_plan.user_id is None:
            raise ValueError("store_diet_plan: diet_plan.user_id is required")
        patient_id = int(diet_plan.user_id)

        # Find current active plan to read its version before soft-deleting
        existing_result = await session.execute(
            select(Recommendation)
            .where(
                Recommendation.patient_id == patient_id,
                Recommendation.is_active == True,
            )
            .order_by(Recommendation.created_at.desc())
            .limit(1)
        )
        existing = existing_result.scalars().first()

        next_version = 1
        if existing is not None:
            next_version = (existing.version or 1) + 1
            existing.is_active = False  # soft-delete previous plan
            await session.flush()

        is_v2 = diet_plan.generation_version == 2
        rec = Recommendation(
            patient_id=patient_id,
            week_start_date=local_today(),
            meals=diet_plan.meals,            # [] for v2 — kept for backward compat
            ingredient_checklist=diet_plan.ingredient_checklist,
            used_food_ids=diet_plan.used_food_ids,
            is_active=True,
            version=next_version,
            generation_version=diet_plan.generation_version,
            approval_status="draft" if is_v2 else "approved",
            # v2 plans need doctor approval before patient visibility (R-3, out
            # of scope here); v1 plans keep the old always-visible behavior.
        )
        session.add(rec)
        await session.flush()  # need rec.id for the WeeklyCombo FK below

        if is_v2 and diet_plan.combos:
            combo_rows = [
                {
                    "recommendation_id": rec.id,
                    "slot_date": datetime.strptime(c["slot_date"], "%Y-%m-%d").date(),
                    "meal_type": c["meal_type"],
                    "combo_index": c["combo_index"],
                    "slot_composition": c["slot_composition"],
                    "total_calories": c["total_calories"],
                    "dishes": c["dishes"],
                }
                for c in diet_plan.combos
            ]
            # Bulk INSERT — one statement for all rows (84/week), not 84 inserts.
            await session.execute(sa_insert(WeeklyCombo), combo_rows)
            await session.flush()

        return rec.id

    async def get_diet_plan(self, patient_id_str: str, *, session: AsyncSession) -> Optional[DietPlan]:
        """Return the active recommendation for a patient as a DietPlan."""
        result = await session.execute(
            select(Recommendation)
            .where(
                Recommendation.patient_id == int(patient_id_str),
                Recommendation.is_active == True,
            )
            .order_by(Recommendation.created_at.desc())
            .limit(1)
        )
        rec = result.scalars().first()
        if rec is None:
            return None
        return DietPlan(
            user_id=str(rec.patient_id),
            created_at=rec.created_at,
            meals=rec.meals or [],
            ingredient_checklist=rec.ingredient_checklist or [],
            version=rec.version or 1,
        )

    async def get_plan_history(
        self,
        patient_id_str: str,
        *,
        session: AsyncSession,
        limit: int = 10,
    ) -> list[dict]:
        """
        Return all past (inactive) recommendations for a patient, newest first.
        Each entry includes week_start_date, created_at, generated_by, version.
        Meals/checklist are excluded from history list for performance.
        """
        result = await session.execute(
            select(
                Recommendation.id,
                Recommendation.week_start_date,
                Recommendation.created_at,
                Recommendation.generated_by,
                Recommendation.version,
                Recommendation.generation_version,
                Recommendation.is_active,
            )
            .where(Recommendation.patient_id == int(patient_id_str))
            .order_by(Recommendation.created_at.desc())
            .limit(limit)
        )
        rows = result.all()
        return [
            {
                "id": r.id,
                "week_start_date": str(r.week_start_date) if r.week_start_date else None,
                "created_at": r.created_at.isoformat() if r.created_at else None,
                "generated_by": r.generated_by,
                "version": r.version,
                "generation_version": r.generation_version,
                "is_active": r.is_active,
            }
            for r in rows
        ]