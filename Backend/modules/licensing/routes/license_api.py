from ...common.base import BaseApiHandler

def get_license_routes(license_service):
    return [
        (r"/api/modules", ModulesListHandler, dict(license_service=license_service)),
        (r"/api/modules/([A-Za-z0-9_]+)", ModuleCheckHandler, dict(license_service=license_service)),
    ]

class ModulesListHandler(BaseApiHandler):
    def initialize(self, license_service):
        self.license_service = license_service

    async def get(self):
        user = self.get_current_user()
        if not user:
            self.set_status(401)
            self.write({"error": "Unauthorized"})
            return

        client_id = user.get("client_id")
        modules_map = await self.license_service.get_client_modules(client_id)
        self.write({"modules": modules_map})

class ModuleCheckHandler(BaseApiHandler):
    def initialize(self, license_service):
        self.license_service = license_service

    async def get(self, module_name):
        user = self.get_current_user()
        if not user:
            self.set_status(401)
            self.write({"error": "Unauthorized"})
            return

        client_id = user.get("client_id")
        allowed = await self.license_service.is_licensed(client_id, module_name)
        self.write({
            "module": module_name,
            "licensed": bool(allowed)
        })
