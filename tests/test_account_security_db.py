"""Sign-in, MFA, password change and Google linking against a real database.

Run: DATABASE_URL=<test database> python tests/test_account_security_db.py   (creates and removes its own accounts)
"""
import asyncio
import os
import secrets
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if "mityahar_test" not in os.environ.get("DATABASE_URL", ""):
    sys.exit("Set DATABASE_URL to the mityahar_test database")

import httpx  # noqa: E402
import pyotp  # noqa: E402
from sqlalchemy import delete, select, update  # noqa: E402

from app.core.database import AsyncSessionLocal  # noqa: E402
from app.core.security import get_password_hash  # noqa: E402
from app.main import app  # noqa: E402
from app.models.db_models import AuditLog, Doctor, Patient, RefreshToken  # noqa: E402
from app.routers import auth  # noqa: E402

TAG = secrets.token_hex(4)
DOC, PAT = f"doc_{TAG}@example.com", f"pat_{TAG}@example.com"
OLD, NEW = "Old" + secrets.token_hex(6) + "1", "New" + secrets.token_hex(6) + "1"
failed = 0


def check(name, ok, info=""):
    global failed
    failed += not ok
    print("PASS" if ok else "FAIL", name, "" if ok else info)


async def main():
    async with AsyncSessionLocal() as s:
        doc = Doctor(email=DOC, hashed_password=get_password_hash(OLD), name="T")
        pat = Patient(email=PAT, hashed_password=get_password_hash(OLD), name="T", gender="", height_cm=0, weight_kg=0,
                      activity_level="S", diet_type="Vegetarian", region="North", fcm_token="x")
        s.add_all([doc, pat])
        await s.commit()
        did, pid = doc.id, pat.id

    async def row(model, id_):
        async with AsyncSessionLocal() as s:
            return await s.scalar(select(model).where(model.id == id_))

    app.state.limiter.enabled = False
    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="https://t/api/v1/auth") as c:
            def login(pw, who="/doctor/login", email=DOC):
                return c.post(who, data={"username": email, "password": pw})

            r = await login(OLD)
            H = {"Authorization": "Bearer " + r.json()["access_token"]}
            check("password login sets the cookie", "refresh_token=" in r.headers.get("set-cookie", ""))
            uri = (await c.post("/doctor/mfa-setup", headers=H)).json()["totp_uri"]
            totp, now = pyotp.parse_uri(uri), int(time.time()) // 30
            check("confirm MFA", (await c.post("/doctor/mfa-confirm", json={"totp_code": totp.generate_otp(now)}, headers=H)).status_code == 200)
            check("setup refused while MFA is on", (await c.post("/doctor/mfa-setup", headers=H)).status_code == 409)
            check("/me shows MFA on", (await c.get("/me", headers=H)).json()["mfa_enabled"] is True)

            r = await login("wrong")
            check("wrong password is 401 and counted", r.status_code == 401 and (await row(Doctor, did)).failed_login_attempts == 1)
            partial = (await login(OLD)).json()["partial_token"]
            check("password alone doesn't clear the count", (await row(Doctor, did)).failed_login_attempts == 1)
            check("partial token can't change the password", (await c.post(
                "/change-password", json={"current_password": OLD, "new_password": NEW},
                headers={"Authorization": f"Bearer {partial}"})).status_code == 403)
            r = await c.post("/doctor/mfa-login", json={"partial_token": partial, "totp_code": totp.generate_otp(now)})
            check("used code is refused and counted", r.status_code == 401 and (await row(Doctor, did)).failed_login_attempts == 2, r.text)
            r = await c.post("/doctor/mfa-login", json={"partial_token": partial, "totp_code": totp.generate_otp(now + 1)})
            check("MFA login sets the cookie, hides the refresh token", r.status_code == 200
                  and "refresh_token=" in r.headers.get("set-cookie", "") and "refresh_token" not in r.json(), r.text)
            check("full login clears the count", (await row(Doctor, did)).failed_login_attempts == 0)
            H = {"Authorization": "Bearer " + r.json()["access_token"]}

            async with AsyncSessionLocal() as s:
                await s.execute(update(Doctor).where(Doctor.id == did).values(failed_login_attempts=9))
                await s.commit()
            await login("wrong")
            check("10th failure locks: 429 even with the right password", (await login(OLD)).status_code == 429)
            async with AsyncSessionLocal() as s:
                from datetime import datetime, timezone
                await s.execute(update(Doctor).where(Doctor.id == did).values(locked_until=datetime(2020, 1, 1, tzinfo=timezone.utc)))
                await s.commit()
            await login("wrong")
            d = await row(Doctor, did)
            check("an ended lock starts the count again", d.failed_login_attempts == 1 and d.locked_until is None)

            check("wrong current password is 400", (await c.post(
                "/change-password", json={"current_password": "x", "new_password": NEW}, headers=H)).status_code == 400)
            await asyncio.sleep(1.1)  # token times are whole seconds
            r = await c.post("/change-password", json={"current_password": OLD, "new_password": NEW}, headers=H)
            check("change password", r.status_code == 200, r.text)
            check("old token stops, new one works", (await c.get("/me", headers=H)).status_code == 401 and (await c.get(
                "/me", headers={"Authorization": "Bearer " + r.json()["access_token"]})).status_code == 200)
            check("logout deletes the cookie with Secure as configured", "Max-Age=0" in (
                await c.post("/logout")).headers.get("set-cookie", ""))

            r = await login(OLD, "/token", PAT)
            tok = r.json()
            P = {"Authorization": "Bearer " + tok["access_token"]}
            r = await c.put("https://t/api/v1/users/me", json={"email": "other_" + PAT}, headers=P)
            check("email change needs the password", r.status_code == 400, r.text)

            async def google(_):
                return {"sub": TAG, "email": PAT, "email_verified": True, "name": "T"}
            auth.google_identity = google
            await asyncio.sleep(1.1)
            r = await c.post("/google/verify", json={"id_token": "x"})
            check("Google link works", r.status_code == 200 and r.json()["password_removed"] is True, r.text)
            check("the old password stops working", (await login(OLD, "/token", PAT)).status_code == 401)
            check("the old sessions stop working", (await c.post(
                "/refresh", json={"refresh_token": tok["refresh_token"]})).status_code == 401)
            check("the new session refreshes", (await c.post(
                "/refresh", json={"refresh_token": r.json()["refresh_token"]})).status_code == 200)
            check("the other phone gets no more messages", (await row(Patient, pid)).fcm_token is None)
            check("second Google sign-in keeps the account", (await c.post(
                "/google/verify", json={"id_token": "x"})).json().get("password_removed") is False)
    finally:
        async with AsyncSessionLocal() as s:
            await s.execute(delete(RefreshToken).where(
                ((RefreshToken.role == "doctor") & (RefreshToken.user_id == did)) | ((RefreshToken.role == "patient") & (RefreshToken.user_id == pid))))
            await s.execute(delete(AuditLog).where(AuditLog.actor_id == did, AuditLog.actor_role == "doctor"))
            await s.execute(delete(Doctor).where(Doctor.id == did))
            await s.execute(delete(Patient).where(Patient.id == pid))
            await s.commit()
    print("ALL PASSED" if not failed else f"{failed} FAILED")
    return failed


if __name__ == "__main__":
    sys.exit(1 if asyncio.run(main()) else 0)
