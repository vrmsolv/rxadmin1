# Backend/modules/common/auth/deps.py
"""
Authentication Dependencies for FastAPI

Provides:
- get_current_user: JWT authentication dependency for protected routes
- get_user_service: Helper to get user service from app.state
- get_db: Helper to get database connection pool from app.state

All config imported from centralized config module.
"""

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

from Backend.modules.common.config import (
    SECRET_KEY, JWT_ALGORITHM, JWT_ISSUER, JWT_AUDIENCE
)

security = HTTPBearer(auto_error=False)


# -------------------------
# App State Helpers
# -------------------------
def get_user_service(request: Request):
    """Get user_service from app.state."""
    svc = getattr(request.app.state, "user_service", None)
    if not svc:
        raise HTTPException(status_code=500, detail="user_service not initialized on app.state")
    return svc


def get_db(request: Request):
    """Get database connection pool from app.state."""
    db = getattr(request.app.state, "db", None)
    if not db:
        raise HTTPException(status_code=500, detail="db not initialized on app.state")
    return db


# -------------------------
# Role Authorization
# -------------------------
def require_role(request: Request, user: dict, required_role: str) -> dict:
    """
    Check if user has the required role.
    Returns user context if authorized, raises HTTPException if not.
    """
    if not user or not user.get("email"):
        raise HTTPException(status_code=401, detail="Unauthorized")

    user_service = get_user_service(request)
    context = user_service.get_user_context(user["email"])

    if not context:
        raise HTTPException(status_code=403, detail="User context not found")

    user_role = (context.get("role") or "").lower()
    if user_role != required_role.lower():
        raise HTTPException(
            status_code=403,
            detail=f"Forbidden – Only {required_role}s can perform this action"
        )

    return context


# -------------------------
# JWT Authentication
# -------------------------

def get_current_user(creds: HTTPAuthorizationCredentials = Depends(security)):
    if not creds or creds.scheme.lower() != "bearer":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")

    try:
        payload = jwt.decode(
            creds.credentials,
            SECRET_KEY,
            algorithms=[JWT_ALGORITHM],
            audience=JWT_AUDIENCE,
            issuer=JWT_ISSUER,
            options={"require": ["exp", "iat", "aud", "iss"]},
            leeway=300,
        )

        client_id = payload.get("client_id")
        facility_id = payload.get("facility_id")

        # Normalize types coming from JWT
        try:
            client_id = int(client_id) if client_id is not None else None
        except Exception:
            client_id = None

        try:
            facility_id = int(facility_id) if facility_id is not None else None
        except Exception:
            # facility_id may legitimately be None or string codes in your system
            pass

        return {
            "user_id": payload.get("user_id"),
            "client_id": client_id,
            "facility_id": facility_id,
            "email": payload.get("email"),
            "role": payload.get("role"),
        }

    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
