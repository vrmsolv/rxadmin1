# Backend/modules/common/routes/auth_api_fastapi.py

from __future__ import annotations

from typing import Any, Dict, Optional, Union

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, EmailStr

# ✅ reuse your JWT dependency
from Backend.modules.common.auth.deps import get_current_user

router = APIRouter()


# -------------------------
# Pydantic models
# -------------------------
class RegisterIn(BaseModel):
    email: EmailStr
    client_id: int
    password: str


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class AssignFacilityIn(BaseModel):
    email: EmailStr
    facility_id: Union[int, str]
    can_transfer: bool = False
    can_archive: bool = False
    can_asset_add: bool = False
    can_asset_approve: bool = False


class RemoveFacilityIn(BaseModel):
    email: EmailStr
    facility_id: Union[int, str]


class CompleteSetupIn(BaseModel):
    token: str
    password: str


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str
    password: str


# -------------------------
# Helpers to access app.state
# -------------------------
def _user_service(request: Request):
    svc = getattr(request.app.state, "user_service", None)
    if not svc:
        raise HTTPException(status_code=500, detail="user_service not initialized on app.state")
    return svc


def _db(request: Request):
    db = getattr(request.app.state, "db", None)
    if not db:
        raise HTTPException(status_code=500, detail="db not initialized on app.state")
    return db


# -------------------------
# Routes (match Tornado behavior)
# -------------------------

@router.post("/register", summary="Register User")
async def register(payload: RegisterIn, request: Request):
    user_service = _user_service(request)

    email = payload.email.strip().lower()
    client_id = int(payload.client_id)
    password = payload.password

    if not all([email, client_id, password]):
        raise HTTPException(status_code=400, detail="Missing required fields")

    result = await user_service.register_user(email, client_id, password)
    if result.get("success"):
        return {"message": "User registered successfully"}

    raise HTTPException(status_code=400, detail=result.get("error", "Registration failed"))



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
    user_service = _user_service(request)
    db = _db(request)

    email = payload.email.strip().lower()
    password = payload.password or ""

    # 1) Primary auth
    result = await user_service.login_user(email, password)
    if not result.get("success"):
        raise HTTPException(
            status_code=401,
            detail={"error": "Invalid credentials", "detail": result.get("error")},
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
            secure=False,   # set True when HTTPS
            max_age=300,    # 5 min
            path="/",
        )

        next_url = "/mfa" if user_has_mfa else "/mfa/enroll"
        response.headers["Cache-Control"] = "no-store"
        return {
            "success": True,
            "mfa_required": True,
            "next": next_url,
            "token": None,
        }

    # 3) If no MFA (future)
    session_res = await user_service.issue_internal_session(email, client_id)
    if not session_res.get("success"):
        raise HTTPException(status_code=500, detail=session_res.get("error", "Failed to create session"))

    token = session_res["token"]

    response.delete_cookie("pending_user_email", path="/")
    response.set_cookie(
        key="token",
        value=token,
        httponly=True,
        samesite="lax",
        secure=False,
        path="/",
    )
    response.headers["Cache-Control"] = "no-store"
    return {"token": token, "message": "Login successful", "redirect": "/modules"}


@router.get("/me", summary="Me")
async def me(request: Request, user: dict = Depends(get_current_user)):
    """
    Mirrors Tornado CurrentUserHandler:
    - uses JWT
    - calls get_user_context(email)
    - returns email/client_id/role
    """
    user_service = _user_service(request)

    if not user or not user.get("email"):
        raise HTTPException(status_code=401, detail="Unauthorized")

    context = user_service.get_user_context(user["email"])
    if not context:
        raise HTTPException(status_code=403, detail="User context not found")

    return {
        "email": user["email"],
        "client_id": context.get("client_id"),
        "role": context.get("role"),
    }


@router.get("/current_user", summary="Current User (alias)")
async def current_user(request: Request, user: dict = Depends(get_current_user)):
    return await me(request, user)


@router.post("/assign_facility", summary="Assign Facility (director only)")
async def assign_facility(payload: AssignFacilityIn, request: Request, user: dict = Depends(get_current_user)):
    user_service = _user_service(request)
    db = _db(request)

    if not user or not user.get("email"):
        raise HTTPException(status_code=401, detail="Unauthorized")

    context = await user_service.get_user_context(user["email"])
    if (context.get("role") or "").lower() != "director":
        raise HTTPException(status_code=403, detail="Forbidden – Only directors can assign facilities")

    email = payload.email.strip().lower()
    facility_id = payload.facility_id

    if not email or not facility_id:
        raise HTTPException(status_code=400, detail="Missing manager email or facility_id")

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO manager_facilities (
                    email, facility_id, can_transfer, can_archive, can_asset_add, can_asset_approve
                ) VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (email, facility_id) DO UPDATE
                SET can_transfer      = EXCLUDED.can_transfer,
                    can_archive       = EXCLUDED.can_archive,
                    can_asset_add     = EXCLUDED.can_asset_add,
                    can_asset_approve = EXCLUDED.can_asset_approve
                """,
                (
                    email,
                    facility_id,
                    bool(payload.can_transfer),
                    bool(payload.can_archive),
                    bool(payload.can_asset_add),
                    bool(payload.can_asset_approve),
                ),
            )
            conn.commit()
    finally:
        db.put_connection(conn)

    return {
        "message": f"Facility '{facility_id}' access updated for manager '{email}'.",
        "flags": {
            "can_transfer": bool(payload.can_transfer),
            "can_archive": bool(payload.can_archive),
            "can_asset_add": bool(payload.can_asset_add),
            "can_asset_approve": bool(payload.can_asset_approve),
        },
    }


@router.post("/remove_facility", summary="Remove Facility (director only)")
async def remove_facility(payload: RemoveFacilityIn, request: Request, user: dict = Depends(get_current_user)):
    user_service = _user_service(request)
    db = _db(request)

    if not user or not user.get("email"):
        raise HTTPException(status_code=401, detail="Unauthorized")

    context = await user_service.get_user_context(user["email"])
    if (context.get("role") or "").lower() != "director":
        raise HTTPException(status_code=403, detail="Forbidden – Only directors can remove facilities")

    email = payload.email.strip().lower()
    facility_id = payload.facility_id

    if not email or not facility_id:
        raise HTTPException(status_code=400, detail="Missing email or facility_id")

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM manager_facilities WHERE email=%s AND facility_id=%s",
                (email, facility_id),
            )
            conn.commit()
    finally:
        db.put_connection(conn)

    return {"message": f"Facility '{facility_id}' removed from manager '{email}' successfully."}


@router.post("/complete_setup", summary="Complete Setup")
async def complete_setup(payload: CompleteSetupIn, request: Request):
    user_service = _user_service(request)

    token = (payload.token or "").strip()
    new_password = (payload.password or "").strip()

    if not token or not new_password:
        raise HTTPException(status_code=400, detail={"success": False, "error": "Missing token/password"})

    result = await user_service.complete_setup(token, new_password)
    if not result.get("success"):
        raise HTTPException(status_code=400, detail=result)

    return result


@router.post("/auth/forgot-password", summary="Forgot Password")
async def forgot_password(payload: ForgotPasswordIn, request: Request):
    user_service = _user_service(request)

    email = payload.email.strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail={"ok": False, "message": "Email is required."})

    base_url = str(request.base_url).rstrip("/")

    try:
        res = user_service.request_password_reset(email=email, base_url=base_url)
    except Exception:
        raise HTTPException(status_code=500, detail={"ok": False, "message": "Server error."})

    if res.get("found") is False:
        raise HTTPException(status_code=404, detail=res)
    if res.get("ok") is False:
        raise HTTPException(status_code=429, detail=res)

    return res


@router.post("/auth/reset-password", summary="Reset Password")
async def reset_password(payload: ResetPasswordIn, request: Request):
    user_service = _user_service(request)

    token = (payload.token or "").strip()
    password = (payload.password or "").strip()

    res = user_service.reset_password(token, password)
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail=res)

    return res
