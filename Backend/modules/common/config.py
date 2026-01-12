"""
Centralized Configuration Module

All environment variables should be imported from this module.
Other files should NOT use os.getenv() directly.

Usage:
    from Backend.modules.common.config import SECRET_KEY, JWT_ALGORITHM, ...
"""

import os
import logging
import datetime as dt
from pathlib import Path
from dotenv import load_dotenv

# Load .env file (Backend/.env)
ENV_PATH = Path(__file__).resolve().parents[2] / ".env"
load_dotenv(dotenv_path=ENV_PATH)

logger = logging.getLogger(__name__)

# =============================================================================
# Environment Mode
# =============================================================================
# Set to "production" in production environment
ENV_MODE = os.getenv("ENV_MODE", "development").lower()
IS_PRODUCTION = ENV_MODE == "production"

# =============================================================================
# Timezone Utilities
# =============================================================================
UTC = dt.timezone.utc

def utcnow() -> dt.datetime:
    """Return current UTC time (timezone-aware)"""
    return dt.datetime.now(UTC)

# =============================================================================
# Security - JWT & Authentication
# =============================================================================
SECRET_KEY = os.getenv("SECRET_KEY")
if not SECRET_KEY:
    raise RuntimeError("SECRET_KEY environment variable is required")

JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
JWT_ISSUER = os.getenv("JWT_ISSUER", "rxmass")
JWT_AUDIENCE = os.getenv("JWT_AUDIENCE", "rxmass-users")

# =============================================================================
# Cookie Settings
# =============================================================================
# Set to "true" in production (HTTPS), "false" for local development (HTTP)
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"

# Production warning: COOKIE_SECURE should be true
if IS_PRODUCTION and not COOKIE_SECURE:
    logger.warning(
        "SECURITY WARNING: COOKIE_SECURE=false in production! "
        "Cookies will be sent over HTTP. Set COOKIE_SECURE=true for HTTPS."
    )

# =============================================================================
# CORS & Frontend Settings
# =============================================================================
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000")  # Used for email links (password reset, etc.)

# =============================================================================
# Database - Sync (psycopg2) - used by auth/user services
# =============================================================================
DB_HOST = os.getenv("DB_HOST", "localhost")
DB_PORT = os.getenv("DB_PORT", "5432")
DB_NAME = os.getenv("DB_NAME", "RxAlembic")
DB_USER = os.getenv("DB_USER", "postgres")
DB_PASSWORD = os.getenv("DB_PASSWORD")
DB_SEARCH_PATH = os.getenv("DB_SEARCH_PATH", "common, asset, legacy, public")

if not DB_PASSWORD:
    if IS_PRODUCTION:
        raise RuntimeError("DB_PASSWORD environment variable is required in production")
    else:
        logger.warning("DB_PASSWORD not set - using empty password (development only)")
        DB_PASSWORD = ""

# =============================================================================
# Database - Async (asyncpg) - used by licensing/asset services
# =============================================================================
ASSET_DB_HOST = os.getenv("ASSET_DB_HOST", "localhost")
ASSET_DB_PORT = os.getenv("ASSET_DB_PORT", "5432")
ASSET_DB_NAME = os.getenv("ASSET_DB_NAME", "RxAlembic")
ASSET_DB_USER = os.getenv("ASSET_DB_USER", "postgres")
ASSET_DB_PASSWORD = os.getenv("ASSET_DB_PASSWORD")

if not ASSET_DB_PASSWORD:
    if IS_PRODUCTION:
        raise RuntimeError("ASSET_DB_PASSWORD environment variable is required in production")
    else:
        logger.warning("ASSET_DB_PASSWORD not set - using empty password (development only)")
        ASSET_DB_PASSWORD = ""

ASSET_DB_SCHEMAS = [s.strip() for s in os.getenv("ASSET_DB_SCHEMAS", "").split(",") if s.strip()]

# =============================================================================
# Email / SMTP Settings
# =============================================================================
SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD")
SMTP_USE_TLS = os.getenv("SMTP_USE_TLS", "true").lower() == "true"

# =============================================================================
# MFA Settings
# =============================================================================
MFA_ISSUER = os.getenv("MFA_ISSUER", "RxAdmin")

# =============================================================================
# Password Reset Settings
# =============================================================================
RESET_TOKEN_TTL_MIN = int(os.getenv("RESET_TOKEN_TTL_MIN", "30"))  # Token expires after N minutes
RESET_REQ_LIMIT_COUNT = int(os.getenv("RESET_REQ_LIMIT_COUNT", "3"))  # Max requests per window
RESET_REQ_LIMIT_WINDOW_MIN = int(os.getenv("RESET_REQ_LIMIT_WINDOW_MIN", "15"))  # Window in minutes
