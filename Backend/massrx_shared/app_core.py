# app_core.py
import logging
import traceback
import tornado.web
import tornado.ioloop
import psycopg2
from tornado.web import authenticated

from .core import UserService, AssetService, ConfigService
from .core import STATIC_ROOT  # we still need this for static route building

class BaseHandler(tornado.web.RequestHandler):
    def write_error(self, status_code, **kwargs):
        self.set_header('Content-Type', 'application/json')
        error_trace = traceback.format_exc()
        self.finish({
            "status_code": status_code,
            "error": self._reason,
            "traceback": error_trace
        })

    def initialize(self):
        # expose sync DB pool to handlers
        self.db = self.application.db

    def get_current_user(self):
        # 1) Try Authorization header (Bearer)
        auth = (self.request.headers.get("Authorization") or "").strip()
        token = None
        if auth.lower().startswith("bearer "):
            token = auth.split(" ", 1)[1].strip()

        # 2) Fallback to signed secure cookie
        if not token:
            raw = self.get_secure_cookie("token")
            if raw:
                try:
                    token = raw.decode()
                except Exception:
                    token = None

        if not token:
            return None

        # 3) Decode JWT using the shared UserService.verify_jwt
        try:
            payload = self.application.user_service.verify_jwt(token)
            return {
                "email": payload.get("email") or payload.get("sub"),
                "client_id": payload.get("client_id"),
                "role": payload.get("role"),
            }
        except Exception as e:
            logging.warning("JWT verify failed: %s", e)
            return None

    async def get_user_context(self, email):
        service = UserService(self.db)
        return await tornado.ioloop.IOLoop.current().run_in_executor(
            None, service.get_user_context, email
        )


# ---------- Page Handlers that are “core app / RxAssets UI” ----------

class LoginPageHandler(BaseHandler):
    def get(self):
        self.render("login.html")


class RegisterPageHandler(BaseHandler):
    def get(self):
        self.render("register.html")


class DashboardPageHandler(BaseHandler):
    async def get(self):
        user = self.get_current_user()
        if not user:
            self.redirect("/")
            return
        self.render("dashboard.html", user=user)


class AddAssetPageHandler(BaseHandler):
    async def get(self):
        if not self.get_current_user():
            self.redirect("/")
            return
        self.render("add_asset.html")


class ViewAssetsPageHandler(BaseHandler):
    async def get(self):
        if not self.get_current_user():
            self.redirect("/")
            return
        self.render("view_assets.html")


class CreateWorkOrderPageHandler(BaseHandler):
    async def get(self):
        if not self.get_current_user():
            self.redirect("/")
            return
        self.render("create_work_order.html")


class ViewWorkOrdersPageHandler(BaseHandler):
    async def get(self):
        if not self.get_current_user():
            self.redirect("/")
            return
        self.render("view_work_orders.html")


class PurchaseHistoryPageHandler(BaseHandler):
    async def get(self):
        if not self.get_current_user():
            self.redirect("/")
            return
        self.render("purchase_history.html")


class AssetHistoryPageHandler(BaseHandler):
    async def get(self):
        if not self.get_current_user():
            self.redirect("/")
            return
        self.render("asset_history.html")


class TransferAssetsPageHandler(BaseHandler):
    async def get(self):
        if not self.get_current_user():
            self.redirect("/")
            return
        self.render("transfer_assets.html")


class ViewTransfersPageHandler(BaseHandler):
    async def get(self):
        if not self.get_current_user():
            self.redirect("/")
            return
        self.render("view_transfers.html")


class ArchivedAssetsPageHandler(BaseHandler):
    async def get(self):
        if not self.get_current_user():
            self.redirect("/")
            return
        self.render("archived_assets.html")


class FacilityAccessPageHandler(BaseHandler):
    async def get(self):
        user = self.get_current_user()
        if not user:
            self.set_status(401)
            self.write("Unauthorized")
            return

        context = await self.get_user_context(user["email"])
        if not context or context.get("role") != "director":
            self.set_status(403)
            self.write("Forbidden")
            return

        self.render("facility_access.html")


class LogoutHandler(BaseHandler):
    def get(self):
        user = self.get_current_user()
        raw = self.get_secure_cookie("token")
        token = raw.decode("utf-8") if raw else None

        conn = self.application.db.get_connection()
        try:
            with conn.cursor() as cursor:
                if token:
                    cursor.execute(
                        "DELETE FROM common.sessions WHERE session_token = %s",
                        (token,)
                    )
                if user and user.get("email"):
                    cursor.execute("""
                        DELETE FROM common.sessions
                        WHERE user_id = (
                            SELECT user_id
                            FROM common.users
                            WHERE lower(email) = lower(%s)
                        )
                    """, (user["email"],))
            conn.commit()
        except psycopg2.errors.UndefinedTable:
            conn.rollback()
        except Exception:
            conn.rollback()
            logging.exception("Logout DB cleanup failed")
        finally:
            self.application.db.put_connection(conn)

        self.clear_cookie("token")
        self.clear_cookie("pending_user_email")
        self.set_header("Content-Type", "text/html; charset=utf-8")
        self.write("""<!doctype html><meta charset="utf-8">
<script>
try{localStorage.removeItem('token');sessionStorage.removeItem('token');}catch(e){}
location.replace('/');
</script>""")


class LogoutOnCloseHandler(BaseHandler):
    async def post(self):
        logging.info("[LogoutOnClose] Received logout beacon")
        raw = self.get_secure_cookie("token")
        token = raw.decode("utf-8") if raw else None

        if not token:
            self.set_status(204)
            return

        conn = self.application.db.get_connection()
        try:
            with conn.cursor() as cursor:
                cursor.execute(
                    "DELETE FROM common.sessions WHERE session_token = %s",
                    (token,)
                )
            conn.commit()
        except psycopg2.errors.UndefinedTable:
            conn.rollback()
        except Exception:
            conn.rollback()
            logging.exception("LogoutOnClose cleanup failed")
        finally:
            self.application.db.put_connection(conn)

        self.clear_cookie("token")
        self.set_status(204)


class NotFoundHandler(BaseHandler):
    def prepare(self):
        raise tornado.web.HTTPError(404, reason="Not Found")


# this one sits kind of between “core” and “platform,”
# but we’ll leave it here to avoid circular imports
class UserInfoHandler(BaseHandler):
    @authenticated
    async def get(self):
        user = self.current_user
        if not user:
            self.set_status(401)
            self.write({"error": "Unauthorized"})
            return

        service = UserService(self.db)
        user_context = await tornado.ioloop.IOLoop.current().run_in_executor(
            None, service.get_user_context, user['email']
        )

        if not user_context or 'role' not in user_context:
            self.set_status(500)
            self.write({"error": "User role info missing"})
            return

        self.write({
            "email": user['email'],
            "role": user_context['role']
        })


def get_core_page_routes(asset_handlers):
    """
    asset_handlers is a dict of handlers we need from rxasset,
    like AssetDetailsHandler etc., so we don't import rxasset here
    and create circular imports.
    """
    return [
        (r"/", LoginPageHandler),
        (r"/register", RegisterPageHandler),
        (r"/api/user_info", UserInfoHandler),
        (r"/dashboard", DashboardPageHandler),
        (r"/add_asset", AddAssetPageHandler),
        (r"/add_asset_requests", AddAssetPageHandler),  # you had AddAssetRequestsPageHandler; we can reintroduce
        (r"/view_assets", ViewAssetsPageHandler),
        (r"/create_work_order", CreateWorkOrderPageHandler),
        (r"/view_work_orders", ViewWorkOrdersPageHandler),
        (r"/purchase_history", PurchaseHistoryPageHandler),
        (r"/asset_history", AssetHistoryPageHandler),
        (r"/view_asset_history", AssetHistoryPageHandler),
        (r"/transfer_assets", TransferAssetsPageHandler),
        (r"/view_transfers", ViewTransfersPageHandler),
        (r"/facility_access", FacilityAccessPageHandler),
        (r"/archived_assets", ArchivedAssetsPageHandler),

        # rxasset detail/edit handlers passed in from caller:
        (r"/asset_details", asset_handlers["AssetDetailsHandler"]),
        (r"/asset_edit",    asset_handlers["AssetEditHandler"]),
        (r"/asset_delete",  asset_handlers["AssetDeleteHandler"]),

        # logout / close
        (r"/logout", LogoutHandler),
        (r"/logout_on_close", LogoutOnCloseHandler),

        # static
        (r"/static/(.*)", tornado.web.StaticFileHandler, {"path": STATIC_ROOT}),

        # you also had /reset_password mapped to ResetPasswordPageHandler (rxasset/auth_api)
        (r"/reset_password", asset_handlers["ResetPasswordPageHandler"]),

        # fallback
        (r"/.*", NotFoundHandler),
    ]
