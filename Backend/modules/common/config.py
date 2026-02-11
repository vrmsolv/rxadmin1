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
# JWT Session Settings
# =============================================================================
JWT_EXPIRY_HOURS = int(os.getenv("JWT_EXPIRY_HOURS", "2"))  # Token expiry in hours (shorter for security, user can refresh)

# =============================================================================
# Cookie Settings
# =============================================================================
# HttpOnly Cookie Authentication Security:
#
# We use HttpOnly cookies for JWT storage instead of localStorage because:
# - XSS Protection: JavaScript cannot access HttpOnly cookies
# - Auto-sent: Browser handles cookie transmission automatically
# - Session cookies: Clear when browser closes (healthcare/HIPAA compliance)
#
# Cookie Attributes:
# ┌─────────────┬─────────────┬────────────────────────────────────────────────┐
# │ Attribute   │ Value       │ Purpose                                        │
# ├─────────────┼─────────────┼────────────────────────────────────────────────┤
# │ HttpOnly    │ true        │ JS can't read cookie (XSS protection)          │
# │ Secure      │ env var     │ Only send over HTTPS (MITM protection)         │
# │ SameSite    │ lax         │ CSRF protection (blocks cross-site POST)       │
# │ Path        │ /           │ Cookie sent for all paths                      │
# └─────────────┴─────────────┴────────────────────────────────────────────────┘
#
# SameSite Options (why we chose "lax"):
# - "strict": Maximum CSRF protection, but breaks external links (bad UX)
# - "lax": Good CSRF protection + allows navigation from links (recommended)
# - "none": No CSRF protection (dangerous, requires Secure=true)
#
# With SameSite=lax:
# - Cross-site POST/PUT/DELETE requests: Cookie NOT sent (CSRF protected)
# - Cross-site GET via link click: Cookie sent (good UX for email links)
# - Same-site requests: Cookie always sent (normal operation)

# Secure flag: Set to "true" in production (HTTPS), "false" for local dev (HTTP)
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"

# SameSite: Fixed to "lax" - best balance of security and UX for web apps
# Not configurable because there's no valid reason to change it:
# - "strict" breaks email links and bookmarks
# - "none" is insecure
COOKIE_SAMESITE = "lax"

# Cookie domain: Set for production to enable cross-subdomain cookie sharing
# Examples:
#   - Not set (default): Cookie only sent to exact domain
#   - ".massrx.com": Cookie shared across app.massrx.com, api.massrx.com, etc.
#
# IMPORTANT: For production with subdomains, set COOKIE_DOMAIN=".yourdomain.com"
# The leading dot allows subdomains to share the cookie.
# Leave unset for local development (localhost).
COOKIE_DOMAIN = os.getenv("COOKIE_DOMAIN") or None  # None = browser default (exact domain only)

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
RESET_REQ_LIMIT_WINDOW_MIN = int(os.getenv("RESET_REQ_LIMIT_WINDOW_MIN", "30"))  # Window in minutes

# =============================================================================
# Password Expiration Settings
# =============================================================================
# Password expiration policy (similar to AWS Cognito):
# - Passwords expire after X days (default: 90)
# - LDAP users are exempt (their passwords are managed by hospital)
# - Users warned at 14, 7, 3 days before expiration
PASSWORD_EXPIRES_DAYS = int(os.getenv("PASSWORD_EXPIRES_DAYS", "90"))
PASSWORD_WARNING_DAYS = [14, 7, 3]  # Days before expiry to show warning
PASSWORD_CHANGE_TOKEN_TTL_MIN = int(os.getenv("PASSWORD_CHANGE_TOKEN_TTL_MIN", "30"))  # Token for expired password change
PASSWORD_HISTORY_COUNT = int(os.getenv("PASSWORD_HISTORY_COUNT", "5"))  # Prevent reusing last N passwords

# =============================================================================
# Account Lockout Settings
# =============================================================================
# Progressive lockout after failed login attempts:
# - First lock (LOCKOUT_THRESHOLD failures): LOCKOUT_FIRST_DURATION_MIN
# - Second lock (LOCKOUT_THRESHOLD * 2 failures): LOCKOUT_SECOND_DURATION_MIN
# - Third+ lock (LOCKOUT_THRESHOLD * 3+ failures): LOCKOUT_THIRD_DURATION_MIN
LOCKOUT_THRESHOLD = int(os.getenv("LOCKOUT_THRESHOLD", "5"))  # Failed attempts before first lock
LOCKOUT_FIRST_DURATION_MIN = int(os.getenv("LOCKOUT_FIRST_DURATION_MIN", "60"))  # First lockout: 60 min (1 hour)
LOCKOUT_SECOND_DURATION_MIN = int(os.getenv("LOCKOUT_SECOND_DURATION_MIN", "1440"))  # Second lockout: 1440 min (24 hours)
LOCKOUT_THIRD_DURATION_MIN = int(os.getenv("LOCKOUT_THIRD_DURATION_MIN", "1440"))  # Third+ lockout: 1440 min (24 hours)

# =============================================================================
# Validation Limits (must match frontend validation.ts)
# =============================================================================
EMAIL_MIN_LENGTH = 5
EMAIL_MAX_LENGTH = 254
EMAIL_LOCAL_MAX_LENGTH = 64
PASSWORD_MIN_LENGTH = 8
PASSWORD_MAX_LENGTH = 64  # bcrypt uses first 72 bytes, 64 chars is safe
CLIENT_ID_MIN_LENGTH = 2
CLIENT_ID_MAX_LENGTH = 50
CLIENT_NAME_MIN_LENGTH = 2
CLIENT_NAME_MAX_LENGTH = 100
OTP_MIN_LENGTH = 6
OTP_MAX_LENGTH = 8

# =============================================================================
# OAuth2 / OIDC Settings
# =============================================================================
# Generic OIDC provider configuration loaded from env vars.
# See Backend/services/oidc_config_loader.py for full documentation.
#
# Per-provider env vars (N = 1, 2, 3, ...):
#   OIDC_PROVIDER_{N}_ID              — Unique provider identifier
#   OIDC_PROVIDER_{N}_CLIENT_ID       — OIDC client ID from the provider
#   OIDC_PROVIDER_{N}_CLIENT_SECRET   — OIDC client secret
#   OIDC_PROVIDER_{N}_DISCOVERY_URL   — /.well-known/openid-configuration URL
#   OIDC_PROVIDER_{N}_TENANT_CLIENT_ID — Maps to common.clients.client_id
#   OIDC_PROVIDER_{N}_DISPLAY_NAME    — Button label on login page
#
OAUTH2_REDIRECT_URI = os.getenv("OAUTH2_REDIRECT_URI", "")
