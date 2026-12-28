"""Subscriptions, visit cycles, codes, renewals and flagged visits against a real database.

Run: DATABASE_URL=<test database> python tests/test_billing_db.py   (creates and removes its own accounts)
"""
import asyncio
import os
import secrets
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if "mityahar_test" not in os.environ.get("DATABASE_URL", ""):
    sys.exit("Set DATABASE_URL to the mityahar_test database")

import httpx  # noqa: E402
from sqlalchemy import delete, select, update  # noqa: E402

from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.main import app  # noqa: E402
from app.models.db_models import (  # noqa: E402
    Admin, AuditLog, Doctor, Patient, PatientRequest, PatientVisit, PendingVisitApproval, RefreshToken, SubscriptionCode,
)

TAG = secrets.token_hex(4)
DAY = timedelta(days=1)
failed = 0


def check(name, ok, info=""):
    global failed
    failed += not ok
    print("PASS" if ok else "FAIL", name, "" if ok else info)


def near(a, b):
    return a is not None and abs(a - b) < timedelta(minutes=1)


async def main():
    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as s:
        docs = [Doctor(email=f"d{i}_{TAG}@example.com", hashed_password="x", name=f"D{i}") for i in (1, 2)]
        pat = Patient(email=f"p_{TAG}@example.com", hashed_password="x", name="P", gender="", height_cm=0, weight_kg=0,
                      activity_level="S", diet_type="Vegetarian", region="North")
        adm = Admin(email=f"a_{TAG}@example.com", hashed_password="x", name="A")
        s.add_all([*docs, pat, adm])
        await s.flush()
        d1, d2, pid, aid = docs[0].id, docs[1].id, pat.id, adm.id
        s.add_all([
            SubscriptionCode(doctor_id=d1, code=f"A{TAG}", expires_at=now + DAY, reserved_by=pid, reserved_at=now),
            SubscriptionCode(doctor_id=d2, code=f"B{TAG}", expires_at=now + DAY),
            SubscriptionCode(doctor_id=d2, code=f"C{TAG}", expires_at=now - DAY),
        ])
        await s.commit()

    def auth(role, id_):
        return {"headers": {"Authorization": "Bearer " + create_access_token(
            {"sub": "x", "role": role, f"{role}_id": id_, "sub_status": "active"})}}
    P, D1, D2, A = auth("patient", pid), auth("doctor", d1), auth("doctor", d2), auth("admin", aid)

    async def patient():
        async with AsyncSessionLocal() as s:
            return await s.get(Patient, pid)

    async def cycles(doctor_id):
        async with AsyncSessionLocal() as s:
            return list((await s.scalars(select(PatientVisit).where(
                PatientVisit.patient_id == pid, PatientVisit.doctor_id == doctor_id).order_by(PatientVisit.cycle_start))).all())

    async def write(stmt):
        async with AsyncSessionLocal() as s:
            await s.execute(stmt)
            await s.commit()

    app.state.limiter.enabled = False
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://t/api/v1", timeout=60) as c:
            check("expired code is refused", (await c.post("/patients/activate", json={"code": f"C{TAG}"}, **P)).status_code == 400)
            r = await c.post("/patients/activate", json={"code": f"B{TAG}"}, **P)
            p = await patient()
            check("the typed code wins over the reserved one", r.status_code == 200 and p.doctor_id == d2, r.text)
            async with AsyncSessionLocal() as s:
                freed = await s.scalar(select(SubscriptionCode).where(SubscriptionCode.code == f"A{TAG}"))
            check("the unused reserved code is free again", freed.reserved_by is None and not freed.is_used)
            check("30 days and one cycle", near(p.token_1_expiry, now + 30 * DAY) and len(await cycles(d2)) == 1)
            check("used code is refused", (await c.post("/patients/activate", json={"code": f"B{TAG}"}, **P)).status_code == 400)

            r = await c.post("/patients/request-doctor", json={"doctor_id": d1}, **P)
            check("active patient can't ask another doctor", r.status_code == 409, r.text)
            async with AsyncSessionLocal() as s:
                req = PatientRequest(patient_id=pid, doctor_id=d1, status="pending", requested_at=now)
                s.add(req)
                await s.commit()
                rid = req.id
            r = await c.post(f"/doctor/requests/{rid}/accept", **D1)
            check("another doctor can't take an active patient", r.status_code == 409 and (await patient()).doctor_id == d2, r.text)

            check("renewal without a request is refused", (await c.post(f"/doctor/patients/{pid}/approve-renewal", **D2)).status_code == 409)
            check("patient asks to renew", (await c.post("/patients/request-renewal", **P)).status_code == 200
                  and (await patient()).renewal_requested_at is not None)
            both = await asyncio.gather(*(c.post(f"/doctor/patients/{pid}/approve-renewal", **D2) for _ in range(2)))
            p, cs = await patient(), await cycles(d2)
            check("a double click renews once", sorted(r.status_code for r in both) == [200, 409], [r.text for r in both])
            check("early renewal adds to what is left", near(p.token_1_expiry, now + 60 * DAY), p.token_1_expiry)
            check("the next cycle starts when this one ends", len(cs) == 2 and cs[1].cycle_start == cs[0].cycle_expiry)
            check("approval doesn't show the visit code", "token_2" not in "".join(r.text for r in both))

            r = await c.get("/patients/my-visit", **P)
            check("the patient sees the running cycle's code", r.json()["token_2"] == cs[0].token_2, r.text)
            r = await c.get(f"/doctor/patients/{pid}/visits", **D2)
            check("the doctor sees started cycles without codes", len(r.json()) == 1 and "token_2" not in r.json()[0], r.text)
            check("next month's code doesn't work yet", (await c.post(
                f"/doctor/patients/{pid}/record-visit", json={"token_2": cs[1].token_2}, **D2)).status_code == 400)
            r = await c.post(f"/doctor/patients/{pid}/record-visit", json={"token_2": cs[0].token_2}, **D2)
            check("first visit is free", r.status_code == 200 and r.json()["charged"] is False, r.text)

            flags = await asyncio.gather(*(c.post(
                f"/doctor/patients/{pid}/flag-visit", json={"reason_code": "phone_not_present"}, **D2) for _ in range(2)))
            check("one flagged visit per day", sorted(r.status_code for r in flags) == [201, 409], [r.text for r in flags])
            fid = next(r.json()["pending_visit_id"] for r in flags if r.status_code == 201)
            # The visit was on day 20 of a cycle that ended 5 days ago; the answer comes in the next cycle.
            await write(update(PatientVisit).where(PatientVisit.id == cs[0].id).values(cycle_start=now - 35 * DAY, cycle_expiry=now - 5 * DAY))
            await write(update(PatientVisit).where(PatientVisit.id == cs[1].id).values(cycle_start=now - 5 * DAY, cycle_expiry=now + 25 * DAY))
            await write(update(PendingVisitApproval).where(PendingVisitApproval.id == fid).values(visit_date=now - 15 * DAY))
            r = await c.post(f"/patients/pending-visits/{fid}/respond", json={"action": "approve"}, **P)
            old, new = await cycles(d2)
            check("a late answer charges the cycle of the visit", r.status_code == 200 and old.visit_counter == 1
                  and new.visit_counter == 0 and near(old.last_charged_at, now - 15 * DAY), r.text)

            cron = {"headers": {"X-Cron-Secret": os.environ.get("CRON_SECRET", "")}}
            await write(update(Patient).where(Patient.id == pid).values(
                token_1_active=False, token_1_expiry=now - DAY, subscription_end_date=now - DAY))
            r = await c.post("https://t/internal/cron/deactivate-expired-patients", **cron)
            check("an ended subscription becomes inactive", r.status_code == 200 and (await patient()).subscription_status == "inactive", r.text)

            check("the renewal had closed the old request", (await c.post(f"/doctor/requests/{rid}/accept", **D1)).status_code == 404)
            r = await c.post("/patients/request-doctor", json={"doctor_id": d1}, **P)
            check("after it ended the patient can ask another doctor", r.status_code == 201, r.text)
            rid = r.json()["request_id"]
            r = await c.post(f"/doctor/requests/{rid}/accept", **D1)
            p = await patient()
            check("and that doctor can accept", r.status_code == 200 and p.doctor_id == d1
                  and near(p.token_1_expiry, now + 30 * DAY), r.text)

            r = await c.delete(f"/doctor/patients/{pid}", **D1)
            p = await patient()
            check("removal ends everything", r.status_code == 200 and (p.doctor_id, p.token_1_active, p.token_1_expiry, p.subscription_status)
                  == (None, False, None, "inactive"), r.text)
            check("the old request is closed", (await c.get("/patients/request-status", **P)).json()["status"] == "closed")

            r = await c.patch(f"/admin/patients/{pid}/subscription/override?status=active&days=90", **A)
            p = await patient()
            check("admin override sets the real end date", r.status_code == 200 and p.token_1_active and near(p.token_1_expiry, now + 90 * DAY), r.text)
            check("the daily job leaves it alone", (await c.post(
                "https://t/internal/cron/deactivate-expired-patients", **cron)).status_code == 200 and (await patient()).subscription_status == "active")

            check("doctor off", (await c.patch(f"/admin/doctors/{d1}/deactivate", **A)).status_code == 200
                  and (await c.get("/doctor/requests", **D1)).status_code == 403)
            check("doctor on again", (await c.patch(f"/admin/doctors/{d1}/activate", **A)).status_code == 200
                  and (await c.get("/doctor/requests", **D1)).status_code == 200)
    finally:
        async with AsyncSessionLocal() as s:
            for model in (PendingVisitApproval, PatientVisit, PatientRequest):
                await s.execute(delete(model).where(model.patient_id == pid))
            await s.execute(delete(SubscriptionCode).where(SubscriptionCode.doctor_id.in_([d1, d2])))
            await s.execute(delete(RefreshToken).where(RefreshToken.role == "patient", RefreshToken.user_id == pid))
            await s.execute(delete(AuditLog).where(
                ((AuditLog.actor_role == "admin") & (AuditLog.actor_id == aid)) | ((AuditLog.actor_role == "doctor") & AuditLog.actor_id.in_([d1, d2]))
                | ((AuditLog.actor_role == "patient") & (AuditLog.actor_id == pid))))
            await s.execute(delete(Patient).where(Patient.id == pid))
            await s.execute(delete(Doctor).where(Doctor.id.in_([d1, d2])))
            await s.execute(delete(Admin).where(Admin.id == aid))
            await s.commit()
    print("ALL PASSED" if not failed else f"{failed} FAILED")
    return failed


if __name__ == "__main__":
    sys.exit(1 if asyncio.run(main()) else 0)
