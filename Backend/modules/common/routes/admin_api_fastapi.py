# Backend/modules/common/routes/admin_api_fastapi.py
"""
Admin API Routes

Endpoints for user management, role assignment, and license management.
All endpoints require admin role.
"""

from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Query
from pydantic import BaseModel, EmailStr, Field

from Backend.modules.common.config import FRONTEND_URL
from Backend.modules.common.auth.deps import (
    get_current_user, require_role, get_user_service, get_db,
)

logger = logging.getLogger(__name__)

router = APIRouter()


# -------------------------
# Helpers
# -------------------------

def _require_admin(request: Request, user: dict) -> dict:
    """Convenience wrapper — raises 403 if user is not an admin."""
    return require_role(request, user, "admin")




# -------------------------
# Pydantic models
# -------------------------

class UpdateUserIn(BaseModel):
    is_active: Optional[bool] = None
    email: Optional[EmailStr] = None


class AssignRoleIn(BaseModel):
    role_id: int
    facility_id: Optional[int] = None


class CreateLicenseIn(BaseModel):
    client_id: int
    module_name: str
    license_startdate: Optional[str] = None
    license_enddate: Optional[str] = None
    auto_renew: bool = True


class UpdateLicenseIn(BaseModel):
    licensed: Optional[bool] = None
    license_startdate: Optional[str] = None
    license_enddate: Optional[str] = None
    auto_renew: Optional[bool] = None


# =========================
# USER MANAGEMENT
# =========================

@router.get("/admin/users", summary="List Users (admin)")
async def list_users(
    request: Request,
    search: Optional[str] = Query(None, description="Search by email"),
    status: Optional[str] = Query(None, description="Filter: active, inactive, locked"),
    page: int = Query(1, ge=1),
    per_page: int = Query(25, ge=1, le=100),
    user: dict = Depends(get_current_user),
):
    """List all users with optional search and status filters. Paginated."""
    _require_admin(request, user)
    db = get_db(request)

    offset = (page - 1) * per_page
    conditions = []
    params = []

    if search:
        conditions.append("u.email ILIKE %s")
        params.append(f"%{search}%")

    if status == "active":
        conditions.append("u.is_active = TRUE")
        conditions.append("(u.locked_until IS NULL OR u.locked_until < NOW())")
    elif status == "inactive":
        conditions.append("u.is_active = FALSE")
    elif status == "locked":
        conditions.append("u.locked_until IS NOT NULL AND u.locked_until > NOW()")

    where_clause = ""
    if conditions:
        where_clause = "WHERE " + " AND ".join(conditions)

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            # Count total
            cur.execute(f"""
                SELECT COUNT(*)
                FROM auth.users u
                {where_clause}
            """, params)
            total = cur.fetchone()[0]

            # Fetch page
            cur.execute(f"""
                SELECT u.user_id, u.email, u.is_active, u.auth_method,
                       u.client_id, u.created_dt, u.failed_attempts,
                       u.locked_until, u.sso_provider,
                       c.client_name
                FROM auth.users u
                LEFT JOIN auth.clients c ON u.client_id = c.client_id
                {where_clause}
                ORDER BY u.created_dt DESC
                LIMIT %s OFFSET %s
            """, params + [per_page, offset])
            
            # LEGACY CODE (commented for reference):
            # Previously included LEFT JOINs to asset.user_roles and asset.roles
            # This created cross-schema dependency
            #
            # SELECT u.user_id, u.email, u.is_active, u.auth_method,
            #        u.client_id, u.created_dt, u.failed_attempts,
            #        u.locked_until, u.sso_provider,
            #        c.client_name,
            #        r.role_name, r.role_id
            # FROM auth.users u
            # LEFT JOIN auth.clients c ON u.client_id = c.client_id
            # LEFT JOIN asset.user_roles ur ON u.user_id = ur.user_id
            # LEFT JOIN asset.roles r ON ur.role_id = r.role_id
            
            rows = cur.fetchall()
    finally:
        db.put_connection(conn)

    users = []
    for row in rows:
        users.append({
            "user_id": row[0],
            "email": row[1],
            "is_active": row[2],
            "auth_method": row[3],
            "client_id": row[4],
            "created_dt": row[5].isoformat() if row[5] else None,
            "failed_attempts": row[6] or 0,
            "locked_until": row[7].isoformat() if row[7] else None,
            "sso_provider": row[8],
            "client_name": row[9],
            "role_name": None,  # Role management moved to module layer
            "role_id": None,
        })

    return {
        "success": True,
        "data": {
            "users": users,
            "total": total,
            "page": page,
            "per_page": per_page,
        }
    }


@router.get("/admin/users/{user_id}", summary="Get User (admin)")
async def get_user(
    user_id: int,
    request: Request,
    user: dict = Depends(get_current_user),
):
    """Get a single user with role and client info."""
    _require_admin(request, user)
    db = get_db(request)

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT u.user_id, u.email, u.is_active, u.auth_method,
                       u.client_id, u.created_dt, u.failed_attempts,
                       u.locked_until, u.sso_provider, u.mfa_enabled,
                       c.client_name
                FROM auth.users u
                LEFT JOIN auth.clients c ON u.client_id = c.client_id
                WHERE u.user_id = %s
            """, (user_id,))
            
            # LEGACY CODE (commented for reference):
            # Previously included asset.user_roles and asset.roles joins
            #
            # SELECT u.user_id, u.email, u.is_active, u.auth_method,
            #        u.client_id, u.created_dt, u.failed_attempts,
            #        u.locked_until, u.sso_provider, u.mfa_enabled,
            #        c.client_name,
            #        r.role_name, r.role_id
            # FROM auth.users u
            # LEFT JOIN auth.clients c ON u.client_id = c.client_id
            # LEFT JOIN asset.user_roles ur ON u.user_id = ur.user_id
            # LEFT JOIN asset.roles r ON ur.role_id = r.role_id
            # WHERE u.user_id = %s
            
            row = cur.fetchone()
    finally:
        db.put_connection(conn)

    if not row:
        raise HTTPException(status_code=404, detail={"success": False, "error": "User not found"})

    return {
        "success": True,
        "data": {
            "user_id": row[0],
            "email": row[1],
            "is_active": row[2],
            "auth_method": row[3],
            "client_id": row[4],
            "created_dt": row[5].isoformat() if row[5] else None,
            "failed_attempts": row[6] or 0,
            "locked_until": row[7].isoformat() if row[7] else None,
            "sso_provider": row[8],
            "mfa_enabled": row[9],
            "client_name": row[10],
            "role_name": None,  # Role management moved to module layer
            "role_id": None,
        }
    }


@router.put("/admin/users/{user_id}", summary="Update User (admin)")
async def update_user(
    user_id: int,
    payload: UpdateUserIn,
    request: Request,
    user: dict = Depends(get_current_user),
):
    """Update user fields (activate/deactivate, change email)."""
    _require_admin(request, user)
    db = get_db(request)

    sets = []
    params = []

    if payload.is_active is not None:
        sets.append("is_active = %s")
        params.append(payload.is_active)

    if payload.email is not None:
        sets.append("email = %s")
        params.append(payload.email.strip().lower())

    if not sets:
        raise HTTPException(status_code=400, detail={"success": False, "error": "No fields to update"})

    sets.append("updated_dt = NOW()")
    params.append(user_id)

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(f"""
                UPDATE auth.users
                SET {', '.join(sets)}
                WHERE user_id = %s
                RETURNING user_id, email, is_active
            """, params)
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail={"success": False, "error": "User not found"})
        conn.commit()
    finally:
        db.put_connection(conn)

    return {
        "success": True,
        "data": {
            "user_id": row[0],
            "email": row[1],
            "is_active": row[2],
        }
    }


@router.post("/admin/users/{user_id}/unlock", summary="Unlock User (admin)")
async def unlock_user(
    user_id: int,
    request: Request,
    user: dict = Depends(get_current_user),
):
    """Clear account lockout (reset failed_attempts and locked_until)."""
    _require_admin(request, user)
    db = get_db(request)

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("""
                UPDATE auth.users
                SET failed_attempts = 0, locked_until = NULL, updated_dt = NOW()
                WHERE user_id = %s
                RETURNING user_id, email
            """, (user_id,))
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail={"success": False, "error": "User not found"})
        conn.commit()
    finally:
        db.put_connection(conn)

    logger.info(f"Admin {user['email']} unlocked user {row[1]} (id={user_id})")
    return {"success": True, "message": f"Account {row[1]} unlocked"}


@router.post("/admin/users/{user_id}/reset-password", summary="Admin Reset Password")
async def admin_reset_password(
    user_id: int,
    request: Request,
    user: dict = Depends(get_current_user),
):
    """Admin-initiated password reset. Sends reset email to user."""
    _require_admin(request, user)
    db = get_db(request)
    user_service = get_user_service(request)

    # Look up user email
    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT email FROM auth.users WHERE user_id = %s", (user_id,))
            row = cur.fetchone()
    finally:
        db.put_connection(conn)

    if not row:
        raise HTTPException(status_code=404, detail={"success": False, "error": "User not found"})

    target_email = row[0]
    base_url = FRONTEND_URL.rstrip("/")

    result = user_service.request_password_reset(email=target_email, base_url=base_url)
    if not result.get("ok") and not result.get("found"):
        raise HTTPException(status_code=404, detail={"success": False, "error": "User not found"})

    logger.info(f"Admin {user['email']} initiated password reset for {target_email}")
    return {"success": True, "message": f"Password reset email sent to {target_email}"}


# =========================
# ROLE ASSIGNMENT
# =========================

@router.get("/admin/roles", summary="List Roles (admin)")
async def list_roles(
    request: Request,
    user: dict = Depends(get_current_user),
):
    """
    Role management moved to module-specific layer.
    This endpoint is deprecated and will be removed.
    Use module-specific role endpoints (e.g., /rxasset-api/v1/admin/roles).
    """
    _require_admin(request, user)
    
    # LEGACY CODE (commented for reference):
    # Previously queried asset.roles directly from auth layer
    #
    # db = get_db(request)
    # conn = db.get_connection()
    # try:
    #     with conn.cursor() as cur:
    #         cur.execute("""
    #             SELECT role_id, role_name
    #             FROM asset.roles
    #             ORDER BY role_id
    #         """)
    #         rows = cur.fetchall()
    # finally:
    #     db.put_connection(conn)
    # roles = [{"role_id": r[0], "role_name": r[1]} for r in rows]
    # return {"success": True, "data": {"roles": roles}}
    
    return {
        "success": False,
        "error": "deprecated",
        "message": "Role management moved to module layer. Use module-specific endpoints.",
        "data": {"roles": []}
    }


@router.get("/admin/users/{user_id}/role", summary="Get User Role (admin)")
async def get_user_role(
    user_id: int,
    request: Request,
    user: dict = Depends(get_current_user),
):
    """
    Role management moved to module-specific layer.
    This endpoint is deprecated and will be removed.
    Use module-specific role endpoints (e.g., /rxasset-api/v1/admin/users/{user_id}/role).
    """
    _require_admin(request, user)
    
    # LEGACY CODE (commented for reference):
    # Previously queried asset.user_roles joined with asset.roles
    #
    # db = get_db(request)
    # conn = db.get_connection()
    # try:
    #     with conn.cursor() as cur:
    #         cur.execute("""
    #             SELECT ur.user_role_id, ur.role_id, r.role_name, ur.facility_id
    #             FROM asset.user_roles ur
    #             JOIN asset.roles r ON r.role_id = ur.role_id
    #             WHERE ur.user_id = %s
    #         """, (user_id,))
    #         row = cur.fetchone()
    # finally:
    #     db.put_connection(conn)
    # if not row:
    #     return {"success": True, "data": None}
    # return {
    #     "success": True,
    #     "data": {
    #         "user_role_id": row[0],
    #         "role_id": row[1],
    #         "role_name": row[2],
    #         "facility_id": row[3],
    #     }
    # }
    
    return {
        "success": False,
        "error": "deprecated",
        "message": "Role management moved to module layer. Use module-specific endpoints.",
        "data": None
    }


@router.post("/admin/users/{user_id}/role", summary="Assign Role (admin)")
async def assign_role(
    user_id: int,
    payload: AssignRoleIn,
    request: Request,
    user: dict = Depends(get_current_user),
):
    """
    Role management moved to module-specific layer.
    This endpoint is deprecated and will be removed.
    Use module-specific role endpoints (e.g., /rxasset-api/v1/admin/users/{user_id}/role).
    """
    _require_admin(request, user)
    
    # LEGACY CODE (commented for reference):
    # Previously assigned roles to asset.user_roles from auth layer
    #
    # db = get_db(request)
    # conn = db.get_connection()
    # try:
    #     with conn.cursor() as cur:
    #         # Verify user exists
    #         cur.execute("SELECT email FROM auth.users WHERE user_id = %s", (user_id,))
    #         target = cur.fetchone()
    #         if not target:
    #             raise HTTPException(status_code=404, detail={"success": False, "error": "User not found"})
    #
    #         # Verify role exists
    #         cur.execute("SELECT role_name FROM asset.roles WHERE role_id = %s", (payload.role_id,))
    #         role_row = cur.fetchone()
    #         if not role_row:
    #             raise HTTPException(status_code=400, detail={"success": False, "error": "Role not found"})
    #
    #         # Remove existing role assignment
    #         cur.execute("DELETE FROM asset.user_roles WHERE user_id = %s", (user_id,))
    #
    #         # Insert new assignment
    #         cur.execute("""
    #             INSERT INTO asset.user_roles (user_id, role_id, facility_id, created_dt, updated_dt)
    #             VALUES (%s, %s, %s, NOW(), NOW())
    #             RETURNING user_role_id
    #         """, (user_id, payload.role_id, payload.facility_id))
    #         new_id = cur.fetchone()[0]
    #     conn.commit()
    # finally:
    #     db.put_connection(conn)
    # logger.info(f"Admin {user['email']} assigned role {role_row[0]} to user {target[0]} (id={user_id})")
    # return {
    #     "success": True,
    #     "message": f"Role '{role_row[0]}' assigned to {target[0]}",
    #     "data": {
    #         "user_role_id": new_id,
    #         "role_id": payload.role_id,
    #         "role_name": role_row[0],
    #     }
    # }
    
    return {
        "success": False,
        "error": "deprecated",
        "message": "Role management moved to module layer. Use module-specific endpoints."
    }


@router.delete("/admin/users/{user_id}/role", summary="Remove Role (admin)")
async def remove_role(
    user_id: int,
    request: Request,
    user: dict = Depends(get_current_user),
):
    """
    Role management moved to module-specific layer.
    This endpoint is deprecated and will be removed.
    Use module-specific role endpoints (e.g., /rxasset-api/v1/admin/users/{user_id}/role).
    """
    _require_admin(request, user)
    
    # LEGACY CODE (commented for reference):
    # Previously deleted from asset.user_roles from auth layer
    #
    # db = get_db(request)
    # conn = db.get_connection()
    # try:
    #     with conn.cursor() as cur:
    #         cur.execute("""
    #             DELETE FROM asset.user_roles WHERE user_id = %s RETURNING user_role_id
    #         """, (user_id,))
    #         row = cur.fetchone()
    #     conn.commit()
    # finally:
    #     db.put_connection(conn)
    # if not row:
    #     raise HTTPException(status_code=404, detail={"success": False, "error": "No role assignment found"})
    # return {"success": True, "message": "Role removed"}
    
    return {
        "success": False,
        "error": "deprecated",
        "message": "Role management moved to module layer. Use module-specific endpoints."
    }


# =========================
# LICENSE MANAGEMENT
# =========================

@router.get("/admin/modules", summary="List Modules")
async def list_modules(
    request: Request,
    user: dict = Depends(get_current_user),
):
    """List all module definitions. Accessible to any authenticated user."""
    db = get_db(request)

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT module_id, module_name, display_name, description, is_active
                FROM auth.modules
                ORDER BY module_id
            """)
            rows = cur.fetchall()
    finally:
        db.put_connection(conn)

    modules = [
        {
            "module_id": r[0],
            "module_name": r[1],
            "display_name": r[2],
            "description": r[3],
            "is_active": r[4],
        }
        for r in rows
    ]
    return {"success": True, "data": {"modules": modules}}


@router.get("/admin/licenses", summary="List Licenses (admin)")
async def list_licenses(
    request: Request,
    user: dict = Depends(get_current_user),
):
    """List all client module licenses with client info."""
    _require_admin(request, user)
    db = get_db(request)

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT cm.client_module_id, cm.client_id, cm.module_name,
                       cm.licensed, cm.license_startdate, cm.license_enddate,
                       cm.auto_renew,
                       c.client_name,
                       m.display_name
                FROM auth.client_modules cm
                LEFT JOIN auth.clients c ON cm.client_id = c.client_id
                LEFT JOIN auth.modules m ON cm.module_name = m.module_name
                ORDER BY c.client_name, m.module_id
            """)
            rows = cur.fetchall()
    finally:
        db.put_connection(conn)

    licenses = [
        {
            "client_module_id": r[0],
            "client_id": r[1],
            "module_name": r[2],
            "licensed": r[3],
            "license_startdate": r[4].isoformat() if r[4] else None,
            "license_enddate": r[5].isoformat() if r[5] else None,
            "auto_renew": r[6],
            "client_name": r[7],
            "display_name": r[8],
        }
        for r in rows
    ]
    return {"success": True, "data": {"licenses": licenses}}


@router.post("/admin/licenses", summary="Create License (admin)")
async def create_license(
    payload: CreateLicenseIn,
    request: Request,
    user: dict = Depends(get_current_user),
):
    """Create a new client module license."""
    _require_admin(request, user)
    db = get_db(request)

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            # Check for duplicate
            cur.execute("""
                SELECT client_module_id FROM auth.client_modules
                WHERE client_id = %s AND module_name = %s
            """, (payload.client_id, payload.module_name))
            if cur.fetchone():
                raise HTTPException(
                    status_code=400,
                    detail={"success": False, "error": "License already exists for this client + module"}
                )

            cur.execute("""
                INSERT INTO auth.client_modules
                    (client_id, module_name, licensed, license_startdate, license_enddate, auto_renew, updated_dt)
                VALUES
                    (%s, %s, TRUE, %s, %s, %s, NOW())
                RETURNING client_module_id
            """, (
                payload.client_id, payload.module_name,
                payload.license_startdate, payload.license_enddate,
                payload.auto_renew,
            ))
            new_id = cur.fetchone()[0]
        conn.commit()
    finally:
        db.put_connection(conn)

    logger.info(f"Admin {user['email']} created license {new_id} for client {payload.client_id}, module {payload.module_name}")
    return {
        "success": True,
        "message": "License created",
        "data": {"client_module_id": new_id}
    }


@router.put("/admin/licenses/{client_module_id}", summary="Update License (admin)")
async def update_license(
    client_module_id: int,
    payload: UpdateLicenseIn,
    request: Request,
    user: dict = Depends(get_current_user),
):
    """Update a client module license."""
    _require_admin(request, user)
    db = get_db(request)

    sets = []
    params = []

    if payload.licensed is not None:
        sets.append("licensed = %s")
        params.append(payload.licensed)

    if payload.license_startdate is not None:
        sets.append("license_startdate = %s")
        params.append(payload.license_startdate)

    if payload.license_enddate is not None:
        sets.append("license_enddate = %s")
        params.append(payload.license_enddate)

    if payload.auto_renew is not None:
        sets.append("auto_renew = %s")
        params.append(payload.auto_renew)

    if not sets:
        raise HTTPException(status_code=400, detail={"success": False, "error": "No fields to update"})

    sets.append("updated_dt = NOW()")
    params.append(client_module_id)

    conn = db.get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(f"""
                UPDATE auth.client_modules
                SET {', '.join(sets)}
                WHERE client_module_id = %s
                RETURNING client_module_id
            """, params)
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail={"success": False, "error": "License not found"})
        conn.commit()
    finally:
        db.put_connection(conn)

    return {"success": True, "message": "License updated"}
