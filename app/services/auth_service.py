"""Password, MFA and Google checks shared by patient, doctor and admin sign-in."""
import asyncio
import logging
import math
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import HTTPException
from sqlalchemy import case, or_, select, update

from ..core.config import settings
from ..core.database import AsyncSessionLocal
from ..core.limiter import RateLimitedError, hit_key_limit
from ..core.security import get_password_hash, verify_password
from ..models.db_models import Admin, Doctor, Patient
from .mfa_service import matching_step

logger = logging.getLogger(__name__)

ACCOUNT_MODELS: dict[str, Any] = {"patient": Patient, "doctor": Doctor, "admin": Admin}
MAX_FAILURES = 10
LOCK_TIME = timedelta(minutes=15)
# Checked when the email is unknown, so the answer takes as long as for a real account.
_NO_ACCOUNT_HASH = get_password_hash("no such account")


def _stop_if_locked(user) -> None:
    """Same 429 as the per-email limit, so a locked account doesn't show that the email is registered."""
    if user.locked_until and (left := (user.locked_until - datetime.now(timezone.utc)).total_seconds()) > 0:
        raise RateLimitedError(math.ceil(left))


async def _count_failure(role: str, user_id: int) -> None:
    """Count a wrong password or code. In its own session: the error that follows rolls back the request's."""
    model, now = ACCOUNT_MODELS[role], datetime.now(timezone.utc)
    attempts = case((model.locked_until <= now, 1), else_=model.failed_login_attempts + 1)  # an ended lock starts over
    async with AsyncSessionLocal() as s:
        await s.execute(update(model).where(model.id == user_id).values(
            failed_login_attempts=attempts,
            locked_until=case((attempts >= MAX_FAILURES, now + LOCK_TIME), else_=None),
        ).execution_options(synchronize_session=False))
        await s.commit()


async def clear_failures(role: str, user_id: int) -> None:
    """Call only after the whole sign-in succeeded. After the password alone, MFA codes could be guessed forever."""
    model = ACCOUNT_MODELS[role]
    async with AsyncSessionLocal() as s:
        await s.execute(update(model).where(model.id == user_id).values(failed_login_attempts=0, locked_until=None))
        await s.commit()


async def check_password_login(role: str, email: str, password: str):
    """The account, or 401 / 403 / 429. No database connection is held while bcrypt runs in a thread."""
    hit_key_limit(f"{role}-login", email, "10/15 minutes")
    model = ACCOUNT_MODELS[role]
    async with AsyncSessionLocal() as s:
        user = await s.scalar(select(model).where(model.email == email))
    if user is not None:
        _stop_if_locked(user)
    valid = await asyncio.to_thread(verify_password, password, user.hashed_password if user else _NO_ACCOUNT_HASH)
    if user is None or not valid:
        if user is not None:
            await _count_failure(role, user.id)
        logger.warning("login_failed role=%s user_id=%s", role, user.id if user else None)
        raise HTTPException(status_code=401, detail="Incorrect email or password", headers={"WWW-Authenticate": "Bearer"})
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account deactivated")
    return user


async def use_totp(role: str, user, code: str) -> bool:
    """True once per code. Wrong and already used codes count toward the account lock."""
    hit_key_limit("mfa", f"{role}:{user.id}", "10/15 minutes")
    _stop_if_locked(user)
    model, step = ACCOUNT_MODELS[role], matching_step(user.mfa_secret, code)
    if step is not None:
        async with AsyncSessionLocal() as s:
            claimed = await s.execute(
                update(model)
                .where(model.id == user.id, or_(model.mfa_last_step.is_(None), model.mfa_last_step < step))
                .values(mfa_last_step=step).returning(model.id)
            )
            ok = claimed.first() is not None
            await s.commit()
        if ok:
            return True
    await _count_failure(role, user.id)
    logger.warning("mfa_failed role=%s user_id=%s", role, user.id)
    return False


async def google_identity(id_token: str) -> dict | None:
    """The claims of a valid Google ID token for this app, else None."""
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=501, detail="Google Sign-In is not configured on this server")
    from google.auth.exceptions import GoogleAuthError
    from google.auth.transport import requests as google_requests
    from google.oauth2 import id_token as google_id_token

    try:
        # Fetches Google's keys over the network, so not on the event loop.
        return await asyncio.to_thread(
            google_id_token.verify_oauth2_token, id_token, google_requests.Request(),
            audience=settings.GOOGLE_CLIENT_ID, clock_skew_in_seconds=10,
        )
    except (GoogleAuthError, ValueError) as exc:
        logger.warning("google_token_rejected: %s", exc)
        return None
