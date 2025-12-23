# app_routes.py
import os
import tornado.web

from .core import SECRET_KEY, ConfigService, AssetService, UserService

# rxasset APIs
from .modules.rxasset.routes.auth_api import ResetPasswordPageHandler, get_auth_routes
from .modules.rxasset.routes.asset_api import (
    AssetDetailsHandler,
    AssetDeleteHandler,
    AssetEditHandler,
    ManufacturersHandler,
    ModelNamesHandler,
    ModelNumbersHandler,
    OrigManufacturersHandler,
    TypeDescHandler,
    get_asset_routes,
)
from .modules.rxasset.routes.image_api import get_image_routes
from .modules.rxasset.routes.workorder_api import get_workorder_routes
from .modules.rxasset.routes.purchase_api import get_purchase_routes
from .modules.rxasset.routes.transfer_api import get_transfer_routes
from .modules.rxasset.routes.archive_api import get_archive_routes
from .modules.rxasset.routes.lock_handler_api import get_lock_routes
from .modules.rxasset.routes.field_config_api import get_field_config_routes
from .modules.rxasset.routes.mfa_api import get_mfa_api_routes
from .modules.rxasset.routes.facility_access_api import get_facility_access_routes

# rxadmin + rxplan
from .modules.rxadmin.routes.admin_api import get_admin_routes
from .modules.rxadmin.pages import RxAdminDashboardHandler
from .modules.rxplan.pages import RxPlanPageHandler

# licensing
from .modules.licensing.routes.license_api import get_license_routes

# app-level pages
from .app_core import get_core_page_routes
from .app_platform import get_platform_page_routes


class Application(tornado.web.Application):
    def __init__(self, sync_db, async_db, license_service):
        # Attach services
        self.db = sync_db
        self.async_db = async_db
        self.license_service = license_service

        self.user_service = UserService(self.db)
        self.asset_service = AssetService(self.db)
        self.config_service = ConfigService(self.db)

        # --- API routes (the /api/... stuff)
        api_routes = []
        api_routes += get_auth_routes(self.user_service, self.asset_service)
        api_routes += get_image_routes(self.user_service, self.asset_service)
        api_routes += get_asset_routes(self.user_service, self.asset_service)
        # asset helper endpoints used by add_asset.html
        api_routes += [
            (r"/api/mfrs", ManufacturersHandler, dict(
                user_service=self.user_service,
                asset_service=self.asset_service,
            )),
            (r"/api/orig_mfrs", OrigManufacturersHandler, dict(
                user_service=self.user_service,
                asset_service=self.asset_service,
            )),
            (r"/api/model_names", ModelNamesHandler, dict(
                user_service=self.user_service,
                asset_service=self.asset_service,
            )),
            (r"/api/model_numbers", ModelNumbersHandler, dict(
                user_service=self.user_service,
                asset_service=self.asset_service,
            )),
            (r"/api/type_descs", TypeDescHandler, dict(
                user_service=self.user_service,
                asset_service=self.asset_service,
            )),
        ]

        api_routes += get_archive_routes(self.user_service, self.asset_service)
        api_routes += get_workorder_routes(self.user_service, self.asset_service)
        api_routes += get_purchase_routes(self.user_service, self.asset_service)
        api_routes += get_transfer_routes(self.user_service, self.asset_service)
        api_routes += get_lock_routes(self.user_service, self.asset_service)
        api_routes += get_admin_routes(self.user_service, self.asset_service)
        api_routes += get_facility_access_routes(self.user_service, self.asset_service)
        api_routes += get_mfa_api_routes(self.user_service, self.asset_service)
        api_routes += get_field_config_routes()
        api_routes += get_license_routes(self.license_service)

        # --- Page routes (the HTML/UI pages)
        core_page_routes = get_core_page_routes({
            "AssetDetailsHandler": AssetDetailsHandler,
            "AssetEditHandler": AssetEditHandler,
            "AssetDeleteHandler": AssetDeleteHandler,
            "ResetPasswordPageHandler": ResetPasswordPageHandler,
        })

        platform_page_routes = get_platform_page_routes(
            RxAdminDashboardHandler,
            RxPlanPageHandler,
        )

        # merge them
        all_routes = api_routes + platform_page_routes + core_page_routes


        # base dir of this package, so templates/static work when run as module
        base_dir = os.path.dirname(os.path.abspath(__file__))

        settings = {
            "debug": False,
            "cookie_secret": SECRET_KEY,
            "template_path": os.path.join(base_dir, "templates"),
            "static_path": os.path.join(base_dir, "static"),
            "login_url": "/",
        }

        super().__init__(all_routes, **settings)
