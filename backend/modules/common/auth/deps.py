# Backend/modules/common/auth/deps.py
import os
from pathlib import Path
from dotenv import load_dotenv

# deps.py is at: Backend/modules/common/auth/deps.py
# Backend/.env is 3 levels up from auth/
ENV_PATH = Path(__file__).resolve().parents[3] / ".env"
load_dotenv(dotenv_path=ENV_PATH)

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

SECRET_KEY = os.getenv("SECRET_KEY", "super_secret_cookie_key_123")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
JWT_ISSUER = os.getenv("JWT_ISSUER", "rxmass")
JWT_AUDIENCE = os.getenv("JWT_AUDIENCE", "rxmass-users")

security = HTTPBearer(auto_error=False)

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
            options={"require": ["exp", "iat"]},
            leeway=300,
        )

        client_id = payload.get("client_id")
        facility_id = payload.get("facility_id")

        # ✅ normalize types coming from JWT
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
