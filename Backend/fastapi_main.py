# Backend/fastapi_main.py
"""
Main FastAPI Application

All configuration imported from centralized config module.
Authentication dependency: use Backend.modules.common.auth.deps.get_current_user
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from Backend.modules.common.config import CORS_ORIGINS

from Backend.async_db import AsyncDatabase
from Backend.modules.licensing.license_service import LicenseService
from Backend.modules.licensing.routes.license_api_fastapi import router as licensing_router

from Backend.db.sync_db_fastapi import Database
from Backend.services.user_service_fastapi import UserService

from Backend.modules.common.routes.auth_api_fastapi import router as auth_router
from Backend.modules.common.routes.mfa_api_fastapi import router as mfa_router
from Backend.modules.common.routes.oauth2_api_fastapi import router as oauth2_router
from Backend.modules.common.routes.admin_api_fastapi import router as admin_router

from Backend.services.oidc_service import OidcService
from Backend.services.oidc_config_loader import load_providers_from_env


# Create app
app = FastAPI(title="Backend API", version="0.1.0")

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=r"https://.*\.app\.github\.dev",  # Pattern matching for dynamic subdomains
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
async def startup():
    async_db = AsyncDatabase()
    await async_db.init_db()

    license_service = LicenseService(async_db, db_name="asset_db")

    # sync DB for auth/mfa service (psycopg2)
    db = Database()
    user_service = UserService(db)

    # OIDC/OAuth2 service + provider configs
    oidc_service = OidcService()
    oidc_providers = await load_providers_from_env()

    app.state.async_db = async_db
    app.state.license_service = license_service
    app.state.db = db
    app.state.user_service = user_service
    app.state.oidc_service = oidc_service
    app.state.oidc_providers = oidc_providers


@app.get("/health")
async def health_check():
    """
    Health check endpoint
    """
    return {"status": "ok"}


# Include routers AFTER app exists (all use /core-api/v1 prefix)
app.include_router(auth_router, prefix="/core-api/v1", tags=["Auth"])
app.include_router(mfa_router, prefix="/core-api/v1", tags=["MFA"])
app.include_router(oauth2_router, prefix="/core-api/v1", tags=["OAuth2"])
app.include_router(admin_router, prefix="/core-api/v1", tags=["Admin"])
app.include_router(licensing_router, prefix="/core-api/v1", tags=["Licensing"])
