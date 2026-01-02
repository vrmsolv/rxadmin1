# Backend/fastapi_main.py
import os
import jwt
from dotenv import load_dotenv
from pathlib import Path

from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.middleware.cors import CORSMiddleware

from Backend.async_db import AsyncDatabase
from Backend.modules.licensing.license_service import LicenseService
from Backend.modules.licensing.routes.license_api_fastapi import router as licensing_router

from Backend.db.sync_db_fastapi import Database
from Backend.services.user_service_fastapi import UserService

from Backend.modules.common.routes.auth_api_fastapi import router as auth_router
from Backend.modules.common.routes.mfa_api_fastapi import router as mfa_router

ENV_PATH = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=ENV_PATH)

SECRET_KEY = os.getenv("SECRET_KEY", "super_secret_cookie_key_123")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")

security = HTTPBearer(auto_error=False)

def get_current_user(
    creds: HTTPAuthorizationCredentials = Depends(security),
):
    if not creds or creds.scheme.lower() != "bearer":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")

    token = creds.credentials
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[JWT_ALGORITHM])
        return {
            "user_id": payload.get("user_id"),
            "client_id": payload.get("client_id"),
            "facility_id": payload.get("facility_id"),
            "email": payload.get("email"),
            "role": payload.get("role"),
        }
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")


# ✅ Create app FIRST
app = FastAPI(title="Backend API", version="0.1.0")

# CORS middleware 
# Use environment variables instead of hardcoding during final testing and before production
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS, # Change based on your production/staging domain
    allow_origin_regex=r"https://.*\.app\.github\.dev", # Pattern matching for dynamic subdomains 
    allow_credentials=True, # Permits cookies/auth headers in cross-origin requests
    allow_methods=["*"], # Allows all HTTP methods (GET, POST, PUT, DELETE, etc.)
    allow_headers=["*"], # Allows any request headers
)

@app.on_event("startup")
async def startup():
    async_db = AsyncDatabase()
    await async_db.init_db()

    license_service = LicenseService(async_db, db_name="asset_db")

    # sync DB for auth/mfa service (psycopg2)
    db = Database()
    user_service = UserService(db)

    app.state.async_db = async_db
    app.state.license_service = license_service
    app.state.db = db
    app.state.user_service = user_service


# ✅ Include routers AFTER app exists
app.include_router(licensing_router, prefix="/api", tags=["Licensing"])
app.include_router(auth_router, prefix="/api", tags=["Auth"])

# IMPORTANT:
# your mfa router already has prefix="/api/mfa"
# so include_router WITHOUT prefix
app.include_router(mfa_router)
