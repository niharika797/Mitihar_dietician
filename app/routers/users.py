import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from ..services.audit_service import log_action
from ..services.auth_service import google_identity
from ..services.erasure_service import erase_patient
from ..services.user_service import get_patient_by_email, profile_response, refresh_body_numbers
from ..services.user_service import get_current_user, update_patient, get_patient_by_id
from ..services.diet_plan_service import PLAN_FIELDS, DietPlanService, PlanGenerationError, build_user_data
from ..services.progress_service import check_weight_update_allowed, log_weight
from ..models.db_models import Patient
from ..schemas.user import UserUpdate
from ..schemas.patients import PatientProfileResponse
from ..core.database import get_db
from ..core.limiter import hit_key_limit, limiter
from ..core.security import verify_password

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/me", response_model=PatientProfileResponse)
@limiter.limit("100/minute")
async def get_user_profile(
    request: Request, current_user: Patient = Depends(get_current_user), session: AsyncSession = Depends(get_db, scope="function"),
):
    """Get current user full profile — includes subscription, token, disclaimer status."""
    return await profile_response(session, current_user)


@router.get("/bmi")
async def get_user_bmi(current_user: Patient = Depends(get_current_user)):
    """Get current user's BMI."""
    if not current_user.height_cm or not current_user.weight_kg:
        raise HTTPException(status_code=400, detail="User height or weight is not set")
    height_m = float(current_user.height_cm) / 100
    bmi = float(current_user.weight_kg) / (height_m ** 2)
    return {"bmi": round(bmi, 2)}


@router.put("/me", response_model=PatientProfileResponse)
async def update_user_profile(
    update_data: UserUpdate,
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """Update current user profile. Auto-recalculates BMI/BMR/TDEE if weight or height changes."""
    data = update_data.model_dump(exclude_unset=True)
    password = data.pop("current_password", None)
    if not data:
        return await profile_response(session, current_user)

    # Map schema field names to ORM column names. Only these two can be emptied; elsewhere null means "no change".
    field_map = {
        "height": "height_cm",
        "weight": "weight_kg",
        "diet": "diet_type",
    }
    mapped = {field_map.get(k, k): v for k, v in data.items() if v is not None or k in ("phone", "target_weight_kg")}

    if mapped.get("email", current_user.email) != current_user.email:
        if not await asyncio.to_thread(verify_password, password or "", current_user.hashed_password):
            raise HTTPException(status_code=400, detail="Enter your current password to change your email")
        mapped["is_email_verified"] = False  # or Google sign-in would trust an address nobody has proved
        if await get_patient_by_email(session, mapped["email"]):
            raise HTTPException(status_code=409, detail="This email can't be used")

    # A changed weight follows the same once-per-28-days rule as the weight log and is recorded in it.
    weight_changed = (
        mapped.get("weight_kg") is not None
        and float(mapped["weight_kg"]) != float(current_user.weight_kg or 0)
    )
    if weight_changed:
        await check_weight_update_allowed(session, current_user)
        await log_weight(session, current_user.id, float(mapped["weight_kg"]))

    before = {f: getattr(current_user, f) for f in PLAN_FIELDS}
    success = await update_patient(session, current_user.id, mapped)
    if not success:
        raise HTTPException(status_code=500, detail="Failed to update profile")

    updated = await get_patient_by_id(session, current_user.id)
    if updated is None:
        raise HTTPException(status_code=500, detail="Patient row not found after update")

    # Like a weight change this keeps the approved plan; only a change to which foods are allowed
    # (PLAN_FIELDS) makes a new one.
    refresh_body_numbers(updated)
    await session.flush()

    if any(f in mapped and mapped[f] != before[f] for f in PLAN_FIELDS) and updated.height_cm and updated.weight_kg:
        try:
            await DietPlanService().create_plan(build_user_data(updated), session)
        except PlanGenerationError:
            # Saved anyway. The old plan stays, and dishes that are now unsafe are hidden from it.
            logger.error("No new plan after profile update for patient %s", updated.id)

    return await profile_response(session, updated)

# ─── DELETE /api/v1/users/me ──────────────────────────────────────────────────
#
# Patient self-delete — right to erasure, initiated by the patient themselves.
# Confirmed with the password, or with a fresh Google sign-in for accounts linked to Google.
# erase_patient() removes everything except visit counts; the email can be used again.

class NotificationPreferences(BaseModel):
    """The switches on the app's Notifications screen. Unknown keys are dropped, not stored."""
    model_config = ConfigDict(extra="ignore")
    meal_reminders: bool | None = None
    water_reminders: bool | None = None
    plan_updates: bool | None = None
    weight_log: bool | None = None
    weekly_report: bool | None = None
    promotions: bool | None = None


class NotificationPreferencesBody(BaseModel):
    preferences: NotificationPreferences


@router.get("/me/notification-preferences")
async def get_notification_preferences(
    current_user: Patient = Depends(get_current_user),
):
    """Return the patient's saved notification preference flags."""
    return current_user.notification_preferences or {}


@router.post("/me/notification-preferences")
async def update_notification_preferences(
    body: NotificationPreferencesBody,
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """Merge incoming preference flags into the patient's notification_preferences JSONB."""
    from sqlalchemy import update as sa_update

    merged = {**(current_user.notification_preferences or {}), **body.preferences.model_dump(exclude_none=True)}
    await session.execute(
        sa_update(Patient)
        .where(Patient.id == current_user.id)
        .values(notification_preferences=merged)
    )
    await session.flush()
    return merged


class DeleteAccountRequest(BaseModel):
    password: str | None = None
    google_id_token: str | None = None


@router.delete("/me")
async def delete_my_account(
    body: DeleteAccountRequest,
    current_user: Patient = Depends(get_current_user),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    hit_key_limit("delete-account", str(current_user.id), "5/15 minutes")
    if body.google_id_token:
        claims = await google_identity(body.google_id_token)
        confirmed = claims is not None and current_user.google_id is not None and claims.get("sub") == current_user.google_id
        problem = "That Google account doesn't match this one. Please try again."
    else:
        confirmed = await asyncio.to_thread(verify_password, body.password or "", current_user.hashed_password)
        problem = "Incorrect password. Please try again."
    if not confirmed:
        raise HTTPException(status_code=401, detail=problem)

    patient_id = current_user.id
    await erase_patient(session, patient_id)
    await log_action(session, actor_id=patient_id, actor_role="patient", action="delete_account",
                     entity_type="patient", entity_id=patient_id)
    return {"message": "Account deleted successfully."}
