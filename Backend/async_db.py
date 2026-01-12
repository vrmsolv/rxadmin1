# Backend/async_db.py
"""
Asynchronous Database Connection (SQLAlchemy + asyncpg)

Used by licensing/asset services.
All configuration imported from centralized config module.
"""

from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from sqlalchemy import MetaData

from Backend.modules.common.config import (
    ASSET_DB_HOST, ASSET_DB_PORT, ASSET_DB_NAME,
    ASSET_DB_USER, ASSET_DB_PASSWORD, ASSET_DB_SCHEMAS
)


class AsyncDatabase:
    """
    Async SQLAlchemy database wrapper.
    Uses asyncpg driver.
    """

    def __init__(self):
        # Validate port
        if not ASSET_DB_PORT or str(ASSET_DB_PORT).lower() == "none":
            raise RuntimeError("ASSET_DB_PORT is missing. Check .env loading and ASSET_DB_PORT value.")

        self.asset_db_url = URL.create(
            drivername="postgresql+asyncpg",
            username=ASSET_DB_USER,
            password=ASSET_DB_PASSWORD,
            host=ASSET_DB_HOST,
            port=int(ASSET_DB_PORT),
            database=ASSET_DB_NAME,
        )

        # Schemas to reflect (from config)
        self.asset_schemas = ASSET_DB_SCHEMAS

        self.engines = {
            "asset_db": create_async_engine(
                self.asset_db_url,
                echo=True,  # set False if noisy
            )
        }

        self.async_sessions = {
            "asset_db": sessionmaker(
                self.engines["asset_db"],
                class_=AsyncSession,
                expire_on_commit=False,
            )
        }

        self.metadata = {"asset_db": MetaData()}

    async def init_db(self):
        engine = self.engines["asset_db"]
        md = self.metadata["asset_db"]

        async with engine.begin() as conn:
            for schema in self.asset_schemas:
                await conn.run_sync(md.reflect, schema=schema)
