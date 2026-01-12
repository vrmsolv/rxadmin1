# Backend/modules/common/routes/auth_api_fastapi.py

from __future__ import annotations

from typing import Union

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr

from Backend.modules.common.config import COOKIE_SECURE, FRONTEND_URL
from Backend.modules.common.auth.deps import get_current_user, get_user_service, get_db

router = APIRouter()


# -------------------------
# Pydantic models
# -------------------------
class RegisterIn(BaseModel):
    email: EmailStr
    client_id: Union[int, str]  # Accepts client_id (int) or client_code (string)
    password: str


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class CompleteSetupIn(BaseModel):
    token: str
    password: str


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str
    password: str


class CreateClientInviteIn(BaseModel):
    client_id: str
    client_name: str
    email: EmailStr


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
        return {"success": True, "message": "User registered successfully"}

    raise HTTPException(status_code=400, detail={"success": False, "error": result.get("error", "Registration failed")})



@router.post("/login", summary="Login")
async def login(payload: LoginIn, request: Request, response: Response):
    """
    Mirrors Tornado LoginHandler:
    - login_user(email, password)
    - require_mfa=True
    - query common.users for (client_id, mfa_enabled)
    - if require_mfa: set pending_user_email cookie + return {success, mfa_required, next, token}
    - else: issue_internal_session + set token cookie + return redirect/modules
    """
    user_service = get_user_service(request)
    db = get_db(request)

    email = payload.email.strip().lower()
    password = payload.password or ""

    # 1) Primary auth
    result = await user_service.login_user(email, password)
    if not result.get("success"):
        raise HTTPException(
            status_code=401,
            detail={"success": False, "error": "Invalid credentials"},
        )

    # 2) MFA requirement
    require_mfa = True

    conn = db.get_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT client_id, mfa_enabled
                FROM common.users
                WHERE lower(email)=%s
                LIMIT 1
                """,
                (email,),
            )
            row = cursor.fetchone()
            client_id = row[0] if row else None
            user_has_mfa = bool(row and row[1])
    finally:
        db.put_connection(conn)

    if require_mfa:
        # Tornado uses secure cookie. Here we set HttpOnly cookie.
        # This cookie is only to remember which email is doing MFA.
        response.set_cookie(
            key="pending_user_email",
            value=email,
            httponly=True,
            samesite="lax",
            secure=COOKIE_SECURE,
            max_age=300,    # 5 min
            path="/",
        )

        next_url = "/mfa" if user_has_mfa else "/mfa/enroll"
        response.headers["Cache-Control"] = "no-store"
        return {
            "success": True,
            "mfa_required": True,
            "next": next_url,
            "token": result.get("token"),
        }

    # 3) If no MFA (future)
    session_res = await user_service.issue_internal_session(email, client_id)
    if not session_res.get("success"):
        raise HTTPException(status_code=500, detail={"success": False, "error": session_res.get("error", "Failed to create session")})

    token = session_res["token"]

    response.delete_cookie("pending_user_email", path="/")
    response.set_cookie(
        key="token",
        value=token,
        httponly=True,
        samesite="lax",
        secure=COOKIE_SECURE,
        path="/",
    )
    response.headers["Cache-Control"] = "no-store"
    return {"success": True, "token": token, "message": "Login successful", "redirect": "/modules"}


@router.get("/me", summary="Me")
async def me(request: Request, user: dict = Depends(get_current_user)):
    """
    Mirrors Tornado CurrentUserHandler:
    - uses JWT
    - calls get_user_context(email)
    - returns email/client_id/role
    """
    user_service = get_user_service(request)

    if not user or not user.get("email"):
        raise HTTPException(status_code=401, detail={"success": False, "error": "Unauthorized"})

    context = user_service.get_user_context(user["email"])
    if not context:
        raise HTTPException(status_code=403, detail={"success": False, "error": "User context not found"})

    return {
        "success": True,
        "email": user["email"],
        "client_id": context.get("client_id"),
        "role": context.get("role"),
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
        raise HTTPException(status_code=429, detail={"success": False, "error": res.get("message", "Too many requests")})

    return {"success": True, "message": res.get("message", "Reset link sent"), "emailFound": True}


@router.post("/auth/reset-password", summary="Reset Password")
async def reset_password(payload: ResetPasswordIn, request: Request):
    user_service = get_user_service(request)

    token = (payload.token or "").strip()
    password = (payload.password or "").strip()

    res = user_service.reset_password(token, password)
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail={"success": False, "error": res.get("message", "Reset failed")})

    return {"success": True, "message": res.get("message", "Password updated successfully")}
