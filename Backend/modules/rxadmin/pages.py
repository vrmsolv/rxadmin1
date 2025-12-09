import tornado.web
from ..common.base import BaseApiHandler  # for get_current_user logic


class RxAdminDashboardHandler(BaseApiHandler):
    async def get(self):
        user = self.get_current_user()
        if not user:
            self.set_status(401)
            self.write("Unauthorized")
            return

        client_id = user["client_id"]
        # 1) Check license for RxAdmin
        allowed = await self.application.license_service.is_licensed(client_id, "RxAdmin")
        if not allowed:
            self.set_status(403)
            self.write("RxAdmin module not licensed for your account.")
            return

        # 2) Check that this user is actually ADMIN
        context = await self.get_user_context(user["email"])
        if not context:
            self.set_status(403)
            self.write("Forbidden: no user context")
            return

        role = (context.get("role") or "").lower()
        if role != "admin":
            self.set_status(403)
            self.write("Forbidden: admin access only")
            return

        # 3) All good → render your admin dashboard page
        self.render("admin_dashboard.html")
