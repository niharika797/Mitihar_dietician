"""The Monday job summarises plans that started on any weekday, and counts failures.

Run: DATABASE_URL=<test database> python tests/test_weekly_job_db.py   (creates and removes its own account)
"""
import asyncio
import os
import secrets
import sys
from datetime import timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if "mityahar_test" not in os.environ.get("DATABASE_URL", ""):
    sys.exit("Set DATABASE_URL to the mityahar_test database")

from sqlalchemy import select  # noqa: E402

from app.core.clock import local_today  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.core.database import AsyncSessionLocal  # noqa: E402
from app.models.db_models import Patient, Recommendation, WeeklyPatientSummary  # noqa: E402
from app.routers import internal  # noqa: E402
from app.services.erasure_service import erase_patient  # noqa: E402


async def main():
    monday = local_today() - timedelta(days=local_today().weekday() + 7)
    ended = {monday - timedelta(days=6), monday - timedelta(days=3), monday}   # their 7 days ended last week
    other = {monday - timedelta(days=7), monday + timedelta(days=1)}           # earlier, or still running
    async with AsyncSessionLocal() as s:
        pat = Patient(email=f"w_{secrets.token_hex(4)}@example.com", hashed_password="x", name="W", gender="", height_cm=0,
                      weight_kg=0, activity_level="S", diet_type="Vegetarian", region="North")
        s.add(pat)
        await s.flush()
        pid = pat.id
        s.add_all([Recommendation(patient_id=pid, generation_version=2, is_active=False, week_start_date=d, meals=[]) for d in ended | other])
        await s.commit()
    real = internal.compute_weekly_summary
    try:
        first = await internal.complete_expired_plans_endpoint(settings.CRON_SECRET)
        async with AsyncSessionLocal() as s:
            stored = set((await s.scalars(select(WeeklyPatientSummary.week_start_date).where(WeeklyPatientSummary.patient_id == pid))).all())
        assert stored == ended, stored

        async def broken(db, patient_id, week_start):
            if patient_id == pid and week_start == monday:
                raise RuntimeError("test")
            return await real(db, patient_id, week_start)
        internal.compute_weekly_summary = broken
        second = await internal.complete_expired_plans_endpoint(settings.CRON_SECRET)
        assert (second["failed"], second["processed"]) == (first["failed"] + 1, first["processed"] - 1), (first, second)
        print("ALL PASSED")
    finally:
        internal.compute_weekly_summary = real
        async with AsyncSessionLocal() as s:
            await erase_patient(s, pid, delete_row=True)
            await s.commit()


asyncio.run(main())
