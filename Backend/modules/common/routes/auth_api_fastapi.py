# Backend/modules/common/routes/auth_api_fastapi.py

from __future__ import annotations

import re
import json
import datetime as dt
import logging
from typing import Union, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field, field_validator

from Backend.modules.common.config import (
    COOKIE_SECURE, COOKIE_SAMESITE, COOKIE_DOMAIN, FRONTEND_URL, JWT_EXPIRY_HOURS,
    EMAIL_MAX_LENGTH, EMAIL_LOCAL_MAX_LENGTH,
    PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH,
    CLIENT_ID_MIN_LENGTH, CLIENT_ID_MAX_LENGTH,
    CLIENT_NAME_MIN_LENGTH, CLIENT_NAME_MAX_LENGTH,
    SECRET_KEY,
    PASSWORD_CHANGE_TOKEN_TTL_MIN,
)
from Backend.services.password_service import (
    check_password_expiration,
    check_password_history,
    save_password_to_history,
)
from Backend.services.lockout_service import (
    check_account_locked,
    record_failed_attempt,
    reset_failed_attempts,
)
from Backend.services.user_service_fastapi import send_email
from Backend.modules.common.auth.deps import get_current_user, get_current_user_optional, get_user_service, get_db

logger = logging.getLogger(__name__)

router = APIRouter()


# -------------------------
# Validation helpers
# -------------------------
def validate_email_length(email: str) -> str:
    """Validate email length constraints (RFC 5321)."""
    if len(email) > EMAIL_MAX_LENGTH:
        raise ValueError(f'Email must be {EMAIL_MAX_LENGTH} characters or less')
    at_index = email.find('@')
    if at_index > EMAIL_LOCAL_MAX_LENGTH:
        raise ValueError(f'Email username (before @) must be {EMAIL_LOCAL_MAX_LENGTH} characters or less')
    return email


def validate_password_length(password: str) -> str:
    """Validate password length constraints."""
    if len(password) < PASSWORD_MIN_LENGTH:
        raise ValueError(f'Password must be at least {PASSWORD_MIN_LENGTH} characters')
    if len(password) > PASSWORD_MAX_LENGTH:
        raise ValueError(f'Password must be {PASSWORD_MAX_LENGTH} characters or less')
    return password


def validate_client_id_format(client_id: str) -> str:
    """Validate client ID format and length."""
    if len(client_id) < CLIENT_ID_MIN_LENGTH:
        raise ValueError(f'Client ID must be at least {CLIENT_ID_MIN_LENGTH} characters')
    if len(client_id) > CLIENT_ID_MAX_LENGTH:
        raise ValueError(f'Client ID must be {CLIENT_ID_MAX_LENGTH} characters or less')
    if not re.match(r'^[a-zA-Z0-9_-]+$', client_id):
        raise ValueError('Client ID can only contain letters, numbers, hyphens, and underscores')
    return client_id


def validate_client_name_length(client_name: str) -> str:
    """Validate client name length."""
    if len(client_name) < CLIENT_NAME_MIN_LENGTH:
        raise ValueError(f'Client name must be at least {CLIENT_NAME_MIN_LENGTH} characters')
    if len(client_name) > CLIENT_NAME_MAX_LENGTH:
        raise ValueError(f'Client name must be {CLIENT_NAME_MAX_LENGTH} characters or less')
    return client_name


# -------------------------
# Pydantic models
# -------------------------
class RegisterIn(BaseModel):
    email: EmailStr
    client_id: Union[int, str]  # Accepts client_id (int) or client_code (string)
    password: str = Field(..., min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)

    @field_validator('email')
    @classmethod
    def check_email_length(cls, v: str) -> str:
        return validate_email_length(v)

    @field_validator('client_id')
    @classmethod
    def check_client_id(cls, v: Union[int, str]) -> Union[int, str]:
        # If it's a string (client_code), validate format
        if isinstance(v, str):
            return validate_client_id_format(v.strip())
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=PASSWORD_MAX_LENGTH)

    @field_validator('email')
    @classmethod
    def check_email_length(cls, v: str) -> str:
        return validate_email_length(v)


class CompleteSetupIn(BaseModel):
    token: str
    password: str = Field(..., min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)


class ForgotPasswordIn(BaseModel):
    email: EmailStr

    @field_validator('email')
    @classmethod
    def check_email_length(cls, v: str) -> str:
        return validate_email_length(v)


class ResetPasswordIn(BaseModel):
    token: str
    password: str = Field(..., min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)


class ChangePasswordIn(BaseModel):
    """
    Input for changing password.

    Two modes:
    1. Normal change: current_password + new_password (logged-in user)
    2. Expired password: reset_token + new_password (password expired)
    """
    current_password: Optional[str] = Field(None, max_length=PASSWORD_MAX_LENGTH)
    new_password: str = Field(..., min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH)
    reset_token: Optional[str] = Field(None, max_length=100)


class CreateClientInviteIn(BaseModel):
    client_id: str
    client_name: str
    email: EmailStr

    @field_validator('email')
    @classmethod
    def check_email_length(cls, v: str) -> str:
        return validate_email_length(v)

    @field_validator('client_id')
    @classmethod
    def check_client_id(cls, v: str) -> str:
        return validate_client_id_format(v.strip())

    @field_validator('client_name')
    @classmethod
    def check_client_name(cls, v: str) -> str:
        return validate_client_name_length(v.strip())


# -------------------------
# Routes (match Tornado behavior)
# -------------------------

@router.post("/register", summary="Register User")
async def register(payload: RegisterIn, request: Request):
    user_service = get_user_service(request)

    email = payload.email.strip().lower()
    client_id = payload.client_id  # Pass as-is; service handles int or string (client_code)
    password = payload.password

    if not all([email, client_id, password]):
        raise HTTPException(status_code=400, detail="Missing required fields")

    result = await user_service.register_user(email, client_id, password)
    if result.get("success"):
        return {"success": True, "message": "User registered successfully", "data": {}}

    raise HTTPException(status_code=400, detail={"success": False, "error": result.get("error", "Registration failed")})



@router.post("/login", summary="Login")
async def login(payload: LoginIn, request: Request, response: Response):
    """
    Login endpoint for local authentication.

    Flow:
    1. Check if user exists
    2. Check account lockout status
    3. Authenticate via password hash
    4. Check password expiration
    5. Continue to MFA if required
    6. Issue session token
    """
    user_service = get_user_service(request)
    db = get_db(request)

    email = payload.email.strip().lower()
    password = payload.password or ""

    # 1) Check if user exists
    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT user_id, client_id, mfa_enabled
                FROM common.users
                WHERE lower(email) = %s AND is_active = TRUE
                LIMIT 1
            """, (email,))
            user_row = cur.fetchone()
    finally:
        db.put_connection(conn)

    client_id = None
    user_has_mfa = False
    user_id = None

    if user_row:
        user_id, client_id, user_has_mfa = user_row

        # 2) Check if account is locked (progressive lockout after failed attempts)
        conn = db.get_connection()
        try:
            with conn.cursor() as cur:
                is_locked, minutes_remaining = check_account_locked(user_id, cur)
                if is_locked:
                    raise HTTPException(
                        status_code=403,
                        detail={
                            "success": False,
                            "error": f"Account locked. Try again in {minutes_remaining} minutes.",
                            "locked": True,
                            "minutes_remaining": minutes_remaining
                        }
                    )
        finally:
            db.put_connection(conn)

    # 3) Local authentication
    result = await user_service.login_user(email, password)
    if not result.get("success"):
        # SSO-only users cannot login with password
        if result.get("error") == "sso_only":
            raise HTTPException(
                status_code=401,
                detail={
                    "success": False,
                    "error": "sso_only",
                    "message": result.get("message", "This account uses SSO."),
                },
            )
        # Inactive account
        if result.get("error") == "account_inactive":
            raise HTTPException(
                status_code=403,
                detail={
                    "success": False,
                    "error": "account_inactive",
                    "message": result.get("message", "Your account is inactive. Contact your administrator."),
                },
            )
        # Record failed login attempt (for lockout)
        if user_id:
            conn = db.get_connection()
            try:
                with conn.cursor() as cur:
                    failed_count, lock_minutes = record_failed_attempt(user_id, cur)
                    conn.commit()

                    if lock_minutes:
                        raise HTTPException(
                            status_code=403,
                            detail={
                                "success": False,
                                "error": f"Account locked. Try again in {lock_minutes} minutes.",
                                "locked": True,
                                "minutes_remaining": lock_minutes
                            }
                        )
            finally:
                db.put_connection(conn)

        raise HTTPException(
            status_code=401,
            detail={"success": False, "error": "Invalid credentials"},
        )

    # Get user info (including password_changed_at for expiration check)
    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT user_id, client_id, mfa_enabled, password_changed_at
                FROM common.users
                WHERE lower(email) = %s
                LIMIT 1
            """, (email,))
            row = cur.fetchone()
            local_user_id = row[0] if row else None
            client_id = row[1] if row else None
            user_has_mfa = bool(row and row[2])
            password_changed_at = row[3] if row else None

            # Reset failed attempts on successful login
            if local_user_id:
                reset_failed_attempts(local_user_id, cur)
                conn.commit()
    finally:
        db.put_connection(conn)

    # 4) Check password expiration
    is_expired, days_left, password_warning = check_password_expiration(
        password_changed_at=password_changed_at,
        auth_method='local'
    )

    if is_expired:
        # Generate password change token
        import secrets
        import hashlib
        change_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(change_token.encode()).hexdigest()

        # Store token hash in password_reset table (same table as forgot-password)
        conn = db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute("""
                    INSERT INTO common.password_reset
                    (user_id, token_hash, expires_dt, token_type)
                    VALUES (%s, %s, NOW() + INTERVAL '%s minutes', 'expired')
                """, (local_user_id, token_hash, PASSWORD_CHANGE_TOKEN_TTL_MIN))
                conn.commit()
        finally:
            db.put_connection(conn)

        response.headers["Cache-Control"] = "no-store"
        return {
            "success": False,
            "data": {
                "password_expired": True,
                "reset_token": change_token,
                "message": "Your password has expired. Please set a new password."
            }
        }

    # 5) Handle MFA (all users require MFA)
    response.set_cookie(
        key="pending_user_email",
        value=email,
        httponly=True,
        samesite=COOKIE_SAMESITE,
        secure=COOKIE_SECURE,
        domain=COOKIE_DOMAIN,
        max_age=300,  # 5 min
        path="/",
    )

    next_url = "/mfa" if user_has_mfa else "/mfa/enroll"
    response.headers["Cache-Control"] = "no-store"
    return {
        "success": True,
        "data": {
            "mfa_required": True,
            "next": next_url,
        }
    }


@router.post("/logout", summary="Logout")
async def logout(request: Request, response: Response):
    """
    Clear authentication cookie and end session.

    This endpoint:
    - Deletes the session from database (enables session revocation)
    - Clears the HttpOnly auth token cookie
    - Clears the pending_user_email cookie (if exists)
    - Always returns success (even if not authenticated)
    """
    # Get token from cookie before deleting
    token = request.cookies.get("token")

    if token:
        # Delete session from database (revoke the session)
        db = get_db(request)
        conn = db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM common.sessions WHERE session_token = %s",
                    (token,)
                )
            conn.commit()
            logger.info("Session deleted from database on logout")
        except Exception as e:
            logger.warning(f"Failed to delete session from database: {e}")
            # Continue with logout even if DB delete fails
        finally:
            db.put_connection(conn)

    response.delete_cookie("token", path="/", domain=COOKIE_DOMAIN)
    response.delete_cookie("pending_user_email", path="/", domain=COOKIE_DOMAIN)
    response.headers["Cache-Control"] = "no-store"
    return {"success": True, "message": "Logged out successfully", "data": {}}


@router.get("/me", summary="Me")
async def me(request: Request, user: dict = Depends(get_current_user)):
    """
    Mirrors Tornado CurrentUserHandler:
    - uses JWT
    - calls get_user_context(email)
    - returns email/client_id/role/expires_at

    Note: expires_at is returned so frontend can restore session expiry warning
    after page refresh (since HttpOnly cookie can't be read by JavaScript).
    """
    user_service = get_user_service(request)

    if not user or not user.get("email"):
        raise HTTPException(status_code=401, detail={"success": False, "error": "Unauthorized"})

    context = user_service.get_user_context(user["email"])
    if not context:
        raise HTTPException(status_code=403, detail={"success": False, "error": "User context not found"})

    # Calculate expires_at from JWT exp claim (convert seconds to milliseconds)
    expires_at = None
    if user.get("exp"):
        expires_at = int(user["exp"]) * 1000

    return {
        "success": True,
        "data": {
            "email": user["email"],
            "client_id": context.get("client_id"),
            "role": context.get("role"),
            "auth_method": user.get("auth_method", "local"),
            "expires_at": expires_at,
        }
    }


@router.post("/create_client_invite", summary="Create Client and Send Invite (admin only)")
async def create_client_invite(payload: CreateClientInviteIn, request: Request, user: dict = Depends(get_current_user)):
    """
    Create a new client and send an invite email to set up the admin account.
    Only accessible by users with 'admin' role.
    """
    user_service = get_user_service(request)

    if not user or not user.get("email"):
        raise HTTPException(status_code=401, detail={"success": False, "error": "Unauthorized"})

    context = user_service.get_user_context(user["email"])
    if (context.get("role") or "").lower() != "admin":
        raise HTTPException(status_code=403, detail={"success": False, "error": "Forbidden – Only admins can create client invites"})

    result = await user_service.create_client_and_invite(
        client_id=payload.client_id,
        client_name=payload.client_name,
        email=payload.email,
        base_url=FRONTEND_URL
    )

    if not result.get("success"):
        raise HTTPException(status_code=400, detail={"success": False, "error": result.get("error", "Failed to create client invite")})

    # Ensure response has success field
    return {"success": True, "message": result.get("message", "Client invite created successfully")}

# Note: assign_facility and remove_facility moved to Backend/modules/asset/routes/facility_api_fastapi.py


@router.post("/complete_setup", summary="Complete Setup")
async def complete_setup(payload: CompleteSetupIn, request: Request):
    user_service = get_user_service(request)

    token = (payload.token or "").strip()
    new_password = (payload.password or "").strip()

    if not token or not new_password:
        raise HTTPException(status_code=400, detail={"success": False, "error": "Missing token/password"})

    result = await user_service.complete_setup(token, new_password)
    if not result.get("success"):
        raise HTTPException(status_code=400, detail={"success": False, "error": result.get("error", "Setup failed")})

    return {"success": True, "message": result.get("message", "Setup completed successfully")}


@router.post("/auth/forgot-password", summary="Forgot Password")
async def forgot_password(payload: ForgotPasswordIn, request: Request):
    user_service = get_user_service(request)

    email = payload.email.strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail={"success": False, "error": "Email is required."})

    # Use FRONTEND_URL for reset links (not backend request.base_url)
    base_url = FRONTEND_URL.rstrip("/")

    try:
        res = user_service.request_password_reset(email=email, base_url=base_url)
    except Exception:
        raise HTTPException(status_code=500, detail={"success": False, "error": "Server error."})

    # Convert ok/found to success format
    if res.get("found") is False:
        raise HTTPException(status_code=404, detail={"success": False, "error": "Email not found", "emailFound": False})
    if res.get("ok") is False:
        raise HTTPException(status_code=429, detail={
            "success": False,
            "error": res.get("message", "Too many requests"),
            "retry_after_seconds": res.get("retry_after_seconds")
        })

    return {"success": True, "message": res.get("message", "Reset link sent"), "data": {"emailFound": True}}


@router.post("/auth/reset-password", summary="Reset Password")
async def reset_password(payload: ResetPasswordIn, request: Request):
    user_service = get_user_service(request)

    token = (payload.token or "").strip()
    password = (payload.password or "").strip()

    res = user_service.reset_password(token, password)
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail={"success": False, "error": res.get("message", "Reset failed")})

    return {"success": True, "message": res.get("message", "Password updated successfully"), "data": {}}


@router.post("/auth/change-password", summary="Change Password")
async def change_password(payload: ChangePasswordIn, request: Request):
    """
    Change password for authenticated user or user with expired password.

    Two modes:
    1. Normal change: User is logged in and provides current_password + new_password
    2. Expired password: User provides reset_token + new_password (from password_expired response)

    The reset_token mode allows users with expired passwords to set a new password
    without logging in first.
    """
    db = request.app.state.db

    new_password = (payload.new_password or "").strip()
    if not new_password:
        raise HTTPException(status_code=400, detail={"success": False, "error": "New password is required"})

    if payload.reset_token:
        # Expired password flow - verify reset token (uses same table as forgot-password)
        import hashlib
        token_hash = hashlib.sha256(payload.reset_token.encode()).hexdigest()

        conn = db.get_connection()
        try:
            with conn.cursor() as cur:
                # Get user_id from valid (non-expired, non-used) token
                cur.execute("""
                    SELECT pr.reset_id, pr.user_id, u.email
                    FROM common.password_reset pr
                    JOIN common.users u ON pr.user_id = u.user_id
                    WHERE pr.token_hash = %s
                      AND pr.expires_dt > NOW()
                      AND pr.used_dt IS NULL
                """, (token_hash,))
                row = cur.fetchone()

                if not row:
                    raise HTTPException(status_code=400, detail={
                        "success": False,
                        "error": "Invalid or expired reset token. Please login again."
                    })

                reset_id, user_id, email = row

                # Check if new password was used recently
                if check_password_history(user_id, new_password, cur):
                    raise HTTPException(status_code=400, detail={
                        "success": False,
                        "error": "Cannot reuse a recent password. Please choose a different password."
                    })

                # Get current password hash to save to history
                cur.execute("""
                    SELECT password_hash FROM common.users WHERE user_id = %s
                """, (user_id,))
                hash_row = cur.fetchone()
                if hash_row and hash_row[0]:
                    save_password_to_history(user_id, hash_row[0], email, cur)

                # Update password and clear any lockout (user proved identity via token)
                from services.user_service_fastapi import hash_password, send_email
                password_hash = hash_password(new_password)

                cur.execute("""
                    UPDATE common.users
                    SET password_hash = %s,
                        password_changed_at = NOW(),
                        updated_dt = NOW(),
                        failed_attempts = 0,
                        locked_until = NULL
                    WHERE user_id = %s
                """, (password_hash, user_id))

                # Mark token as used (and any other tokens for this user)
                cur.execute("""
                    UPDATE common.password_reset
                    SET used_dt = NOW()
                    WHERE user_id = %s AND used_dt IS NULL
                """, (user_id,))

                conn.commit()
        finally:
            db.put_connection(conn)

        # Send notification email about password change
        try:
            subject = "Your password has been changed"
            body = f"""Hello,

Your password for your account ({email}) has been successfully changed.

If you did not make this change, please contact support immediately.

This is an automated security notification.
"""
            send_email(subject, body, to_email=email)
            logger.info(f"Password change notification sent to {email}")
        except Exception as email_err:
            logger.warning(f"Failed to send password change notification: {email_err}")
            # Don't fail the change if notification fails

        return {
            "success": True,
            "message": "Password changed successfully. Please login with your new password.",
            "data": {}
        }

    else:
        # Normal change flow - requires authentication and current password
        user = await get_current_user_optional(request)
        if not user or not user.get("email"):
            raise HTTPException(status_code=401, detail={"success": False, "error": "Unauthorized"})

        current_password = (payload.current_password or "").strip()
        if not current_password:
            raise HTTPException(status_code=400, detail={
                "success": False,
                "error": "Current password is required"
            })

        email = user["email"]

        conn = db.get_connection()
        try:
            with conn.cursor() as cur:
                # Get user_id and current password hash
                cur.execute("""
                    SELECT user_id, password_hash FROM common.users WHERE email = %s
                """, (email,))
                row = cur.fetchone()

                if not row or not row[1]:
                    raise HTTPException(status_code=400, detail={
                        "success": False,
                        "error": "Cannot change password for this account"
                    })

                user_id = row[0]
                current_hash = row[1]

                # Verify current password
                from services.user_service_fastapi import verify_password
                if not verify_password(current_password, current_hash):
                    raise HTTPException(status_code=400, detail={
                        "success": False,
                        "error": "Current password is incorrect"
                    })

                # Check if new password was used recently
                if check_password_history(user_id, new_password, cur):
                    raise HTTPException(status_code=400, detail={
                        "success": False,
                        "error": "Cannot reuse a recent password. Please choose a different password."
                    })

                # Save current password to history before changing
                save_password_to_history(user_id, current_hash, email, cur)

                # Update password and clear any lockout
                from services.user_service_fastapi import hash_password, send_email
                password_hash = hash_password(new_password)

                cur.execute("""
                    UPDATE common.users
                    SET password_hash = %s,
                        password_changed_at = NOW(),
                        updated_dt = NOW(),
                        failed_attempts = 0,
                        locked_until = NULL
                    WHERE email = %s
                """, (password_hash, email))

                conn.commit()
        finally:
            db.put_connection(conn)

        # Send notification email about password change
        try:
            subject = "Your password has been changed"
            body = f"""Hello,

Your password for your account ({email}) has been successfully changed.

If you did not make this change, please contact support immediately.

This is an automated security notification.
"""
            send_email(subject, body, to_email=email)
            logger.info(f"Password change notification sent to {email}")
        except Exception as email_err:
            logger.warning(f"Failed to send password change notification: {email_err}")
            # Don't fail the change if notification fails

        return {
            "success": True,
            "message": "Password changed successfully",
            "data": {}
        }


@router.post("/auth/refresh", summary="Refresh Token")
async def refresh_token(request: Request, response: Response, user: dict = Depends(get_current_user)):
    """
    Refresh the JWT token before it expires.

    - Requires valid (non-expired) JWT token
    - Checks if session still exists in database (not revoked by logout)
    - Issues a new token with fresh expiry
    - Deletes old session and creates new one
    """
    user_service = get_user_service(request)
    db = get_db(request)

    if not user or not user.get("email"):
        raise HTTPException(status_code=401, detail={"success": False, "error": "Unauthorized"})

    email = user["email"]
    client_id = user.get("client_id")

    if not client_id:
        raise HTTPException(status_code=400, detail={"success": False, "error": "Invalid token - missing client_id"})

    # Get current token from cookie
    current_token = request.cookies.get("token")

    # Check if session still exists in database (not revoked by logout)
    if current_token:
        conn = db.get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT 1 FROM common.sessions WHERE session_token = %s",
                    (current_token,)
                )
                session_exists = cur.fetchone()

                if not session_exists:
                    logger.warning(f"Session refresh rejected - session not found (revoked) for {email}")
                    raise HTTPException(
                        status_code=401,
                        detail={"success": False, "error": "Session expired or revoked. Please login again."}
                    )

                # Delete old session (new one will be created by issue_internal_session)
                cur.execute(
                    "DELETE FROM common.sessions WHERE session_token = %s",
                    (current_token,)
                )
            conn.commit()
        finally:
            db.put_connection(conn)

    # Issue a new session token (this creates new session in DB)
    result = await user_service.issue_internal_session(email, client_id)
    if not result.get("success"):
        raise HTTPException(status_code=500, detail={"success": False, "error": result.get("error", "Failed to refresh session")})

    token = result["token"]

    # Calculate session expiry for frontend tracking
    expires_at = int((dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=JWT_EXPIRY_HOURS)).timestamp() * 1000)

    # Update the cookie with new token
    response.set_cookie(
        key="token",
        value=token,
        httponly=True,
        samesite=COOKIE_SAMESITE,
        secure=COOKIE_SECURE,
        domain=COOKIE_DOMAIN,
        path="/",
    )
    response.headers["Cache-Control"] = "no-store"

    return {
        "success": True,
        "message": "Session refreshed",
        "data": {
            "token": token,
            "expires_at": expires_at
        }
    }
