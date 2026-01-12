from fastapi import APIRouter, Depends, HTTPException, Request
from typing import Any, Dict, Optional
from Backend.modules.common.auth.deps import get_current_user
from ..schemas.license_schemas import ModulesResponse, ModuleCheckResponse

router = APIRouter()


def get_license_service(request: Request):
    """
    We store license_service on app.state in FastAPI startup.
    """
    svc = getattr(request.app.state, "license_service", None)
    if svc is None:
        raise HTTPException(status_code=500, detail={"success": False, "error": "LicenseService not configured"})
    return svc

@router.get("/modules", response_model=ModulesResponse)
async def list_modules(
    user: Dict[str, Any] = Depends(get_current_user),
    license_service=Depends(get_license_service),
):
    user_id: Optional[int] = user.get("user_id")
    client_id: Optional[int] = user.get("client_id")
    facility_id: Optional[int] = user.get("facility_id")

    if not user_id:
        if client_id is None:
            raise HTTPException(status_code=422, detail={"success": False, "error": "Missing client_id in auth context"})
        modules_map = await license_service.get_client_modules(client_id)
    else:
        modules_map = await license_service.get_user_modules(
            user_id=user_id,
            client_id=client_id,
            facility_id=facility_id,
        )

    return ModulesResponse(modules=modules_map)


@router.get("/modules/{module_name}", response_model=ModuleCheckResponse)
async def check_module(
    module_name: str,
    user: Dict[str, Any] = Depends(get_current_user),
    license_service=Depends(get_license_service),
):
    user_id: Optional[int] = user.get("user_id")
    client_id: Optional[int] = user.get("client_id")
    facility_id: Optional[int] = user.get("facility_id")

    if not user_id:
        if client_id is None:
            raise HTTPException(status_code=422, detail={"success": False, "error": "Missing client_id in auth context"})
        allowed = await license_service.is_licensed(client_id, module_name)
    else:
        allowed = await license_service.is_user_licensed(
            user_id=user_id,
            module_name=module_name,
            client_id=client_id,
            facility_id=facility_id,
        )

    return ModuleCheckResponse(module=module_name, licensed=bool(allowed))
