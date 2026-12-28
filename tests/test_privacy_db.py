"""Erasing a patient, the access log and private dishes against a real database.

Run: DATABASE_URL=<test database> python tests/test_privacy_db.py   (creates and removes its own accounts)
"""
import asyncio
import os
import secrets
import sys
from datetime import date, datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if "mityahar_test" not in os.environ.get("DATABASE_URL", ""):
    sys.exit("Set DATABASE_URL to the mityahar_test database")

import httpx  # noqa: E402
from sqlalchemy import delete, func, select  # noqa: E402

from app.core.database import AsyncSessionLocal, Base  # noqa: E402
from app.core.security import create_access_token, get_password_hash  # noqa: E402
from app.main import app  # noqa: E402
from app.models import db_models as m  # noqa: E402
from app.services.erasure_service import erase_patient  # noqa: E402

TAG = secrets.token_hex(4)
PW = "Pw" + secrets.token_hex(6) + "1"
failed = 0


def check(name, ok, info=""):
    global failed
    failed += not ok
    print("PASS" if ok else "FAIL", name, "" if ok else info)


async def fill(s, did, pid):
    """One row in every kind of table that points at a patient, with the links that block a careless delete."""
    now = datetime.now(timezone.utc)
    rec = m.Recommendation(patient_id=pid, generation_version=2, week_start_date=date.today(), meals=[])
    visit = m.PatientVisit(patient_id=pid, doctor_id=did, token_2="TKN2-SECRET", cycle_start=now,
                           cycle_expiry=now + timedelta(days=30), visit_counter=2)
    s.add_all([rec, visit])
    await s.flush()
    food = await s.scalar(select(m.FoodItem.id).limit(1))
    s.add_all([
        m.MealLog(patient_id=pid, recommendation_id=rec.id, logged_date=date.today()),
        m.DoctorMealOverride(patient_id=pid, doctor_id=did, override_date=date.today(), meal_type="Lunch"),
        m.MealRating(patient_id=pid, food_item_id=food, recommendation_id=rec.id, rating=4),
        m.ProgressLog(patient_id=pid, log_date=date.today()),
        m.ClinicalNote(patient_id=pid, doctor_id=did, content="private"),
        m.PatientRequest(patient_id=pid, doctor_id=did, status="accepted", requested_at=now),
        m.PendingVisitApproval(patient_id=pid, doctor_id=did, patient_visit_id=visit.id, visit_date=now),
        m.SubscriptionCode(doctor_id=did, code=f"U{TAG}{pid}", is_used=True, used_by_patient_id=pid, reserved_by=pid, expires_at=now),
        m.SubscriptionCode(doctor_id=did, code=f"R{TAG}{pid}", is_used=False, reserved_by=pid, expires_at=now),
        m.RefreshToken(jti=secrets.token_hex(16), family_id=secrets.token_hex(16), role="patient", user_id=pid, expires_at=now),
    ])


async def leftovers(s, pid):
    found = {}
    for table in Base.metadata.sorted_tables:
        for col in table.columns:
            if any(fk.column is m.Patient.__table__.c.id for fk in col.foreign_keys):
                n = await s.scalar(select(func.count()).select_from(table).where(col == pid))
                if n:
                    found[f"{table.name}.{col.name}"] = n
    return found


async def main():
    async with AsyncSessionLocal() as s:
        docs = [m.Doctor(email=f"d{i}_{TAG}@example.com", hashed_password="x", name=f"Dr {i}") for i in (1, 2)]
        s.add_all(docs)
        await s.flush()
        did, other = docs[0].id, docs[1].id
        pats = [m.Patient(email=f"p{i}_{TAG}@example.com", hashed_password=get_password_hash(PW), name="P", gender="Male", height_cm=170,
                          weight_kg=70, activity_level="S", diet_type="Vegetarian", region="North", doctor_id=did, phone="9999999999",
                          date_of_birth=date(1990, 1, 1), google_id=f"g{i}{TAG}", smoking=True, food_allergies=["Peanuts"],
                          subscription_status="active") for i in (1, 2)]
        s.add_all(pats)
        await s.flush()
        p1, p2 = pats[0].id, pats[1].id
        dish = m.FoodItem(recipe_name=f"Private {TAG}", source="doctor", doctor_id=did, is_verified=False, cal_per_serving=100,
                          diet_type="Vegetarian", slot_type="main_dish")
        s.add(dish)
        await s.flush()
        fid = dish.id
        await fill(s, did, p1)
        await fill(s, did, p2)
        await s.commit()

    def auth(role, id_):
        return {"headers": {"Authorization": "Bearer " + create_access_token(
            {"sub": "x", "role": role, f"{role}_id": id_, "sub_status": "active"})}}

    async def logged(action, entity):
        async with AsyncSessionLocal() as s:
            return await s.scalar(select(func.count()).select_from(m.AuditLog).where(
                m.AuditLog.action == action, m.AuditLog.entity_id == entity, m.AuditLog.actor_id.in_([did, other, p1])))

    app.state.limiter.enabled = False
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://t/api/v1", timeout=60) as c:
            check("the profile names the doctor", (await c.get("/users/me", **auth("patient", p1))).json()["doctor_name"] == "Dr 1")
            check("a child's birth date is refused", (await c.put(
                "/users/me", json={"date_of_birth": str(date.today().replace(year=date.today().year - 10))}, **auth("patient", p1))).status_code == 422)
            r = await c.post("/users/me/notification-preferences", json={"preferences": {"plan_updates": False, "junk": "x"}}, **auth("patient", p1))
            check("only known notification switches are stored", r.json() == {"plan_updates": False}, r.text)

            check("doctor opens a record", (await c.get(f"/doctor/patients/{p1}", **auth("doctor", did))).status_code == 200)
            check("that is logged", await logged("get_patient", p1) == 1)
            check("another doctor is refused and leaves no 'opened' entry", (await c.get(
                f"/doctor/patients/{p1}", **auth("doctor", other))).status_code == 404 and await logged("get_patient", p1) == 1)
            check("a bad id is 422", (await c.get("/doctor/patients/abc", **auth("doctor", did))).status_code == 422)

            async def sees(d):
                return [x["id"] for x in (await c.get(f"/doctor/recipes?search=Private {TAG}", **auth("doctor", d))).json()]
            check("a private dish shows only to its doctor", await sees(did) == [fid] and await sees(other) == [])

            r = await c.request("DELETE", "/users/me", json={"password": "wrong"}, **auth("patient", p1))
            check("wrong password doesn't delete", r.status_code == 401, r.text)
            r = await c.request("DELETE", "/users/me", json={"password": PW}, **auth("patient", p1))
            check("the patient deletes the account", r.status_code == 200, r.text)
            check("it is logged", await logged("delete_account", p1) == 1)
            async with AsyncSessionLocal() as s:
                left = await leftovers(s, p1)
                p = await s.get(m.Patient, p1)
                visit = await s.scalar(select(m.PatientVisit).where(m.PatientVisit.patient_id == p1))
                tokens = await s.scalar(select(func.count()).select_from(m.RefreshToken).where(m.RefreshToken.role == "patient", m.RefreshToken.user_id == p1))
            check("only visit counts and used codes stay", left == {
                "patient_visits.patient_id": 1, "subscription_codes.used_by_patient_id": 1, "subscription_codes.reserved_by": 1}, left)
            check("visits keep the count, not the code", visit.visit_counter == 2 and visit.token_2 == "erased")
            kept = {k: getattr(p, k) for k in ("phone", "date_of_birth", "google_id", "smoking", "food_allergies", "doctor_id", "token_1") if getattr(p, k)}
            check("the row is blank", not kept and p.gender == "" and float(p.weight_kg) == 0 and p.is_active is False and tokens == 0, kept)

            async with AsyncSessionLocal() as s:
                await erase_patient(s, p2, delete_row=True)
                await s.commit()
                check("hard delete leaves nothing", await leftovers(s, p2) == {} and await s.get(m.Patient, p2) is None)
    finally:
        async with AsyncSessionLocal() as s:
            for pid in (p1, p2):
                await erase_patient(s, pid, delete_row=True)
            await s.execute(delete(m.SubscriptionCode).where(m.SubscriptionCode.doctor_id == did))
            await s.execute(delete(m.FoodItem).where(m.FoodItem.id == fid))
            await s.execute(delete(m.AuditLog).where(m.AuditLog.entity_id.in_([p1, p2]), m.AuditLog.entity_type == "patient"))
            await s.execute(delete(m.Doctor).where(m.Doctor.id.in_([did, other])))
            await s.commit()
    print("ALL PASSED" if not failed else f"{failed} FAILED")
    return failed


if __name__ == "__main__":
    sys.exit(1 if asyncio.run(main()) else 0)
