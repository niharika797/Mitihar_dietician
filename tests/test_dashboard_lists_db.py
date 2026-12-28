"""The extra facts the doctor and admin lists show: plan status, last food log, allergens, patients per doctor.

Run: DATABASE_URL=<test database> python tests/test_dashboard_lists_db.py   (creates and removes its own accounts)
"""
import asyncio
import os
import secrets
import sys
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if "mityahar_test" not in os.environ.get("DATABASE_URL", ""):
    sys.exit("Set DATABASE_URL to the mityahar_test database")

import httpx  # noqa: E402
from sqlalchemy import delete, select  # noqa: E402

from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.main import app  # noqa: E402
from app.models import db_models as m  # noqa: E402
from app.services.dish_safety import contains  # noqa: E402

TAG = secrets.token_hex(4)
failed = 0


def check(name, ok, info=""):
    global failed
    failed += not ok
    print("PASS" if ok else "FAIL", name, "" if ok else info)


def patient(n, did, **kw):
    return m.Patient(email=f"dl{n}_{TAG}@example.com", hashed_password="x", name=f"Dl{n} {TAG}", gender="Female", height_cm=160,
                     weight_kg=60, bmi=23.4, tdee=1800, activity_level="LA", diet_type="Vegetarian", region="North",
                     subscription_status="active", doctor_id=did, **kw)


async def main():
    dish = {"name": "Mystery", "ingredients": [], "declared": None}
    check("allergens: unknown is not the same as none", contains(dish) is None and contains({**dish, "declared": []}) == [])
    check("allergens: found in the ingredients", contains({**dish, "ingredients": ["Paneer"]}) == ["dairy"])

    async with AsyncSessionLocal() as s:
        docs = [m.Doctor(email=f"dld{i}_{TAG}@example.com", hashed_password="x", name=f"Dld{i} {TAG}", is_active=i == 0) for i in (0, 1)]
        adm = m.Admin(email=f"dla_{TAG}@example.com", hashed_password="x", name="Dla")
        s.add_all([*docs, adm])
        await s.flush()
        did, other = docs[0].id, docs[1].id
        pats = [patient(0, did), patient(1, did, renewal_requested=True), patient(2, did), patient(3, other)]
        s.add_all(pats)
        await s.flush()
        ids = [p.id for p in pats]
        week = date.today()
        s.add_all([
            m.Recommendation(patient_id=ids[0], generation_version=2, week_start_date=week, meals=[], is_active=False, approval_status="draft"),
            m.Recommendation(patient_id=ids[0], generation_version=2, week_start_date=week, meals=[], is_active=True, approval_status="approved"),
            m.Recommendation(patient_id=ids[1], generation_version=2, week_start_date=week, meals=[], is_active=True, approval_status="draft"),
            m.Recommendation(patient_id=ids[3], generation_version=2, week_start_date=week, meals=[], is_active=True, approval_status="draft"),
            m.MealLog(patient_id=ids[0], logged_date=week - timedelta(days=9)),
            m.MealLog(patient_id=ids[0], logged_date=week - timedelta(days=2)),
        ])
        await s.commit()
        aid = adm.id
    doc = {"headers": {"Authorization": "Bearer " + create_access_token({"sub": f"dld0_{TAG}@example.com", "role": "doctor", "doctor_id": did})}}
    admin = {"headers": {"Authorization": "Bearer " + create_access_token({"sub": f"dla_{TAG}@example.com", "role": "admin", "admin_id": aid})}}
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t/api/v1", timeout=60) as c:
            r = await c.get("/doctor/patients", **doc)
            rows = {p["id"]: p for p in r.json()["patients"]}
            check("patients: only this doctor's", set(rows) == set(ids[:3]), r.text[:200])
            check("patients: plan status", [rows[i]["plan_status"] for i in ids[:3]] == ["approved", "draft", None], rows)
            check("patients: last food log", rows[ids[0]]["last_food_log"] == str(week - timedelta(days=2)) and rows[ids[2]]["last_food_log"] is None)
            for what in ("plan", "renewal"):
                j = (await c.get("/doctor/patients", params={"waiting_for": what}, **doc)).json()
                check(f"patients waiting for {what}: one, and counted", [p["id"] for p in j["patients"]] == [ids[1]] and j["total"] == 1, j)
            one = await c.get(f"/doctor/patients/{ids[0]}", **doc)
            check("patient page: same facts", one.json()["plan_status"] == "approved" and one.json()["daily_calorie_target"] > 0, one.text[:200])
            check("patient page: another doctor's patient is not found", (await c.get(f"/doctor/patients/{ids[3]}", **doc)).status_code == 404)

            every = (await c.get("/doctor/recipes", params={"search": "paneer", "page_size": 100}, **doc)).json()
            check("recipes: paneer dishes contain dairy", bool(every) and all("dairy" in f["contains"] for f in every))
            r = await c.get("/doctor/recipes", params={"without": "dairy", "page_size": 100}, **doc)
            check("recipes without dairy: none has it, none is unknown", bool(r.json()) and all(f["contains"] is not None and "dairy" not in f["contains"] for f in r.json()), r.text[:200])
            check("recipes: an allergen we do not know is refused", (await c.get("/doctor/recipes", params={"without": "x"}, **doc)).status_code == 422)

            r = await c.get("/admin/doctors", **admin)
            counts = {d["id"]: d["patient_count"] for d in r.json()}
            check("admin: patients per doctor, inactive doctors too", (counts.get(did), counts.get(other)) == (3, 1), r.text[:200])
    finally:
        async with AsyncSessionLocal() as s:
            await s.execute(delete(m.MealLog).where(m.MealLog.patient_id.in_(ids)))
            await s.execute(delete(m.Recommendation).where(m.Recommendation.patient_id.in_(ids)))
            await s.execute(delete(m.Patient).where(m.Patient.id.in_(ids)))
            await s.execute(delete(m.Doctor).where(m.Doctor.id.in_([did, other])))
            await s.execute(delete(m.Admin).where(m.Admin.id == aid))
            await s.commit()
            assert not (await s.execute(select(m.Patient.id).where(m.Patient.id.in_(ids)))).all()
    print("ALL PASSED" if not failed else f"{failed} FAILED")
    return failed


if __name__ == "__main__":
    sys.exit(1 if asyncio.run(main()) else 0)
