# routes/admin.py
import tornado.escape
from ...common.base import BaseApiHandler

# Can be deleted - React does this via the AdminClientsHandler
# class AdminDashboardPageHandler(BaseApiHandler):
#     async def get(self):
#         user = self.get_current_user()
#         if not user:
#             self.set_status(401); self.write("Unauthorized"); return

#         # ✅ check ROLE, not client_id
#         context = await self.get_user_context(user["email"])
#         role = (context.get("role") or "").lower() if context else ""
#         if role != "admin":
#             self.set_status(403); self.write("Forbidden"); return

#         self.render("admin_dashboard.html")


# Can be deleted - React does this in field_config_api
# class AdminFieldCustomizerPageHandler(BaseApiHandler):
#     async def get(self):
#         user = self.get_current_user()
#         if not user:
#             self.set_status(401); self.write("Unauthorized"); return

#         # ✅ check ROLE, not client_id
#         context = await self.get_user_context(user["email"])
#         role = (context.get("role") or "").lower() if context else ""
#         if role != "admin":
#             self.set_status(403); self.write("Forbidden"); return

#         self.render("admin_field_customizer.html")


class AdminClientsHandler(BaseApiHandler):
    async def get(self):
        user = self.get_current_user()
        if not user:
            self.set_status(401); self.write({"error": "Unauthorized"}); return

        # ✅ Only allow admin ROLE
        context = await self.get_user_context(user["email"])
        role = (context.get("role") or "").lower() if context else ""
        if role != "admin":
            self.set_status(403); self.write({"error": "Forbidden"}); return

        data = await self.user_service.list_client_ids()
        self.write(data)

    async def post(self):
        """
        Create a new client tenant record and invite a user via email
        with a temp password and a reset link.
        """
        user = self.get_current_user()
        if not user:
            self.set_status(401); self.write({"error": "Unauthorized"}); return

        # ✅ Only allow admin ROLE
        context = await self.get_user_context(user["email"])
        role = (context.get("role") or "").lower() if context else ""
        if role != "admin":
            self.set_status(403); self.write({"error": "Forbidden"}); return

        try:
            payload = tornado.escape.json_decode(self.request.body or b"{}")
        except Exception:
            self.set_status(400); self.write({"success": False, "error": "Invalid JSON"}); return

        client_id   = (payload.get("client_id") or "").strip()
        client_name = (payload.get("client_name") or "").strip()
        email       = (payload.get("email") or "").strip()

        base_url = f"{self.request.protocol}://{self.request.host}"

        res = await self.user_service.create_client_and_invite(client_id, client_name, email, base_url)
        if not res.get("success"):
            self.set_status(400)
        self.write(res)


def get_admin_routes(user_service, asset_service):
    common_args = dict(user_service=user_service, asset_service=asset_service)
    return [
        # (r"/admin", AdminDashboardPageHandler, common_args), - renders html version of the react page for client management - /api/admin/clients
        # (r"/admin/customize_fields", AdminFieldCustomizerPageHandler, common_args), - renders html version of react page for field customization - field_config_api
        (r"/api/admin/clients", AdminClientsHandler, common_args),
    ]
