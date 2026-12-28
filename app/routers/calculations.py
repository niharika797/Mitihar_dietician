from fastapi import APIRouter, Depends, HTTPException
from ..core.clock import age_on
from ..services.user_service import get_current_user
from ..models.db_models import Patient
from ..services.meal_generator.calculations import calculate_bmr, calculate_tdee, calculate_bmi

router = APIRouter()


def _measured(current_user: Patient = Depends(get_current_user)) -> Patient:
    """New accounts have height and weight 0 until they finish their profile."""
    if not current_user.height_cm or not current_user.weight_kg:
        raise HTTPException(status_code=400, detail="User height or weight is not set")
    return current_user


@router.get("/bmr")
async def get_bmr(current_user: Patient = Depends(_measured)):
    bmr = calculate_bmr(
        current_user.gender,
        float(current_user.weight_kg),
        float(current_user.height_cm),
        age_on(current_user.date_of_birth),
    )
    return {"bmr": round(bmr, 2)}


@router.get("/tdee")
async def get_tdee(current_user: Patient = Depends(_measured)):
    bmr = calculate_bmr(
        current_user.gender,
        float(current_user.weight_kg),
        float(current_user.height_cm),
        age_on(current_user.date_of_birth),
    )
    tdee = calculate_tdee(bmr, current_user.activity_level)
    return {"tdee": round(tdee, 2)}


@router.get("/bmi")
async def get_bmi(current_user: Patient = Depends(_measured)):
    bmi = calculate_bmi(float(current_user.height_cm), float(current_user.weight_kg))
    return {"bmi": round(bmi, 2)}
