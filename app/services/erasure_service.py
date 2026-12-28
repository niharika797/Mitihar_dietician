"""Right to erasure: the one place that removes a patient's data."""
import secrets

from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.database import Base
from ..models.db_models import Patient, PatientVisit, RefreshToken, SubscriptionCode

# Revenue is counted from visits, and used codes prove what a doctor was billed for. Neither holds health data.
_KEEP = {PatientVisit.__tablename__, SubscriptionCode.__tablename__}


async def erase_patient(session: AsyncSession, patient_id: int, *, delete_row: bool = False) -> None:
    """
    Delete everything stored about a patient and blank the account, so a new table or column that
    belongs to patients is covered without a change here. The empty row stays for the visit counts,
    unless `delete_row` (test data only) removes it and the visits too.
    """
    # Children first: meal logs and doctor edits point at plans.
    for table in reversed(Base.metadata.sorted_tables):
        if table.name in _KEEP or table.name == Patient.__tablename__:
            continue
        for column in table.columns:
            if any(fk.column is Patient.__table__.c.id for fk in column.foreign_keys):
                await session.execute(delete(table).where(column == patient_id))
    await session.execute(delete(RefreshToken).where(RefreshToken.role == "patient", RefreshToken.user_id == patient_id))
    await session.execute(update(SubscriptionCode).where(
        SubscriptionCode.reserved_by == patient_id, SubscriptionCode.is_used.is_(False)).values(reserved_by=None, reserved_at=None))

    if delete_row:
        await session.execute(update(SubscriptionCode).where(
            SubscriptionCode.used_by_patient_id == patient_id).values(used_by_patient_id=None, reserved_by=None))
        await session.execute(delete(PatientVisit).where(PatientVisit.patient_id == patient_id))
        await session.execute(delete(Patient).where(Patient.id == patient_id))
        return

    await session.execute(update(PatientVisit).where(PatientVisit.patient_id == patient_id).values(token_2="erased"))
    blank = {c.name: None for c in Patient.__table__.columns if c.nullable and c.name not in ("created_at", "updated_at")}
    await session.execute(update(Patient).where(Patient.id == patient_id).values({
        **blank,
        "name": f"erased_{patient_id}",
        "email": f"erased_{patient_id}@deleted.local",
        "hashed_password": f"!{secrets.token_hex(32)}",  # not a bcrypt hash, so nothing matches it
        "gender": "", "height_cm": 0, "weight_kg": 0, "activity_level": "", "diet_type": "", "region": "",
        "role": "patient", "user_type": "standalone", "subscription_status": "inactive",
        "token_1_active": False, "is_active": False,
    }))
