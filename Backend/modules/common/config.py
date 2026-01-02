import os
import datetime as dt
from pathlib import Path
from dotenv import load_dotenv

ENV_PATH = Path(__file__).resolve().parents[2] / ".env"
load_dotenv(dotenv_path=ENV_PATH)

UTC = dt.timezone.utc

def utcnow() -> dt.datetime:
    return dt.datetime.now(UTC)

SECRET_KEY = os.getenv("SECRET_KEY", "super_secret_cookie_key_123")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
JWT_ISSUER = os.getenv("JWT_ISSUER", "rxmass")
JWT_AUDIENCE = os.getenv("JWT_AUDIENCE", "rxmass-users")
