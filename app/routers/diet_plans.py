# app/routers/diet_plans.py
import logging
from fastapi import APIRouter, Depends, HTTPException, Request
from ..core.clock import local_today
from ..services.diet_plan_service import DietPlanService, PlanGenerationError, build_user_data, visible_plan
from ..services.user_service import get_current_user
from ..models.db_models import Patient, Recommendation
from ..schemas.diet_plan import DietPlanResponse as DietPlan
from ..core.exceptions import DietPlanNotFoundException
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
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """The plan the patient may see. A plan that still waits for the doctor is not shown."""
    rec, _ = await visible_plan(session, current_user)
    if rec is None:
        raise DietPlanNotFoundException()
    return DietPlan(user_id=str(rec.patient_id), created_at=rec.created_at, meals=rec.meals or [],
                    ingredient_checklist=rec.ingredient_checklist or [], version=rec.version or 1)


@router.post("/generate", response_model=DietPlan)
async def generate_diet_plan(
    request: Request,
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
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
    if week_start is not None and 0 <= (local_today() - week_start).days <= 6:
        logger.info(f"Reused active plan for patient {current_user.id}")
        return DietPlan(user_id=str(current_user.id), generation_version=2)

    # Only a real generation is limited (10 per hour per patient). Reusing the stored plan, above, is free
    # and never counted, so opening the Meals tab as often as you like can never trigger a 429.
    hit_key_limit("generate", str(current_user.id), "10/hour")

    try:
        plan = await diet_plan_service.create_plan(build_user_data(current_user), session)
    except PlanGenerationError:
        raise HTTPException(status_code=503, detail="Plan generation failed, please try again") from None
    # The doctor hasn't approved it yet, so only say that it exists. GET /meal-plan/week shows it once approved.
    return DietPlan(user_id=plan.user_id, created_at=plan.created_at, version=plan.version, generation_version=2)
