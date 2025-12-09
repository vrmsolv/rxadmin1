# app_platform.py
from .app_core import BaseHandler  # reuse auth + get_current_user

class ModulesPageHandler(BaseHandler):
    async def get(self):
        user = self.get_current_user()
        if not user:
            self.redirect("/")
            return

        client_id = user["client_id"]

        modules_map = await self.application.license_service.get_client_modules(client_id)
        # modules_map example:
        # { "RxAssets": True, "RxAdmin": False, "RxPlan": True }

        modules_list = [
            {
                "name": "RxAssets",
                "licensed": modules_map.get("RxAssets", False),
                "color": "#4caf50",
                "url": "/dashboard",
                "desc": "Asset management / CMMS",
            },
            {
                "name": "RxAdmin",
                "licensed": modules_map.get("RxAdmin", False),
                "color": "#2196f3",
                "url": "/rxadmin",
                "desc": "Client admin / access control",
            },
            {
                "name": "RxPlan",
                "licensed": modules_map.get("RxPlan", False),
                "color": "#9c27b0",
                "url": "/rxplan",
                "desc": "Maintenance planning / scheduling",
            },
        ]

        module_cards_html = ""
        for m in modules_list:
            if m["licensed"]:
                button_html = f"""
                    <a href="{m['url']}" style="text-decoration: none;">
                        <button class="status-button" style="background-color: {m['color']};">
                            Login
                        </button>
                    </a>
                """
            else:
                button_html = f"""
                    <a href="/unlicensed?module={m['name']}" style="text-decoration: none;">
                        <button class="status-button disabled" style="background-color: {m['color']};">
                            Request Access
                        </button>
                    </a>
                """

            module_cards_html += f"""
                <div class="module" style="max-width:180px; margin: 10px; padding:12px; border:1px solid #444; border-radius:8px; text-align:center;">
                    <div class="module-name" style="font-size:18px; font-weight:bold; margin-bottom:6px;">
                        {m['name']}
                    </div>
                    <div class="module-desc" style="font-size:13px; color:#ccc; min-height:40px; line-height:1.4;">
                        {m.get('desc', '')}
                    </div>
                    <div style="margin-top:12px;">
                        {button_html}
                    </div>
                </div>
            """

        page_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Module Status</title>
    <style>
        body {{
            background-color: black;
            color: white;
            font-family: Arial, sans-serif;
        }}
        .module-grid {{
            display: flex;
            flex-wrap: wrap;
            justify-content: center;
            padding: 20px;
            gap: 10px;
        }}
        .status-button {{
            padding: 10px 20px;
            border: none;
            border-radius: 5px;
            color: black;
            font-weight: bold;
            cursor: pointer;
        }}
        .status-button.disabled {{
            cursor: not-allowed;
            opacity: 0.5;
        }}
        .logout-link {{
            position: absolute;
            top: 10px;
            right: 10px;
            color: white;
            text-decoration: underline;
        }}
    </style>
</head>
<body>
    <a href="/logout" class="logout-link">Logout</a>
    <h1>Module Status</h1>
    <div class="module-grid">
        {module_cards_html}
    </div>
</body>
</html>"""

        self.write(page_html)


class UnlicensedPageHandler(BaseHandler):
    async def get(self):
        module = self.get_argument("module", "this module")
        self.set_status(403)
        self.write(f"{module} is not licensed for your account.")


def get_platform_page_routes(rxadmin_handler, rxplan_handler):
    """
    rxadmin_handler: RxAdminDashboardHandler class
    rxplan_handler:  RxPlanPageHandler class
    """
    return [
        (r"/modules", ModulesPageHandler),
        (r"/unlicensed", UnlicensedPageHandler),
        (r"/rxadmin", rxadmin_handler),
        (r"/rxplan",  rxplan_handler),
    ]
