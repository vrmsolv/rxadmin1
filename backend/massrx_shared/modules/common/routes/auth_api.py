import json
import tornado.web
import tornado.escape

# go up: routes -> rxasset -> modules -> RxAlembic
from ...common.base import BaseApiHandler
from ....core import UserService, AssetService


class RegisterHandler(BaseApiHandler):
    async def post(self):
        try:
            data = tornado.escape.json_decode(self.request.body or b"{}")
            email = (data.get("email") or "").strip().lower()
            client_id = data.get("client_id")
            password = data.get("password")

            if not all([email, client_id, password]):
                self.set_status(400)
                self.write({"error": "Missing required fields"})
                return

            result = await self.user_service.register_user(email, client_id, password)
            if result.get("success"):
                self.set_header("Content-Type", "application/json; charset=utf-8")
                self.write({"message": "User registered successfully"})
            else:
                self.set_status(400)
                self.write({"error": result.get("error", "Registration failed")})
        except ValueError:
            self.set_status(400)
            self.write({"error": "Invalid JSON"})


class LoginHandler(BaseApiHandler):
    async def post(self):
        try:
            data = tornado.escape.json_decode(self.request.body or b"{}")
            email = (data.get("email") or "").strip().lower()
            password = data.get("password") or ""

            # 1) Primary auth
            result = await self.user_service.login_user(email, password)
            if not result.get("success"):
                self.set_status(401)
                self.write({"error": "Invalid credentials", "detail": result.get("error")})
                return

            # 2) Decide MFA requirement & enrollment state
            require_mfa = True  # later: from tenant policy

            # fetch BOTH client_id and mfa_enabled once
            conn = self.application.db.get_connection()
            try:
                with conn.cursor() as cursor:
                    cursor.execute("""
                        SELECT client_id, mfa_enabled
                        FROM common.users
                        WHERE lower(email)=%s
                        LIMIT 1
                    """, (email,))
                    row = cursor.fetchone()
                    client_id = row[0] if row else None
                    user_has_mfa = bool(row and row[1])
            finally:
                self.application.db.put_connection(conn)

            if require_mfa:
                self.set_secure_cookie(
                    "pending_user_email",
                    email,
                    expires_days=300/86400,
                    httponly=True,
                    samesite="Lax",
                    secure=(self.request.protocol == "https")
                )
                next_url = "/mfa" if user_has_mfa else "/mfa/enroll"
                self.set_header("Content-Type", "application/json; charset=utf-8")
                self.set_header("Cache-Control", "no-store")
                self.write({"success": True, "mfa_required": True, "next": next_url, "token": result.get("token")})
                return

            # 3) no MFA → issue internal session
            session_res = await self.user_service.issue_internal_session(email, client_id)
            if not session_res.get("success"):
                self.set_status(500)
                self.write({"error": session_res.get("error", "Failed to create session")})
                return

            token = session_res["token"]

            self.clear_cookie("pending_user_email")

            self.set_secure_cookie(
                "token",
                token,
                httponly=True,
                samesite="Lax",
                secure=(self.request.protocol == "https")
            )
            self.set_header("Content-Type", "application/json; charset=utf-8")
            self.set_header("Cache-Control", "no-store")
            self.write({"token": token, "message": "Login successful", "redirect": "/modules"})

        except ValueError:
            self.set_status(400)
            self.write({"error": "Invalid JSON"})


class CurrentUserHandler(BaseApiHandler):
    async def get(self):
        user = self.get_current_user()
        if not user:
            self.set_status(401)
            self.write({"error": "Unauthorized"})
            return

        context = await self.get_user_context(user["email"])
        if not context:
            self.set_status(403)
            self.write({"error": "User context not found"})
            return

        self.write({
            "email": user["email"],
            "client_id": context["client_id"],
            "role": context["role"]
        })


class AssignFacilityHandler(BaseApiHandler):
    async def post(self):
        user = self.get_current_user()
        if not user:
            self.set_status(401); self.write({"error": "Unauthorized"}); return

        context = await self.get_user_context(user["email"])
        if context.get("role") != "director":
            self.set_status(403); self.write({"error": "Forbidden – Only directors can assign facilities"}); return

        try:
            data = tornado.escape.json_decode(self.request.body or b"{}")
            email = (data.get("email") or "").strip().lower()
            facility_id = data.get("facility_id")

            can_transfer      = bool(data.get("can_transfer", False))
            can_archive       = bool(data.get("can_archive", False))
            can_asset_add     = bool(data.get("can_asset_add", False))
            can_asset_approve = bool(data.get("can_asset_approve", False))

            if not email or not facility_id:
                self.set_status(400); self.write({"error": "Missing manager email or facility_id"}); return

            conn = self.application.db.get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute("""
                        INSERT INTO manager_facilities (
                            email, facility_id, can_transfer, can_archive, can_asset_add, can_asset_approve
                        ) VALUES (%s, %s, %s, %s, %s, %s)
                        ON CONFLICT (email, facility_id) DO UPDATE
                        SET can_transfer      = EXCLUDED.can_transfer,
                            can_archive       = EXCLUDED.can_archive,
                            can_asset_add     = EXCLUDED.can_asset_add,
                            can_asset_approve = EXCLUDED.can_asset_approve
                    """, (email, facility_id, can_transfer, can_archive, can_asset_add, can_asset_approve))
                    conn.commit()
                    self.write({
                        "message": f"Facility '{facility_id}' access updated for manager '{email}'.",
                        "flags": {
                            "can_transfer": can_transfer,
                            "can_archive": can_archive,
                            "can_asset_add": can_asset_add,
                            "can_asset_approve": can_asset_approve,
                        }
                    })
            finally:
                self.application.db.put_connection(conn)

        except Exception:
            import traceback; traceback.print_exc()
            self.set_status(500); self.write({"error": "Internal server error"})


class RemoveFacilityHandler(BaseApiHandler):
    async def post(self):
        user = self.get_current_user()
        if not user:
            self.set_status(401)
            self.write({"error": "Unauthorized"})
            return

        context = await self.get_user_context(user["email"])
        if context.get("role") != "director":
            self.set_status(403)
            self.write({"error": "Forbidden – Only directors can remove facilities"})
            return

        try:
            data = tornado.escape.json_decode(self.request.body or b"{}")
            email = (data.get("email") or "").strip().lower()
            facility_id = data.get("facility_id")

            if not email or not facility_id:
                self.set_status(400)
                self.write({"error": "Missing email or facility_id"})
                return

            conn = self.application.db.get_connection()
            try:
                with conn.cursor() as cur:
                    cur.execute(
                        "DELETE FROM manager_facilities WHERE email = %s AND facility_id = %s",
                        (email, facility_id),
                    )
                    conn.commit()
                    self.write({"message": f"Facility '{facility_id}' removed from manager '{email}' successfully."})
            finally:
                self.application.db.put_connection(conn)

        except Exception:
            import traceback
            traceback.print_exc()
            self.set_status(500)
            self.write({"error": "Internal server error"})


class ResetPasswordPageHandler(BaseApiHandler):
    """
    GET /reset-password?token=...

    Just renders the HTML page with the token embedded.
    This matches the URL used by request_password_reset() in core.py.
    """
    def get(self):
        token = self.get_query_argument("token", None)
        if not token:
            self.set_status(400)
            self.write("Missing token")
            return
        self.render("reset_password.html", token_json=json.dumps(token))


class CompleteSetupHandler(tornado.web.RequestHandler):
    """
    Existing "complete setup" flow (for first time account setup).
    Separate from forgot-password.
    """
    def initialize(self, user_service=None, asset_service=None, **kwargs):
        self.user_service = (
            user_service
            or getattr(self.application, "user_service", None)
            or UserService(self.application.db)
        )
        self.asset_service = asset_service or getattr(self.application, "asset_service", None)

    async def post(self):
        data = {}
        try:
            data = tornado.escape.json_decode(self.request.body or b"{}")
        except Exception:
            pass

        token = (
            (data.get("token") if isinstance(data, dict) else None)
            or self.get_body_argument("token", None)
            or self.get_query_argument("token", None)
        )
        new_password = (data.get("password") or "").strip() if isinstance(data, dict) else ""

        if not token or not new_password:
            self.set_status(400)
            self.write({"success": False, "error": "Missing token/password"})
            return

        result = await self.user_service.complete_setup(token, new_password)
        if not result.get("success"):
            self.set_status(400)
        self.write(result)


# ========= NEW: Forgot password page + APIs =========

class ForgotPasswordPageHandler(tornado.web.RequestHandler):
    def get(self):
        # Simple page with a form to submit email
        self.render("forgot_password.html")


class ForgotPasswordApiHandler(tornado.web.RequestHandler):
    def initialize(self, user_service=None, **kwargs):
        self.user_service = user_service or getattr(self.application, "user_service", None)

    async def post(self):
        try:
            data = json.loads(self.request.body or b"{}")
        except Exception:
            self.set_status(400)
            return self.write({"ok": False, "message": "Invalid JSON."})

        email = (data.get("email") or "").strip().lower()
        if not email:
            self.set_status(400)
            return self.write({"ok": False, "message": "Email is required."})

        base_url = f"{self.request.protocol}://{self.request.host}"

        try:
            # request_password_reset is sync in core.py; that's fine to call directly
            res = self.user_service.request_password_reset(email=email, base_url=base_url)
        except Exception:
            # don’t leak details
            self.set_status(500)
            return self.write({"ok": False, "message": "Server error."})

        # map statuses to HTTP codes
        if res.get("found") is False:
            self.set_status(404)
        elif res.get("ok") is False:
            # Only possible case here is rate-limit
            self.set_status(429)
        else:
            self.set_status(200)

        self.write(res)


class ResetPasswordApiHandler(tornado.web.RequestHandler):
    def initialize(self, user_service=None, **kwargs):
        self.user_service = user_service or getattr(self.application, "user_service", None)

    async def post(self):
        try:
            data = json.loads(self.request.body or b"{}")
        except Exception:
            self.set_status(400)
            return self.write({"ok": False, "message": "Invalid JSON."})

        token = (data.get("token") or "").strip()
        password = (data.get("password") or "").strip()

        res = self.user_service.reset_password(token, password)
        if not res.get("ok"):
            self.set_status(400)
        else:
            self.set_status(200)
        self.write(res)


def get_auth_routes(user_service, asset_service):
    common_args = dict(user_service=user_service, asset_service=asset_service)
    return [
        (r"/api/register", RegisterHandler, common_args),
        (r"/api/login", LoginHandler, common_args),
        (r"/api/assign_facility", AssignFacilityHandler, common_args),
        (r"/api/current_user", CurrentUserHandler, common_args),
        (r"/api/complete_setup", CompleteSetupHandler, common_args),

        # Forgot-password + reset flows
        (r"/forgot-password", ForgotPasswordPageHandler),  # page (GET)
        (r"/reset-password", ResetPasswordPageHandler, common_args),  # page (GET)
        (r"/api/auth/forgot-password", ForgotPasswordApiHandler, dict(user_service=user_service)),
        (r"/api/auth/reset-password", ResetPasswordApiHandler, dict(user_service=user_service)),

        (r"/api/remove_facility", RemoveFacilityHandler, common_args),
        (r"/api/me", CurrentUserHandler, common_args),  # alias
    ]
