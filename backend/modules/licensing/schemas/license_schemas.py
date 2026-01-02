from pydantic import BaseModel
from typing import Dict


class ModulesResponse(BaseModel):
    modules: Dict[str, bool]


class ModuleCheckResponse(BaseModel):
    module: str
    licensed: bool
