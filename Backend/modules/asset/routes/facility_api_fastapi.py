# Backend/modules/asset/routes/facility_api_fastapi.py
"""
Facility Management API - Director-only endpoints for managing facility assignments.

Moved from auth_api_fastapi.py as these are asset management functions,
not authentication functions.
"""

from __future__ import annotations

from typing import Union

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr

from Backend.modules.common.auth.deps import get_current_user, get_db, require_role


router = APIRouter()


# -------------------------
# Pydantic models
# -------------------------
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


# -------------------------
# Routes
# -------------------------
@router.post("/assign_facility", summary="Assign Facility (director only)")
async def assign_facility(payload: AssignFacilityIn, request: Request, user: dict = Depends(get_current_user)):
    """
    Assign facility access to a manager with specific permissions.
    Only accessible by users with 'director' role.
    """
    require_role(request, user, "director")
    db = get_db(request)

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
    """
    Remove facility access from a manager.
    Only accessible by users with 'director' role.
    """
    require_role(request, user, "director")
    db = get_db(request)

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
