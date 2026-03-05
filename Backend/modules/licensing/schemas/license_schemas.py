"""
License API Schemas

Pydantic models for license API request/response validation.

@see Module_Landing_Todo.md for full API shape documentation
"""
from pydantic import BaseModel
from typing import Dict, List, Optional
from datetime import date


# ---------- License Schemas ----------

class LicenseSchema(BaseModel):
    """License information from license_allocation table."""
    license_id: int
    license_type: str  # 'Full' or 'ReadOnly'
    license_status: str  # 'active', 'expired', 'suspended', 'cancelled'
    is_facility_specific: bool
    expires_at: date

    class Config:
        from_attributes = True


class ModuleSchema(BaseModel):
    """Module with license information."""
    module_id: int
    module_name: str
    display_name: str
    description: str
    icon: str
    color: str
    display_order: int
    is_active: bool
    license: Optional[LicenseSchema] = None

    class Config:
        from_attributes = True


# ---------- API Response Models ----------

class ModulesApiResponseData(BaseModel):
    """Data payload for modules response."""
    modules: List[ModuleSchema]


class ModulesApiResponse(BaseModel):
    """Response for GET /api/modules (new format)."""
    success: bool = True
    data: ModulesApiResponseData


class ModulesResponse(BaseModel):
    """Response for GET /api/modules (legacy format - backward compatible)."""
    success: bool = True
    modules: Dict[str, bool]


class ModuleCheckResponse(BaseModel):
    """Response for GET /api/modules/{module_name}."""
    success: bool = True
    module: str
    licensed: bool


class ModuleAccessResponse(BaseModel):
    """Response for GET /api/modules/{module_name}/access."""
    success: bool = True
    module: str
    has_access: bool
    reason: Optional[str] = None  # Reason for denial if has_access=False
    license_type: Optional[str] = None  # 'Full' or 'ReadOnly' if licensed
    is_facility_specific: Optional[bool] = None


# ---------- License Code Schemas ----------

class LicenseCodeResponse(BaseModel):
    """Response for license code generation."""
    success: bool = True
    license_id: int
    license_code: str


class LicenseCodeValidation(BaseModel):
    """Response for license code validation."""
    success: bool = True
    valid: bool
    license_id: Optional[int] = None
    error: Optional[str] = None
