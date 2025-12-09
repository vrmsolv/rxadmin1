import os
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from sqlalchemy import MetaData

# Read env from .env
ASSET_DB_URL = (
    "postgresql+asyncpg://"
    f"{os.getenv('ASSET_DB_USER')}:{os.getenv('ASSET_DB_PASSWORD')}@"
    f"{os.getenv('ASSET_DB_HOST')}:{os.getenv('ASSET_DB_PORT')}/"
    f"{os.getenv('ASSET_DB_NAME')}"
)

# e.g. "common,asset"
ASSET_SCHEMAS = [
    s.strip()
    for s in os.getenv("ASSET_DB_SCHEMAS", "").split(",")
    if s.strip()
]

class AsyncDatabase:
    """
    Async SQLAlchemy database wrapper.
    This is the NEW db layer (no psycopg2).
    We will use this first for licensing.
    """

    def __init__(self):
        # 1. create engine for asset_db
        self.engines = {
            "asset_db": create_async_engine(
                ASSET_DB_URL,
                echo=True  # set False later if too chatty
            )
        }

        # 2. per-db async session factories
        self.async_sessions = {
            "asset_db": sessionmaker(
                self.engines["asset_db"],
                class_=AsyncSession,
                expire_on_commit=False,
            )
        }

        # 3. per-db metadata stores
        self.metadata = {
            "asset_db": MetaData()
        }

    async def init_db(self):
        """
        Reflect all schemas listed in ASSET_DB_SCHEMAS into metadata["asset_db"].
        After this, self.metadata["asset_db"].tables will contain:
            "common.client_modules", "asset.asset_mstr", etc.
        """
        engine = self.engines["asset_db"]
        md = self.metadata["asset_db"]

        async with engine.begin() as conn:
            for schema in ASSET_SCHEMAS:
                # reflect is sync; run_sync lets us call it in async context
                await conn.run_sync(md.reflect, schema=schema)
