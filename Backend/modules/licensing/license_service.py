# Backend/modules/licensing/license_service.py
from __future__ import annotations

from typing import Dict, List, Optional

from sqlalchemy import select, and_, or_, func
from sqlalchemy.sql import ColumnElement


class LicenseService:
    """
    Licensing service (async SQLAlchemy).
    Expects these tables to exist (reflected):
      - common.modules
      - common.client_modules
      - common.user_module_licenses
    """

    def __init__(self, async_db, db_name: str = "asset_db"):
        self.db = async_db
        self.db_name = db_name

        self._modules_table = None
        self._client_modules_table = None
        self._user_module_licenses_table = None

    # ---------- strict table getters (NO fallback guessing) ----------

    def _require_table(self, key: str):
        md = self.db.metadata[self.db_name]
        tbl = md.tables.get(key)
        if tbl is None:
            raise RuntimeError(
                f"Missing reflected table '{key}'. "
                f"Check ASSET_DB_SCHEMAS includes 'common' and init_db() ran successfully."
            )
        return tbl

    def _modules(self):
        if self._modules_table is None:
            self._modules_table = self._require_table("common.modules")
        return self._modules_table

    def _client_modules(self):
        if self._client_modules_table is None:
            self._client_modules_table = self._require_table("common.client_modules")
        return self._client_modules_table

    def _user_module_licenses(self):
        if self._user_module_licenses_table is None:
            self._user_module_licenses_table = self._require_table("common.user_module_licenses")
        return self._user_module_licenses_table

    # ---------- public API ----------

    async def get_client_modules(self, client_id: int) -> Dict[str, bool]:
        """
        Return dict of module_name -> licensed for the client.
        """
        c = self._client_modules()
        session_factory = self.db.async_sessions[self.db_name]

        async with session_factory() as session:
            stmt = select(c.c.module_name, c.c.licensed).where(c.c.client_id == client_id)
            result = await session.execute(stmt)
            rows = result.fetchall() or []

        return {r.module_name: bool(r.licensed) for r in rows}

    async def is_licensed(self, client_id: int, module_name: str) -> bool:
        """
        Client-level check.
        """
        c = self._client_modules()
        session_factory = self.db.async_sessions[self.db_name]

        async with session_factory() as session:
            stmt = (
                select(c.c.licensed)
                .where(and_(c.c.client_id == client_id, c.c.module_name == module_name))
                .limit(1)
            )
            row = (await session.execute(stmt)).first()

        return bool(row.licensed) if row else False

    async def get_enabled_module_list(self, client_id: int) -> List[str]:
        modules_map = await self.get_client_modules(client_id)
        return [k for k, v in modules_map.items() if v]

    async def get_user_modules(
        self,
        user_id: int,
        client_id: Optional[int] = None,
        facility_id: Optional[int] = None,
    ) -> Dict[str, bool]:
        """
        user-level allow list + client-level fallback.

        Behavior:
          - If user has an ACTIVE license for a module => True
          - Otherwise, fall back to client_modules.licensed (if client_id provided)
        """
        um = self._user_module_licenses()
        m = self._modules()
        c = self._client_modules()

        session_factory = self.db.async_sessions[self.db_name]
        modules_map: Dict[str, bool] = {}

        async with session_factory() as session:
            # 1) user-level licenses => set True
            now_expr = func.now()

            conditions: List[ColumnElement[bool]] = [
                um.c.user_id == user_id,
                um.c.status == "active",
                and_(
                    or_(um.c.license_startdate.is_(None), um.c.license_startdate <= now_expr),
                    or_(um.c.license_enddate.is_(None), um.c.license_enddate >= now_expr),
                ),
            ]

            if facility_id is not None:
                conditions.append(or_(um.c.facility_id.is_(None), um.c.facility_id == facility_id))

            stmt_user = (
                select(m.c.module_name)
                .select_from(um.join(m, um.c.module_id == m.c.module_id))
                .where(and_(*conditions))
            )

            user_rows = (await session.execute(stmt_user)).fetchall() or []
            for r in user_rows:
                modules_map[r.module_name] = True

            # 2) merge client-level modules if client_id given
            if client_id is not None:
                stmt_client = select(c.c.module_name, c.c.licensed).where(c.c.client_id == client_id)
                client_rows = (await session.execute(stmt_client)).fetchall() or []
                for r in client_rows:
                    modules_map.setdefault(r.module_name, bool(r.licensed))

        return modules_map

    async def is_user_licensed(
        self,
        user_id: int,
        module_name: str,
        client_id: Optional[int] = None,
        facility_id: Optional[int] = None,
    ) -> bool:
        """
        Check:
          1) user active license (valid dates + facility)
          2) else fallback to client license (if client_id provided)
        """
        um = self._user_module_licenses()
        m = self._modules()
        c = self._client_modules()

        session_factory = self.db.async_sessions[self.db_name]

        async with session_factory() as session:
            now_expr = func.now()

            conditions: List[ColumnElement[bool]] = [
                um.c.user_id == user_id,
                um.c.status == "active",
                m.c.module_name == module_name,
                and_(
                    or_(um.c.license_startdate.is_(None), um.c.license_startdate <= now_expr),
                    or_(um.c.license_enddate.is_(None), um.c.license_enddate >= now_expr),
                ),
            ]
            if facility_id is not None:
                conditions.append(or_(um.c.facility_id.is_(None), um.c.facility_id == facility_id))

            stmt_user = (
                select(um.c.user_module_license_id)
                .select_from(um.join(m, um.c.module_id == m.c.module_id))
                .where(and_(*conditions))
                .limit(1)
            )
            if (await session.execute(stmt_user)).first():
                return True

            if client_id is not None:
                stmt_client = (
                    select(c.c.licensed)
                    .where(and_(c.c.client_id == client_id, c.c.module_name == module_name))
                    .limit(1)
                )
                row = (await session.execute(stmt_client)).first()
                return bool(row.licensed) if row else False

        return False
