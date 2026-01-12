from pydantic import BaseModel
from typing import Dict


class ModulesResponse(BaseModel):
    success: bool = True
    modules: Dict[str, bool]


class ModuleCheckResponse(BaseModel):
    success: bool = True
    module: str
    licensed: bool
