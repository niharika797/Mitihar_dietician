"""
Core security module — JWT creation + three role-based FastAPI dependencies.

Exports:
    create_access_token, verify_password, get_password_hash,
    get_current_patient, get_current_doctor, get_current_admin, get_current_account
"""

from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
import jwt
from sqlalchemy.ext.asyncio import AsyncSession
import bcrypt

from .config import settings
from .database import get_db

oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{settings.API_V1_STR}/auth/token")


# ---------------------------------------------------------------------------
# Password helpers — bypass passlib; use bcrypt directly.
# passlib's detect_wrap_bug fires a >72-byte internal test that crashes
# on bcrypt 4.x, breaking backend initialisation before any user code runs.
# ---------------------------------------------------------------------------

def _to_bytes(password: str) -> bytes:
    """Encode to UTF-8 and hard-clamp to 72 bytes (bcrypt's own limit).

    This is a raw byte slice, not a character-boundary-aware truncation --
    it can split a multi-byte UTF-8 character in two. Not a correctness bug
    (hashing and verification both truncate the same way), just worth knowing
    if this is ever reused somewhere truncation must preserve valid UTF-8.
    """
    encoded = password.encode("utf-8")
    return encoded[:72] if len(encoded) > 72 else encoded


def verify_password(plain_password: str, hashed_password: str) -> bool:
    stored = hashed_password.encode("utf-8") if isinstance(hashed_password, str) else hashed_password
    return bcrypt.checkpw(_to_bytes(plain_password), stored)


def get_password_hash(password: str) -> str:
    return bcrypt.hashpw(_to_bytes(password), bcrypt.gensalt()).decode("utf-8")


# ---------------------------------------------------------------------------
# JWT creation
# ---------------------------------------------------------------------------

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """
    Create a short-lived access JWT (token_type='access').
    Always embeds: sub, role, user_type, token_type, exp, iat, nbf.
    """
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))

    to_encode.setdefault("role", "patient")
    to_encode.setdefault("user_type", "standalone")
    to_encode.setdefault("token_type", "access")  # distinguishes from refresh tokens

    to_encode.update({"exp": expire, "iat": now, "nbf": now})
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm="HS256")


def create_refresh_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """
    Create a long-lived refresh JWT (token_type='refresh').
    Structurally separate from access tokens — cannot be used as an access token.
    Carries minimal claims: only sub, role, and identifiers needed for re-issuance.
    """
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.REFRESH_TOKEN_EXPIRE_MINUTES))

    to_encode.setdefault("role", "patient")
    to_encode["token_type"] = "refresh"  # always override — never allow access payload as refresh

    to_encode.update({"exp": expire, "iat": now, "nbf": now})
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm="HS256")


# ---------------------------------------------------------------------------
# Internal JWT decoder (shared by all role deps)
# ---------------------------------------------------------------------------

def _decode_jwt(token: str) -> dict:
    """
    Decode a JWT and return its payload. Raises HTTPException on failure.
    Explicitly rejects refresh tokens — they must never be used as access tokens.
    """
    try:
        payload = jwt.decode(
            token,
            settings.SECRET_KEY,
            algorithms=["HS256"],
            options={"verify_iat": True, "verify_nbf": True},
        )
        if payload.get("sub") is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token missing 'sub' claim",
            )
        # Prevent refresh tokens from being used as access tokens
        if payload.get("token_type") == "refresh":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Refresh token cannot be used for API access",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return payload
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None


# ---------------------------------------------------------------------------
# Role-based dependencies
# ---------------------------------------------------------------------------

async def _load_account(role: str, payload: dict, session: AsyncSession):
    """
    The account behind a decoded access token: found by id, so an email change or a re-used
    address can't hand a token to someone else. Rejects deactivated accounts and tokens issued
    before the last password change.
    """
    from ..models.db_models import Admin, Doctor, Patient  # avoid circular import

    label = role.capitalize()
    if payload.get("role") != role:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"{label} role required")

    user_id = payload.get(f"{role}_id")
    models: dict[str, Any] = {"patient": Patient, "doctor": Doctor, "admin": Admin}
    user = await session.get(models[role], user_id) if user_id else None
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{label} not found")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account deactivated")
    if issued_before_password_change(payload, user):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token invalidated by password change. Please log in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def issued_before_password_change(payload: dict, user) -> bool:
    # Token times are whole seconds; a token issued right after the change must still count as new.
    return user.password_changed_at is not None and payload.get("iat", 0) < int(user.password_changed_at.timestamp())


async def get_current_patient(
    token: str = Depends(oauth2_scheme),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """Subscription enforcement is handled by SubscriptionCheckMiddleware, not here."""
    patient = await _load_account("patient", _decode_jwt(token), session)
    # T1-5: Email verification gate (only enforced when flag is True)
    if settings.REQUIRE_EMAIL_VERIFICATION and not patient.is_email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Email not verified. Check your inbox or request a new verification link.",
        )
    return patient


async def get_current_doctor(
    token: str = Depends(oauth2_scheme),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    return await _load_account("doctor", _decode_jwt(token), session)


async def get_current_admin(
    token: str = Depends(oauth2_scheme),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    return await _load_account("admin", _decode_jwt(token), session)


async def get_current_account(
    token: str = Depends(oauth2_scheme),
    session: AsyncSession = Depends(get_db, scope="function"),
):
    """(role, account) for routes that every role uses."""
    payload = _decode_jwt(token)
    role = payload.get("role")
    if role not in ("patient", "doctor", "admin"):  # e.g. the partial token between password and MFA code
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed")
    return role, await _load_account(role, payload, session)
