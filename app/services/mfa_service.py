"""
MFA (TOTP) service — pyotp-backed Google Authenticator support.

Usage pattern:
  1. setup:   secret = generate_mfa_secret()
              uri    = get_totp_uri(secret, user_email)
              → store secret on user row (not yet enabled)
              → return uri to client (client renders QR code)

  2. confirm: auth_service.use_totp(role, user, code)  →  True  →  set mfa_enabled=True

  3. login:   if mfa_enabled → issue partial token (role=mfa_pending_*)
              client POSTs partial_token + totp_code to /mfa-login
              use_totp → True → issue real JWT
"""

import hmac
import time

import pyotp


def generate_mfa_secret() -> str:
    """Generate a cryptographically-random base32 TOTP secret."""
    return pyotp.random_base32()


def get_totp_uri(secret: str, email: str, issuer: str = "Mitihar") -> str:
    """
    Return an otpauth:// URI for QR-code generation.
    The client (web/mobile) renders this as a QR code — the backend never
    generates an image, keeping the dependency surface minimal.
    """
    return pyotp.TOTP(secret).provisioning_uri(
        name=email,
        issuer_name=issuer,
    )


def matching_step(secret: str | None, code: str) -> int | None:
    """
    The 30-second time step this 6-digit code belongs to, or None if it is wrong.
    Allows one step of clock drift either side. The caller stores the step so a code works only once.
    """
    if not secret or not code:
        return None
    totp, now = pyotp.TOTP(secret), int(time.time()) // 30
    return next((s for s in (now, now - 1, now + 1) if hmac.compare_digest(totp.generate_otp(s), code.strip())), None)
