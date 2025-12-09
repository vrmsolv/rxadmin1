# tornado_app.py
import tornado.ioloop
import tornado.options
from tornado.options import define, options
from dotenv import load_dotenv; load_dotenv()
import os

from .core import Database
from .async_db import AsyncDatabase
from .modules.licensing.license_service import LicenseService
from .app_routes import Application


# command-line / env config
define("port", default=int(os.getenv("PORT", "4000")), help="Run on the given port", type=int)
define("db_host", default=os.getenv("DB_HOST", "localhost"), help="Database host")
define("db_port", default=int(os.getenv("DB_PORT", "5432")), help="Database port", type=int)
define("db_name", default=os.getenv("DB_NAME", "RxAlembic"), help="Database name")
define("db_user", default=os.getenv("DB_USER", "postgres"), help="Database user")
define("db_password", default=os.getenv("DB_PASSWORD", ""), help="Database password")

async def build_app():
    # sync world
    sync_db = Database()

    # async world
    async_db = AsyncDatabase()
    await async_db.init_db()
    license_service = LicenseService(async_db)
    return Application(sync_db, async_db, license_service)
if __name__ == "__main__":
    tornado.options.parse_command_line()

    loop = tornado.ioloop.IOLoop.current()

    async def start():
        app = await build_app()
        app.listen(options.port)
        print(f"Server running on http://localhost:{options.port}")

    loop.run_sync(start)
    loop.start()
