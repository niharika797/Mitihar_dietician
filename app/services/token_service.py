"""
Token service — generates and manages Token 1 (permanent patient ID)
and Token 2 (monthly visit tracker).
"""
import secrets
from datetime import datetime, timezone, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.db_models import Patient, PatientRequest, PatientVisit, SubscriptionCode

# ── Billing / cycle constants ─────────────────────────────────────────────
# These were literals scattered across patients.py, doctor.py and admin.py.
# Named here because they are the knobs a future multi-month plan turns.

VISIT_CHARGE_INR = 1500
"""Consultation charge per chargeable visit.

There is no invoice table — revenue is derived as
`SUM(patient_visits.visit_counter) * VISIT_CHARGE_INR` (admin.py). So
incrementing visit_counter IS the billing event, and this constant is the
only place the rate is defined. Docstrings here previously said ₹1,200
while admin.py computed ₹1,500; the ₹1,500 the money math used wins.
"""

CYCLE_DAYS = 30
"""Length of one visit cycle (one PatientVisit row).

A future 3/6-month plan is modelled as N *sequential* monthly cycles, not one
long cycle — that keeps is_chargeable_visit, the grace window, and admin.py's
revenue-by-cycle_start-month attribution all working unchanged. Do not stretch
this to 90/180; mint more cycles instead, as set_subscription does.
"""

VISIT_GRACE_DAYS = 15
"""Free-visit window: the initial consultation is free within this many days of
cycle_start, and follow-ups within this many days of the last charge are free."""


# No 0/O or 1/I/L: patients read the code out and doctors type it.
_CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def generate_token_1(patient_id: int) -> str:
    """
    Generate a permanent Token 1 for a patient.
    Format: TKN1-PAT-XXXXX  (e.g. TKN1-PAT-00142)
    The patient_id is zero-padded to 5 digits.
    """
    return f"TKN1-PAT-{patient_id:05d}"


def generate_token_2() -> str:
    """
    Generate a fresh Token 2 for a new 30-day visit cycle.
    Format: TKN2-XXXXXXXX  (e.g. TKN2-AB3K7MQ9)
    """
    return "TKN2-" + "".join(secrets.choice(_CODE_LETTERS) for _ in range(8))


async def current_cycle(session: AsyncSession, patient_id: int, doctor_id: int, at: datetime | None = None) -> PatientVisit | None:
    """The visit cycle that covers `at` (now by default), locked so two visits can't be counted at once.
    A renewed patient also has a cycle that hasn't started yet, so both ends are checked."""
    at = at or datetime.now(timezone.utc)
    result = await session.execute(
        select(PatientVisit).where(
            PatientVisit.patient_id == patient_id,
            PatientVisit.doctor_id == doctor_id,
            PatientVisit.cycle_start <= at,
            PatientVisit.cycle_expiry > at,
        ).order_by(PatientVisit.cycle_start.desc()).with_for_update()
    )
    return result.scalars().first()


async def set_subscription(session: AsyncSession, patient: Patient, doctor_id: int | None, until: datetime | None = None) -> datetime:
    """
    Start or extend a subscription: the only place that does. Returns the new end.

    Without `until` it adds CYCLE_DAYS. Paying early never loses days: with the same doctor the
    time is added to what is left. Then it adds back-to-back visit cycles up to that end, so
    running cycles keep their visit code and charges.
    """
    now = datetime.now(timezone.utc)
    await session.refresh(patient, with_for_update=True)
    if until is None:
        left = patient.token_1_expiry if patient.token_1_active and patient.doctor_id == doctor_id else None
        until = max(now, left or now) + timedelta(days=CYCLE_DAYS)

    patient.doctor_id = doctor_id
    patient.user_type = "doctor_assigned" if doctor_id else "standalone"
    patient.subscription_status = "active"
    patient.subscription_end_date = until
    patient.token_1 = patient.token_1 or generate_token_1(patient.id)
    patient.token_1_active = True
    patient.token_1_expiry = until
    patient.renewal_requested = False
    patient.renewal_requested_at = None
    patient.expiring_soon = False

    if doctor_id:
        last = await session.scalar(
            select(PatientVisit.cycle_expiry)
            .where(PatientVisit.patient_id == patient.id, PatientVisit.doctor_id == doctor_id)
            .order_by(PatientVisit.cycle_expiry.desc()).limit(1)
        )
        start = max(now, last or now)
        while start < until - timedelta(hours=1):  # older rows end a moment apart from their subscription
            end = start + timedelta(days=CYCLE_DAYS)
            session.add(PatientVisit(patient_id=patient.id, doctor_id=doctor_id, token_2=generate_token_2(),
                                     cycle_start=start, cycle_expiry=end, visit_counter=0))
            start = end
        # Other doctors must not be able to take over a patient who is now connected.
        await session.execute(
            update(PatientRequest)
            .where(PatientRequest.patient_id == patient.id, PatientRequest.status == "pending")
            .values(status="closed", responded_at=now)
        )
    await session.flush()
    return until


async def renew(session: AsyncSession, patient: Patient) -> datetime | None:
    """Approve a renewal request. None if there is none, so a double click can't add two months."""
    claimed = await session.execute(
        update(Patient)
        .where(Patient.id == patient.id, Patient.renewal_requested.is_(True), Patient.doctor_id.isnot(None))
        .values(renewal_requested=False).returning(Patient.doctor_id)
        .execution_options(synchronize_session=False)
    )
    row = claimed.first()
    return await set_subscription(session, patient, row[0]) if row else None


async def disconnect_patients(session: AsyncSession, *where) -> None:
    """End the subscription and the doctor link of the matching patients. Accounts and visit history stay."""
    ids = list((await session.scalars(select(Patient.id).where(*where).with_for_update())).all())
    await session.execute(update(Patient).where(Patient.id.in_(ids)).values(
        doctor_id=None, user_type="standalone", subscription_status="inactive", subscription_end_date=None,
        token_1_active=False, token_1_expiry=None,
        renewal_requested=False, renewal_requested_at=None, expiring_soon=False,
    ))
    # An old "accepted" request would make the app wait for a doctor who is gone.
    await session.execute(update(PatientRequest).where(
        PatientRequest.patient_id.in_(ids), PatientRequest.status == "accepted").values(status="closed"))
    await session.execute(update(SubscriptionCode).where(
        SubscriptionCode.reserved_by.in_(ids), SubscriptionCode.is_used.is_(False)).values(reserved_by=None, reserved_at=None))


def is_chargeable_visit(
    last_charged_at: datetime | None,
    visit_counter: int = 0,
    cycle_start: datetime | None = None,
    now: datetime | None = None,
) -> bool:
    """
    Determine whether a clinic visit should incur the ₹1,500 consultation charge.

    Rules:
    1. First visit (visit_counter == 0) within VISIT_GRACE_DAYS of cycle_start
       (Token 1 activation) → FREE.  This is the initial consultation included
       in the monthly subscription fee.

    2. First visit after the grace window → CHARGED.
       The patient delayed their initial consultation past the grace period.

    3. Subsequent visits (visit_counter > 0):
       - If > VISIT_GRACE_DAYS since last_charged_at → CHARGED.
       - If ≤ VISIT_GRACE_DAYS since last_charged_at → FREE (follow-up).

    The grace gap between charges prevents a doctor from billing a quick
    follow-up appointment at the same rate as a full consultation.

    `now` is the instant the visit is judged against, defaulting to wall-clock.
    Pass it explicitly when the visit happened at a different time than the
    decision — e.g. a doctor-flagged visit approved by the patient days later
    must be priced as of the visit date, or the approval delay itself changes
    the price.
    """
    if now is None:
        now = datetime.now(timezone.utc)

    def _to_utc(dt: datetime) -> datetime:
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)

    now = _to_utc(now)

    # ── Rule 1 & 2: First visit ever in this cycle ────────────────────────
    if visit_counter == 0:
        if cycle_start is None:
            return True  # No cycle info → charge (safe default)
        days_since_activation = (now - _to_utc(cycle_start)).days
        return days_since_activation > VISIT_GRACE_DAYS

    # ── Rule 3: Subsequent visits ─────────────────────────────────────────
    if last_charged_at is None:
        return True  # Should not happen for counter > 0, but charge if so
    return (now - _to_utc(last_charged_at)).days > VISIT_GRACE_DAYS
