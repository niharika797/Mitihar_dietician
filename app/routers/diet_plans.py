# app/routers/diet_plans.py
import logging
from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Request
from typing import List, Dict
from ..services.diet_plan_service import DietPlanService, PlanGenerationError, build_user_data
from ..services.user_service import get_current_user
from ..models.db_models import Patient, Recommendation
from ..schemas.diet_plan import DietPlanResponse as DietPlan
from ..core.exceptions import DietPlanNotFoundException
from ..services.meal_generator.meal_generator import meal_generator  # Use singleton
from datetime import datetime
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from ..core.database import get_db

router = APIRouter()
from ..core.limiter import hit_key_limit

logger = logging.getLogger(__name__)
diet_plan_service = DietPlanService()

@router.get("/my-plan", response_model=DietPlan)
async def get_my_diet_plan(
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """Get the current user's diet plan, always including ingredient_checklist."""
    diet_plan = await diet_plan_service.get_diet_plan(str(current_user.id), session=session)
    if not diet_plan:
        raise DietPlanNotFoundException()

    # Ensure ingredient_checklist is always populated — regenerate on-the-fly if missing
    if not diet_plan.ingredient_checklist:
        logger.warning(
            f"ingredient_checklist missing for user {current_user.id}, regenerating from meals."
        )
        checklist_raw = meal_generator.generate_ingredient_checklist(diet_plan.meals)
        if hasattr(checklist_raw, "to_dict"):
            checklist_raw = checklist_raw.to_dict("records")
        diet_plan.ingredient_checklist = checklist_raw if checklist_raw else []

    return diet_plan


@router.get("/today", response_model=DietPlan)
async def get_today_meals(
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """Get today's meals from the user's diet plan."""
    diet_plan = await diet_plan_service.get_diet_plan(str(current_user.id), session=session)
    if not diet_plan:
        raise DietPlanNotFoundException()

    today_str = datetime.today().strftime("%Y-%m-%d")
    today_meals = [m for m in diet_plan.meals if m.get("Date") == today_str]

    # Generate ingredient checklist for today only
    today_ingredients = meal_generator.generate_ingredient_checklist(today_meals)

    # Handle both DataFrame and list returns
    ingredient_list = (
        today_ingredients.to_dict(orient="records")
        if hasattr(today_ingredients, "to_dict")
        else today_ingredients
    )

    return DietPlan(
        user_id=diet_plan.user_id,
        created_at=diet_plan.created_at,
        meals=today_meals,
        ingredient_checklist=ingredient_list,
    )


@router.post("/generate", response_model=DietPlan)
async def generate_diet_plan(
    request: Request,
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """
    Generate a new 7-day diet plan for the current user (or return this week's stored plan).

    Returns HTTP 503 if no valid plan could be made; the old plan then stays as it was.
    """
    # Serialise calls for this patient until commit, then reuse the active plan while
    # today is within its 7-day window (design: docs/designs/idempotent-generate.md).
    await session.execute(select(func.pg_advisory_xact_lock(current_user.id)))
    week_start = await session.scalar(
        select(Recommendation.week_start_date)
        .where(Recommendation.patient_id == current_user.id, Recommendation.is_active.is_(True))
        .order_by(Recommendation.created_at.desc())
        .limit(1)
    )
    if week_start is not None and 0 <= (date.today() - week_start).days <= 6:
        logger.info(f"Reused active plan for patient {current_user.id}")
        return await diet_plan_service.get_diet_plan(str(current_user.id), session=session)

    # Only a real generation is limited (10 per hour per patient). Reusing the stored plan, above, is free
    # and never counted, so opening the Meals tab as often as you like can never trigger a 429.
    hit_key_limit("generate", str(current_user.id), "10/hour")

    try:
        return await diet_plan_service.create_plan(build_user_data(current_user), session)
    except PlanGenerationError:
        raise HTTPException(status_code=503, detail="Plan generation failed, please try again")


@router.get(
    "/ingredient-checklist",
    response_model=List[Dict],
    responses={
        200: {
            "description": (
                "Ingredient checklist for today's meals. "
                "Returns an empty list [] if no diet plan exists for the user."
            ),
            "content": {"application/json": {"example": []}},
        }
    },
)
async def get_ingredient_checklist_today(
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """
    Get the ingredient checklist for today's meals only.
    Returns an empty list [] if no diet plan is found (valid empty state).
    """
    diet_plan = await diet_plan_service.get_diet_plan(str(current_user.id), session=session)
    if not diet_plan:
        return []

    today_str = datetime.today().strftime("%Y-%m-%d")
    today_meals = [m for m in diet_plan.meals if m.get("Date") == today_str]

    ingredient_checklist = meal_generator.generate_ingredient_checklist(today_meals)
    if hasattr(ingredient_checklist, "to_dict"):
        return ingredient_checklist.to_dict(orient="records")
    return ingredient_checklist


@router.get(
    "/weekly-ingredients",
    response_model=List[Dict],
    responses={
        200: {
            "description": (
                "Weekly ingredient checklist. "
                "Returns an empty list [] if no diet plan exists for the user."
            ),
            "content": {"application/json": {"example": []}},
        }
    },
)
async def get_weekly_ingredients(
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """
    Get the weekly ingredient checklist for all meals.
    Returns an empty list [] if no diet plan is found (valid empty state).
    """
    diet_plan = await diet_plan_service.get_diet_plan(str(current_user.id), session=session)
    if not diet_plan:
        return []

    if not diet_plan.ingredient_checklist:
        # If ingredient checklist is empty, generate it from all meals
        ingredient_checklist = meal_generator.generate_ingredient_checklist(
            diet_plan.meals
        )
        if hasattr(ingredient_checklist, "to_dict"):
            return ingredient_checklist.to_dict(orient="records")
        return ingredient_checklist

    return diet_plan.ingredient_checklist
