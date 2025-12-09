from typing import Dict, List
from sqlalchemy import select

class LicenseService:
    """
    This service reads licensing info for a client from Postgres,
    using async SQLAlchemy (not psycopg2).
    """

    def __init__(self, async_db, db_name: str = "asset_db"):
        """
        async_db: instance of AsyncDatabase
        db_name: which logical DB key to use, we use "asset_db"
        """
        self.db = async_db
        self.db_name = db_name
        self._client_modules_table = None  # we'll resolve lazily

    def _get_client_modules_table(self):
        """
        Resolve the reflected table for common.client_modules.

        After async_db.init_db(), async_db.metadata["asset_db"].tables
        will have keys like:
            "common.client_modules"
            "asset.asset_mstr"
        depending on schema reflection.

        We'll search likely names once and cache the result.
        """
        if self._client_modules_table is not None:
            return self._client_modules_table

        md = self.db.metadata[self.db_name]
        possible_keys = [
            "common.client_modules",
            "client_modules",
            "COMMON.CLIENT_MODULES",
            "public.client_modules",
        ]

        for key in possible_keys:
            if key in md.tables:
                self._client_modules_table = md.tables[key]
                break

        return self._client_modules_table

    async def get_client_modules(self, client_id: int) -> Dict[str, bool]:
        """
        Returns a dict like:
        {
            "RxAssets": True,
            "RxAdmin":  False,
            "RxPlan":   True,
            ...
        }
        """
        table = self._get_client_modules_table()
        if table is None:
            return {}

        session_factory = self.db.async_sessions[self.db_name]

        async with session_factory() as session:
            stmt = (
                select(
                    table.c.module_name,
                    table.c.licensed,
                )
                .where(table.c.client_id == client_id)
            )
            result = await session.execute(stmt)
            rows = result.fetchall() or []

        return {
            row.module_name: bool(row.licensed)
            for row in rows
        }

    async def is_licensed(self, client_id: int, module_name: str) -> bool:
        """
        Check if a specific module is licensed.
        """
        table = self._get_client_modules_table()
        if table is None:
            return False

        session_factory = self.db.async_sessions[self.db_name]

        async with session_factory() as session:
            stmt = (
                select(table.c.licensed)
                .where(
                    table.c.client_id == client_id,
                    table.c.module_name == module_name,
                )
            )
            result = await session.execute(stmt)
            row = result.first()

        if not row:
            return False

        licensed_val = getattr(row, "licensed", row[0])
        return bool(licensed_val)

    async def get_enabled_module_list(self, client_id: int) -> List[str]:
        """
        Returns just a flat list of modules where licensed == True.
        Example: ["RxAssets", "RxPlan"]
        """
        modules_map = await self.get_client_modules(client_id)
        return [name for name, enabled in modules_map.items() if enabled]
