"""Canonical-dish helpers — one source of truth for name normalization + dedup.

The uq_fi_canonical partial-unique index guarantees at most one CANONICAL
(is_verified, deleted_at IS NULL) food_items row per (name_normalized, slot_type,
diet_type). Every insert path must set name_normalized via normalize_dish_name() so
the row is covered by that index once it is approved.
"""
import re

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.db_models import DishAllergens, FoodItem, Ingredient, RecipeIngredient
from ..schemas.doctor import RecipeCreateRequest
from .dish_safety import suggest_allergens


def normalize_dish_name(name: str) -> str:
    """lower + strip + collapse internal whitespace. Matches the SQL backfill and
    scripts/audit_dish_duplicates.py norm()."""
    return re.sub(r"\s+", " ", (name or "").strip().lower())


async def find_reusable_dish(
    session: AsyncSession, *, name: str, slot_type: str, diet_type: str, doctor_id: int | None, own_only: bool = False
) -> FoodItem | None:
    """Return a live row the doctor can reuse instead of inserting a duplicate:
    the shared verified canonical (any doctor), else this doctor's own live row for the
    same canonical key (keeps 'add recipe' idempotent per doctor). None if neither exists.
    """
    nn = normalize_dish_name(name)
    canonical = None if own_only else (await session.execute(
        select(FoodItem).where(
            FoodItem.name_normalized == nn,
            FoodItem.slot_type == slot_type,
            FoodItem.diet_type == diet_type,
            FoodItem.is_verified.is_(True),
            FoodItem.deleted_at.is_(None),
        ).limit(1)
    )).scalars().first()
    if canonical is not None:
        return canonical
    if doctor_id is not None:
        return (await session.execute(
            select(FoodItem).where(
                FoodItem.name_normalized == nn,
                FoodItem.slot_type == slot_type,
                FoodItem.diet_type == diet_type,
                FoodItem.doctor_id == doctor_id,
                FoodItem.deleted_at.is_(None),
            ).order_by(FoodItem.id.desc()).limit(1)
        )).scalars().first()
    return None


async def save_doctor_recipe(session: AsyncSession, body: RecipeCreateRequest, doctor_id: int) -> FoodItem:
    """Save a doctor's recipe with its ingredients and their "contains" answer, or return the dish that
    already has this name, slot and diet."""
    dish = await find_reusable_dish(
        session, name=body.recipe_name, slot_type=body.slot_type, diet_type=body.diet_type, doctor_id=doctor_id)
    if dish is not None and dish.doctor_id != doctor_id:
        names = (await session.execute(
            select(Ingredient.name).join(RecipeIngredient, RecipeIngredient.ingredient_id == Ingredient.id)
            .where(RecipeIngredient.food_item_id == dish.id))).scalars()
        if set(body.contains) <= set(suggest_allergens(body.recipe_name, *names)):
            return dish
        # The doctor's version has an allergen the shared one lacks, so it is a different dish.
        dish = await find_reusable_dish(
            session, name=body.recipe_name, slot_type=body.slot_type, diet_type=body.diet_type,
            doctor_id=doctor_id, own_only=True)
    if dish is None:
        dish = FoodItem(
            **body.model_dump(exclude={"ingredients", "contains", "submit_to_global"}),
            name_normalized=normalize_dish_name(body.recipe_name),
            ingredients=[],   # deprecated column; recipe_ingredients below is the real list
            doctor_id=doctor_id, source="doctor", is_verified=False,
        )
        session.add(dish)
        await session.flush()
        for name, item in {normalize_dish_name(i.name): i for i in body.ingredients}.items():
            ing_id = (await session.execute(
                select(Ingredient.id).where(Ingredient.name_normalized == name).order_by(Ingredient.id).limit(1)
            )).scalar()
            if ing_id is None:
                ing = Ingredient(name=item.name.strip(), name_normalized=name, source="doctor", added_by_doctor_id=doctor_id)
                session.add(ing)
                await session.flush()
                ing_id = ing.id
            session.add(RecipeIngredient(food_item_id=dish.id, ingredient_id=ing_id, quantity_g=item.amount_g))
    if body.submit_to_global and not dish.is_verified:
        dish.source, dish.submitted_for_review = "doctor_global", True  # type: ignore[assignment]
    answer = {"allergens": sorted(set(body.contains)), "confirmed_by": doctor_id}
    await session.execute(
        pg_insert(DishAllergens).values(food_item_id=dish.id, **answer)
        .on_conflict_do_update(index_elements=["food_item_id"], set_={**answer, "confirmed_at": func.now()}))
    await session.flush()
    return dish


async def get_assignable_dish(
    session: AsyncSession, *, food_id: int, doctor_id: int | None
) -> FoodItem | None:
    """The dish this doctor is allowed to put in front of a patient, or None.

    Mirrors the pool the generator serves from (meal_generator.py: is_verified AND
    deleted_at IS NULL), with one deliberate widening: a doctor may also assign their
    OWN not-yet-approved dish, the same allowance find_reusable_dish() makes.

    Rejects:
      - soft-deleted / merged-away dishes (Stage 6 losers), which otherwise leave
        dangling food_id references in the weekly_combos JSONB snapshot
      - unverified dishes owned by nobody or by another doctor -- the 6k_dataset seed
        backlog awaiting review, and test artifacts, must not reach a patient
    """
    dish = (await session.execute(
        select(FoodItem).where(
            FoodItem.id == food_id,
            FoodItem.deleted_at.is_(None),
        ).limit(1)
    )).scalars().first()
    if dish is None:
        return None
    if dish.is_verified:
        return dish
    if doctor_id is not None and dish.doctor_id == doctor_id:
        return dish
    return None


async def canonical_collision(
    session: AsyncSession, *, name_normalized: str, slot_type: str, diet_type: str, exclude_id: int
) -> FoodItem | None:
    """The verified+live canonical that already owns this key (excluding exclude_id), or None.
    Used at admin-approval time to block creating a second canonical."""
    return (await session.execute(
        select(FoodItem).where(
            FoodItem.name_normalized == name_normalized,
            FoodItem.slot_type == slot_type,
            FoodItem.diet_type == diet_type,
            FoodItem.is_verified.is_(True),
            FoodItem.deleted_at.is_(None),
            FoodItem.id != exclude_id,
        ).limit(1)
    )).scalars().first()
