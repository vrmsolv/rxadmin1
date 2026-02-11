# Backend/modules/common/auth/deps.py
"""
Authentication Dependencies for FastAPI

Provides:
- get_current_user: JWT authentication dependency for protected routes
- get_user_service: Helper to get user service from app.state
- get_db: Helper to get database connection pool from app.state

All config imported from centralized config module.

Authentication Strategy:
- Primary: HttpOnly cookie named "token" (browser clients)
- Fallback: Authorization Bearer header (API clients, mobile apps)
"""

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from typing import Optional

from Backend.modules.common.config import (
    SECRET_KEY, JWT_ALGORITHM, JWT_ISSUER, JWT_AUDIENCE
)

# HTTPBearer for fallback Authorization header support (API clients)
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
    required = required_role.lower()

    # superadmin has access to all role-gated endpoints
    allowed = user_role == required or user_role == "superadmin"
    if not allowed:
        raise HTTPException(
            status_code=403,
            detail=f"Forbidden – Only {required_role}s can perform this action"
        )

    return context


# -------------------------
# JWT Authentication
# -------------------------

def _extract_token(request: Request, creds: Optional[HTTPAuthorizationCredentials]) -> Optional[str]:
    """
    Extract JWT token from request.

    Priority:
    1. HttpOnly cookie named "token" (browser clients)
    2. Authorization Bearer header (API clients, mobile apps)

    Returns None if no token found.
    """
    # 1. Try cookie first (browser clients)
    cookie_token = request.cookies.get("token")
    if cookie_token:
        return cookie_token

    # 2. Fallback to Authorization header (API clients)
    if creds and creds.scheme.lower() == "bearer":
        return creds.credentials

    return None


def get_current_user(
    request: Request,
    creds: HTTPAuthorizationCredentials = Depends(security)
):
    """
    Authenticate user from JWT token.

    Token can come from:
    - HttpOnly cookie "token" (browser clients - primary)
    - Authorization: Bearer header (API clients - fallback)

    Returns user dict with: user_id, client_id, facility_id, email, role
    """
    token = _extract_token(request, creds)

    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")

    try:
        payload = jwt.decode(
            token,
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
            "tenant_id": client_id,  # Alias for AWS multi-tenancy
            "facility_id": facility_id,
            "email": payload.get("email"),
            "role": payload.get("role"),
            "auth_method": payload.get("auth_method", "local"),
            "sso_provider": payload.get("sso_provider"),
            "exp": payload.get("exp"),  # JWT expiry (Unix timestamp in seconds)
        }

    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")


async def get_current_user_optional(
    request: Request,
    creds: HTTPAuthorizationCredentials = Depends(security)
) -> Optional[dict]:
    """
    Like get_current_user, but returns None instead of raising 401 if not authenticated.

    Useful for endpoints that can work with or without authentication.
    """
    token = _extract_token(request, creds)

    if not token:
        return None

    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[JWT_ALGORITHM],
            audience=JWT_AUDIENCE,
            issuer=JWT_ISSUER,
            options={"require": ["exp", "iat", "aud", "iss"]},
            leeway=300,
        )

        client_id = payload.get("client_id")
        facility_id = payload.get("facility_id")

        try:
            client_id = int(client_id) if client_id is not None else None
        except Exception:
            client_id = None

        try:
            facility_id = int(facility_id) if facility_id is not None else None
        except Exception:
            pass

        return {
            "user_id": payload.get("user_id"),
            "client_id": client_id,
            "tenant_id": client_id,
            "facility_id": facility_id,
            "email": payload.get("email"),
            "role": payload.get("role"),
            "auth_method": payload.get("auth_method", "local"),
            "sso_provider": payload.get("sso_provider"),
            "exp": payload.get("exp"),
        }

    except Exception:
        return None
