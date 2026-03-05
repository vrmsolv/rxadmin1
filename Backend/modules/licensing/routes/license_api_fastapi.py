"""
License API Routes

Endpoints for module licensing and access checks.

@see Module_Landing_Todo.md for API shape documentation
"""
from fastapi import APIRouter, Depends, HTTPException, Request, Query
from typing import Any, Dict, Optional

from Backend.modules.common.auth.deps import get_current_user
from ..schemas.license_schemas import (
    ModulesResponse,
    ModulesApiResponse,
    ModulesApiResponseData,
    ModuleSchema,
    LicenseSchema,
    ModuleCheckResponse,
    ModuleAccessResponse,
    LicenseCodeResponse,
    LicenseCodeValidation,
)

router = APIRouter()


def get_license_service(request: Request):
    """
    Get license_service from app.state (configured in FastAPI startup).
    """
    svc = getattr(request.app.state, "license_service", None)
    if svc is None:
        raise HTTPException(
            status_code=500,
            detail={"success": False, "error": "LicenseService not configured"}
        )
    return svc


# ---------- Module Listing ----------

@router.get("/modules", response_model=ModulesApiResponse)
async def list_modules(
    facility_id: Optional[int] = Query(None, description="Facility ID for facility-specific licenses"),
    user: Dict[str, Any] = Depends(get_current_user),
    license_service=Depends(get_license_service),
):
    """
    Get all modules with license info for the current user.

    Returns full module data including license status for UI rendering.
    Supports optional facility_id for facility-specific license lookup.
    """
    user_id: Optional[int] = user.get("user_id")
    client_id: Optional[int] = user.get("client_id")

    # Use facility_id from query param, fallback to JWT
    fac_id = facility_id if facility_id is not None else user.get("facility_id")

    if client_id is None:
        raise HTTPException(
            status_code=422,
            detail={"success": False, "error": "Missing client_id in auth context"}
        )

    if user_id is None:
        raise HTTPException(
            status_code=422,
            detail={"success": False, "error": "Missing user_id in auth context"}
        )

    modules = await license_service.get_modules_for_user(
        client_id=client_id,
        user_id=user_id,
        facility_id=fac_id,
    )

    # Convert to response schema
    module_schemas = []
    for m in modules:
        license_schema = None
        if m.license:
            license_schema = LicenseSchema(
                license_id=m.license.license_id,
                license_type=m.license.license_type,
                license_status=m.license.license_status,
                is_facility_specific=m.license.is_facility_specific,
                expires_at=m.license.expires_at,
            )

        module_schemas.append(ModuleSchema(
            module_id=m.module_id,
            module_name=m.module_name,
            display_name=m.display_name,
            description=m.description,
            icon=m.icon,
            color=m.color,
            display_order=m.display_order,
            is_active=m.is_active,
            license=license_schema,
        ))

    response = ModulesApiResponse(
        data=ModulesApiResponseData(modules=module_schemas)
    )
    return response


@router.get("/modules/legacy", response_model=ModulesResponse)
async def list_modules_legacy(
    user: Dict[str, Any] = Depends(get_current_user),
    license_service=Depends(get_license_service),
):
    """
    Get modules in legacy format (Dict[str, bool]).

    DEPRECATED: Use GET /modules instead for full module data.
    Kept for backward compatibility with older frontend versions.
    """
    user_id: Optional[int] = user.get("user_id")
    client_id: Optional[int] = user.get("client_id")
    facility_id: Optional[int] = user.get("facility_id")

    if client_id is None:
        raise HTTPException(
            status_code=422,
            detail={"success": False, "error": "Missing client_id in auth context"}
        )

    if user_id is None:
        # Legacy behavior: empty dict if no user
        return ModulesResponse(modules={})

    modules_map = await license_service.get_user_modules_dict(
        client_id=client_id,
        user_id=user_id,
        facility_id=facility_id,
    )

    return ModulesResponse(modules=modules_map)


# ---------- Single Module Check ----------

@router.get("/modules/{module_name}", response_model=ModuleCheckResponse)
async def check_module(
    module_name: str,
    facility_id: Optional[int] = Query(None, description="Facility ID"),
    user: Dict[str, Any] = Depends(get_current_user),
    license_service=Depends(get_license_service),
):
    """
    Quick check if user has license for a specific module.

    Returns simple boolean for quick access checks.
    """
    user_id: Optional[int] = user.get("user_id")
    client_id: Optional[int] = user.get("client_id")
    fac_id = facility_id if facility_id is not None else user.get("facility_id")

    if client_id is None:
        raise HTTPException(
            status_code=422,
            detail={"success": False, "error": "Missing client_id in auth context"}
        )

    if user_id is None:
        return ModuleCheckResponse(module=module_name, licensed=False)

    allowed = await license_service.is_licensed(
        client_id=client_id,
        user_id=user_id,
        module_name=module_name,
        facility_id=fac_id,
    )

    return ModuleCheckResponse(module=module_name, licensed=bool(allowed))


@router.get("/modules/{module_name}/access", response_model=ModuleAccessResponse)
async def check_module_access(
    module_name: str,
    facility_id: Optional[int] = Query(None, description="Facility ID"),
    user: Dict[str, Any] = Depends(get_current_user),
    license_service=Depends(get_license_service),
):
    """
    Detailed access check for a module with denial reason.

    Checks:
      1. Global maintenance (modules.is_active)
      2. License exists
      3. License status (active/expired/suspended/cancelled)
      4. Valid dates

    Returns detailed reason if access is denied.
    """
    user_id: Optional[int] = user.get("user_id")
    client_id: Optional[int] = user.get("client_id")
    fac_id = facility_id if facility_id is not None else user.get("facility_id")

    if client_id is None:
        raise HTTPException(
            status_code=422,
            detail={"success": False, "error": "Missing client_id in auth context"}
        )

    if user_id is None:
        return ModuleAccessResponse(
            module=module_name,
            has_access=False,
            reason="no_user",
        )

    has_access, reason, license_info = await license_service.check_module_access(
        client_id=client_id,
        user_id=user_id,
        module_name=module_name,
        facility_id=fac_id,
    )

    return ModuleAccessResponse(
        module=module_name,
        has_access=has_access,
        reason=reason,
        license_type=license_info.license_type if license_info else None,
        is_facility_specific=license_info.is_facility_specific if license_info else None,
    )


# ---------- License Code Management ----------

@router.post("/licenses/{license_id}/generate-code", response_model=LicenseCodeResponse)
async def generate_license_code(
    license_id: int,
    billing_type: str = Query("paid", description="Billing type: paid, test, internal"),
    user: Dict[str, Any] = Depends(get_current_user),
    license_service=Depends(get_license_service),
):
    """
    Generate and save a license code for a license allocation.

    Requires admin privileges.
    """
    # TODO: Add admin role check
    # if user.get("role") != "admin":
    #     raise HTTPException(status_code=403, detail={"success": False, "error": "Admin required"})

    if billing_type not in ('paid', 'test', 'internal'):
        raise HTTPException(
            status_code=400,
            detail={"success": False, "error": "Invalid billing_type. Use: paid, test, internal"}
        )

    license_code = await license_service.generate_and_save_license_code(
        license_id=license_id,
        billing_type=billing_type,
    )

    if license_code is None:
        raise HTTPException(
            status_code=404,
            detail={"success": False, "error": f"License {license_id} not found"}
        )

    return LicenseCodeResponse(
        license_id=license_id,
        license_code=license_code,
    )


@router.get("/licenses/validate/{license_code}", response_model=LicenseCodeValidation)
async def validate_license_code(
    license_code: str,
    license_service=Depends(get_license_service),
):
    """
    Validate a license code format and checksum.

    Does NOT check if the license exists or is active.
    Use GET /modules/{module_name}/access for full validation.
    """
    from ..license_service import LicenseService

    valid, license_id, error = LicenseService.validate_license_code(license_code)

    return LicenseCodeValidation(
        valid=valid,
        license_id=license_id,
        error=error,
    )
