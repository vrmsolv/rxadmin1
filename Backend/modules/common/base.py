# routes/base.py
# modules/common/base.py
import traceback
import tornado.web
import jwt as pyjwt

# go up: common -> modules -> RxAlembic
from ...core import UserService, AssetService, SECRET_KEY, JWT_ALGORITHM


class BaseApiHandler(tornado.web.RequestHandler):
    def set_default_headers(self):
        origin = self.request.headers.get("Origin", "")
        
        # Allow any localhost origin (development)
        if origin.startswith("http://localhost:") or origin.startswith("http://127.0.0.1:"):
            self.set_header("Access-Control-Allow-Origin", origin)
        # For production, specify your actual domain
        # elif origin == "https://yourdomain.com":
        #     self.set_header("Access-Control-Allow-Origin", origin)
        
        self.set_header("Access-Control-Allow-Credentials", "true")
        self.set_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.set_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")

    def options(self, *args, **kwargs):
        # Handle preflight requests
        self.set_status(204)
        self.finish()

    def initialize(self, **kwargs):
        self.db = getattr(self.application, "db", None)
        self.user_service = (
            kwargs.get("user_service")
            or getattr(self.application, "user_service", None)
            or (UserService(self.db) if self.db else None)
        )
        self.asset_service = (
            kwargs.get("asset_service")
            or getattr(self.application, "asset_service", None)
            or (AssetService(self.db) if self.db else None)
        )
        self.config_service = (
            kwargs.get("config_service")
            or getattr(self.application, "config_service", None)
        )

    def write_error(self, status_code, **kwargs):
        self.set_header("Content-Type", "application/json")
        tb = "".join(traceback.format_exception(*kwargs["exc_info"])) if kwargs.get("exc_info") else ""
        self.finish({"status_code": status_code, "error": self._reason, "traceback": tb})

    def _looks_like_jwt(self, s: str) -> bool:
        # must look like header.payload.signature (two dots)
        return isinstance(s, str) and s.count(".") == 2 and all(part for part in s.split("."))

    def get_current_user(self):
        # 1) Try Authorization header
        token = None
        auth_header = self.request.headers.get("Authorization", "")
        if auth_header.lower().startswith("bearer "):
            candidate = auth_header.split(" ", 1)[1].strip()
            if self._looks_like_jwt(candidate):
                token = candidate

        # 2) Fallback to secure cookie if header missing/garbage
        if not token:
            tok_cookie = self.get_secure_cookie("token")
            if tok_cookie:
                candidate = tok_cookie.decode()
                if self._looks_like_jwt(candidate):
                    token = candidate

        if not token or not self.user_service:
            return None

        # IMPORTANT: use the service’s verify (has leeway + required claims)
        try:
            payload = self.user_service.verify_jwt(token)
            return {
                "email": payload.get("email") or payload.get("sub"),
                "client_id": payload.get("client_id"),
                "role": payload.get("role"),
                "token": token,
            }
        except Exception as e:
            print("JWT decode failed:", e)

            # If the header was bad, try cookie one last time as a recovery path
            try:
                tok_cookie = self.get_secure_cookie("token")
                if tok_cookie:
                    fallback = tok_cookie.decode()
                    payload = self.user_service.verify_jwt(fallback)
                    return {
                        "email": payload.get("email") or payload.get("sub"),
                        "client_id": payload.get("client_id"),
                        "role": payload.get("role"),
                        "token": fallback,
                    }
            except Exception as e2:
                print("Cookie JWT decode failed:", e2)

            return None
 
    async def get_user_context(self, email):
        conn = self.application.db.get_connection()
        try:
            with conn.cursor() as cur:
                # role + client_id (email match is case-insensitive)
                cur.execute("""
                    SELECT u.email,
                        COALESCE(r.role_name, 'Technician') AS role_name,
                        u.client_id
                    FROM common.users u
                    LEFT JOIN asset.user_roles ur ON ur.user_id = u.user_id
                    LEFT JOIN asset.roles r       ON r.role_id  = ur.role_id
                    WHERE LOWER(u.email) = LOWER(%s)
                    ORDER BY CASE COALESCE(r.role_name, 'Technician')
                            WHEN 'Director'   THEN 3
                            WHEN 'Manager'    THEN 2
                            WHEN 'Technician' THEN 1
                            ELSE 0 END DESC
                    LIMIT 1
                """, (email,))
                row = cur.fetchone()
                if not row:
                    print("get_user_context: no user row for", email)
                    return None

                email_, role_name, client_id = row
                role = (role_name or "Technician").lower()

                context = {
                    "email": email_,
                    "role": role,
                    "client_id": client_id,
                    "manager_facilities": [],
                    "can_transfer": False,
                    "can_archive": False,
                    "can_asset_add": False,
                    "can_asset_approve": False,
                }

                if role == "manager":
                    # manager-specific facility permissions
                    cur.execute("""
                        SELECT facility_id,
                            COALESCE(can_transfer, false),
                            COALESCE(can_archive, false),
                            COALESCE(can_asset_add, false),
                            COALESCE(can_asset_approve, false)
                        FROM legacy.manager_facilities
                        WHERE LOWER(email) = LOWER(%s)
                    """, (email,))
                    rows = cur.fetchall() or []
                    print("get_user_context manager rows:", rows)
                    
                    context["manager_facilities"] = [r[0] for r in rows if r[0] is not None]
                    context["can_transfer"]       = any(r[1] for r in rows)
                    context["can_archive"]        = any(r[2] for r in rows)
                    context["can_asset_add"]      = any(r[3] for r in rows)
                    context["can_asset_approve"]  = any(r[4] for r in rows)

                elif role in ("director", "admin"):
                    # directors/admins get global permissions
                    context["can_transfer"] = True
                    context["can_archive"] = True
                    context["can_asset_add"] = True
                    context["can_asset_approve"] = True

                print("USER CONTEXT:", context)
                return context
        finally:
            self.application.db.put_connection(conn)


