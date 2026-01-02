# Backend/async_db.py
import os
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from sqlalchemy import MetaData


class AsyncDatabase:
    """
    Async SQLAlchemy database wrapper.
    Uses asyncpg driver.
    """

    def __init__(self):
        # Read env at runtime (NOT at import time)
        db_user = os.getenv("ASSET_DB_USER", "postgres")
        db_password = os.getenv("ASSET_DB_PASSWORD", "")
        db_host = os.getenv("ASSET_DB_HOST", "localhost")
        db_port = os.getenv("ASSET_DB_PORT", "5432")  # must be string
        db_name = os.getenv("ASSET_DB_NAME", "massrx")

        # Validate port (this avoids ':None' crashing later)
        if not db_port or str(db_port).lower() == "none":
            raise RuntimeError("ASSET_DB_PORT is missing. Check .env loading and ASSET_DB_PORT value.")

        self.asset_db_url = URL.create(
            drivername="postgresql+asyncpg",
            username=db_user,
            password=db_password,
            host=db_host,
            port=int(db_port),
            database=db_name,
        )

        # Schemas to reflect
        self.asset_schemas = [
            s.strip()
            for s in os.getenv("ASSET_DB_SCHEMAS", "").split(",")
            if s.strip()
        ]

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
