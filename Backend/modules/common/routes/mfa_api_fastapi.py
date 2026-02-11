# Backend/modules/common/routes/mfa_api_fastapi.py

from __future__ import annotations

import os
import base64
import io
import datetime as dt
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, field_validator

import pyotp
import qrcode

from Backend.modules.common.config import COOKIE_SECURE, COOKIE_SAMESITE, COOKIE_DOMAIN, MFA_ISSUER, OTP_MIN_LENGTH, OTP_MAX_LENGTH, JWT_EXPIRY_HOURS
from Backend.modules.common.auth.deps import get_user_service, get_db

router = APIRouter()


# -------------------------
# Helpers
# -------------------------
def _pending_email(request: Request) -> str:
    # set in /api/login
    email = (request.cookies.get("pending_user_email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail={"success": False, "error": "no_pending_user"})
    return email

def _totp_new_secret() -> str:
    return base64.b32encode(os.urandom(20)).decode("utf-8")

def _totp_uri(secret: str, email: str, issuer: str = None) -> str:
    """Generate TOTP provisioning URI. Uses MFA_ISSUER from config if issuer not provided."""
    return pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name=issuer or MFA_ISSUER)

def _totp_verify(secret: str, code: str) -> bool:
    try:
        return pyotp.TOTP(secret).verify((code or "").strip(), valid_window=1)
    except Exception:
        return False

def _qr_base64_png(data: str) -> str:
    buf = io.BytesIO()
    qrcode.make(data, box_size=6, border=2).save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("utf-8")


# -------------------------
# Pydantic models
# -------------------------
class CodeIn(BaseModel):
    code: str

    @field_validator('code')
    @classmethod
    def validate_otp_code(cls, v: str) -> str:
        """Validate OTP code: 6-8 digits only."""
        cleaned = ''.join(c for c in v if c.isdigit())
        if len(cleaned) < OTP_MIN_LENGTH:
            raise ValueError(f'Code must be at least {OTP_MIN_LENGTH} digits')
        if len(cleaned) > OTP_MAX_LENGTH:
            raise ValueError(f'Code must be {OTP_MAX_LENGTH} digits or less')
        return cleaned  # Return cleaned digits only


# -------------------------
# Routes
# -------------------------

@router.get("/mfa/enroll", summary="Start MFA enrollment (returns secret + QR)")
async def enroll(request: Request):
    """
    Requires cookie pending_user_email.
    - If user already has secret and mfa_enabled=true -> caller can just go to /verify
    - Else generate secret if missing and return QR base64 + otpauth URL
    """
    db = get_db(request)
    email = _pending_email(request)

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT mfa_totp_secret, COALESCE(mfa_enabled,false)
                FROM common.users
                WHERE lower(email)=%s
                LIMIT 1
            """, (email,))
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail={"success": False, "error": "user_not_found"})

            existing_secret, mfa_enabled = row[0], bool(row[1])

            # already enrolled
            if mfa_enabled and existing_secret:
                uri = _totp_uri(existing_secret, email, issuer=MFA_ISSUER)
                return {
                    "success": True,
                    "data": {
                        "already_enrolled": True,
                        "otpauth_url": uri
                    }
                }

            # ensure secret exists
            if not existing_secret:
                secret = _totp_new_secret()
                cur.execute("""
                    UPDATE common.users
                    SET mfa_totp_secret=%s, updated_by=%s
                    WHERE lower(email)=%s
                """, (secret, email, email))
                conn.commit()
            else:
                secret = existing_secret
    finally:
        db.put_connection(conn)

    uri = _totp_uri(secret, email, issuer=MFA_ISSUER)
    b64 = _qr_base64_png(uri)

    return {
        "success": True,
        "data": {
            "already_enrolled": False,
            "secret": secret,          # keep for DEV; remove if you don't want to expose
            "otpauth_url": uri,
            "qr_base64": b64,
        }
    }


@router.post("/mfa/enroll/verify", summary="Verify enrollment code and enable MFA")
async def enroll_verify(payload: CodeIn, request: Request, response: Response):
    """
    Requires cookie pending_user_email.
    - Verify TOTP code against stored secret
    - Set mfa_enabled=true
    - Issue internal session token
    - Set cookie token, clear pending_user_email
    """
    user_service = get_user_service(request)
    db = get_db(request)
    email = _pending_email(request)
    code = (payload.code or "").strip()

    if not code:
        raise HTTPException(status_code=400, detail={"success": False, "error": "missing_code"})

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT client_id, mfa_totp_secret
                FROM common.users
                WHERE lower(email)=%s
                LIMIT 1
            """, (email,))
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail={"success": False, "error": "user_not_found"})
            client_id, secret = row[0], row[1]

            if not secret:
                raise HTTPException(status_code=400, detail={"success": False, "error": "no_secret"})

            if not _totp_verify(secret, code):
                raise HTTPException(status_code=401, detail={"success": False, "error": "bad_code"})

            cur.execute("""
                UPDATE common.users
                SET mfa_enabled=true, updated_by=%s
                WHERE lower(email)=%s
            """, (email, email))
            conn.commit()
    finally:
        db.put_connection(conn)

    session_res = await user_service.issue_internal_session(email, int(client_id))
    if not session_res.get("success"):
        raise HTTPException(status_code=500, detail={"success": False, "error": session_res.get("error", "Failed to create session")})

    token = session_res["token"]

    # Calculate session expiry for frontend tracking
    expires_at = int((dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=JWT_EXPIRY_HOURS)).timestamp() * 1000)

    response.delete_cookie("pending_user_email", path="/", domain=COOKIE_DOMAIN)
    response.set_cookie("token", token, httponly=True, samesite=COOKIE_SAMESITE, secure=COOKIE_SECURE, domain=COOKIE_DOMAIN, path="/")
    response.headers["Cache-Control"] = "no-store"

    return {
        "success": True,
        "data": {
            "redirect": "/modules",
            "token": token,
            "expires_at": expires_at
        }
    }


@router.post("/mfa/send_code", summary="Send Email OTP code")
async def send_code(request: Request):
    """
    Requires cookie pending_user_email.
    Sends 5-min OTP via common.email_otp using user_service.create_email_otp()
    (matches MFA pending session duration)
    """
    user_service = get_user_service(request)
    email = _pending_email(request)

    res = await user_service.create_email_otp(email, ttl_seconds=300)
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res)

    return {"success": True, "message": "A verification code was sent to your email."}


@router.post("/mfa/verify", summary="Verify MFA code (Email OTP OR TOTP) and login")
async def verify(payload: CodeIn, request: Request, response: Response):
    """
    Requires cookie pending_user_email.
    Verify order:
      1) Email OTP
      2) TOTP (if enabled)
    On success -> issue_internal_session(), set token cookie, clear pending cookie
    """
    user_service = get_user_service(request)
    db = get_db(request)
    email = _pending_email(request)
    code = (payload.code or "").strip()

    if not code:
        raise HTTPException(status_code=400, detail={"success": False, "error": "missing_code"})

    verified = False

    # 1) Email OTP
    email_ok = await user_service.verify_email_otp(email, code)
    verified = bool(email_ok.get("success"))

    # 2) TOTP
    if not verified:
        conn = db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    SELECT client_id, COALESCE(mfa_enabled,false), mfa_totp_secret
                    FROM common.users
                    WHERE lower(email)=%s
                    LIMIT 1
                """, (email,))
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=404, detail={"success": False, "error": "user_not_found"})
                client_id, enabled, secret = row[0], bool(row[1]), row[2]

            if enabled and secret:
                verified = bool(pyotp.TOTP(secret).verify(code, valid_window=1))
        finally:
            db.put_connection(conn)

    if not verified:
        raise HTTPException(status_code=401, detail={"success": False, "error": "bad_code"})

    # issue session token
    # fetch client_id (again) safely
    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT client_id
                FROM common.users
                WHERE lower(email)=%s
                LIMIT 1
            """, (email,))
            row = cur.fetchone()
            if not row or row[0] is None:
                raise HTTPException(status_code=400, detail={"success": False, "error": "user_missing_client"})
            client_id = row[0]
    finally:
        db.put_connection(conn)

    session_res = await user_service.issue_internal_session(email, int(client_id))
    if not session_res.get("success"):
        raise HTTPException(status_code=500, detail={"success": False, "error": session_res.get("error", "Failed to create session")})

    token = session_res["token"]

    # Calculate session expiry for frontend tracking
    expires_at = int((dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=JWT_EXPIRY_HOURS)).timestamp() * 1000)

    response.delete_cookie("pending_user_email", path="/", domain=COOKIE_DOMAIN)
    response.set_cookie("token", token, httponly=True, samesite=COOKIE_SAMESITE, secure=COOKIE_SECURE, domain=COOKIE_DOMAIN, path="/")
    response.headers["Cache-Control"] = "no-store"

    return {
        "success": True,
        "data": {
            "redirect": "/modules",
            "token": token,
            "expires_at": expires_at
        }
    }