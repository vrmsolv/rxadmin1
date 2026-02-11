# Backend/modules/licensing/license_service.py
"""
License Service - Async SQLAlchemy

Manages module licensing using the license_allocation table.

Tables used (reflected):
  - common.modules
  - common.license_allocation

License Lookup Priority:
  1. User + Facility specific (user_id=X, facility_id=Y)
  2. User + Org-wide (user_id=X, facility_id=NULL)

Pool licenses (user_id=NULL) do NOT grant access - they are for inventory tracking.

@see Module_Landing_Todo.md for full implementation details
@see docs/MODULE_LICENSING_DATABASE_CHANGES.md for schema
"""
from __future__ import annotations

import zlib
from dataclasses import dataclass
from datetime import date
from typing import Dict, List, Optional, Tuple

from sqlalchemy import select, and_, or_, func, case, literal, update
from sqlalchemy.sql import ColumnElement


# License Type Codes for license_code generation
LICENSE_TYPE_CODES = {
    ('Full', 'paid'): 'FAP',      # Full Access Paid
    ('ReadOnly', 'paid'): 'ROP',  # Read Only Paid
    ('Full', 'test'): 'FAT',      # Full Access Test
    ('ReadOnly', 'test'): 'RET',  # Read Access Test
    ('Full', 'internal'): 'FAI',  # Full Access Internal
    ('ReadOnly', 'internal'): 'RAI',  # Read Access Internal
}
DEFAULT_TYPE_CODE = 'OTH'  # Other


@dataclass
class LicenseInfo:
    """License information for a module."""
    license_id: int
    license_type: str  # 'Full' or 'ReadOnly'
    license_status: str  # 'active', 'expired', 'suspended', 'cancelled'
    is_facility_specific: bool
    expires_at: date

    def is_valid(self) -> bool:
        """Check if license grants access."""
        return self.license_status == 'active'


@dataclass
class ModuleInfo:
    """Module information with license."""
    module_id: int
    module_name: str
    display_name: str
    description: str
    icon: str
    color: str
    display_order: int
    is_active: bool
    license: Optional[LicenseInfo]

    def can_access(self) -> bool:
        """Check if user can access this module."""
        # Global maintenance check
        if not self.is_active:
            return False
        # License check
        if not self.license:
            return False
        return self.license.is_valid()


class LicenseService:
    """
    Licensing service (async SQLAlchemy).

    Uses the new license_allocation table for all license checks.
    """

    def __init__(self, async_db, db_name: str = "asset_db"):
        self.db = async_db
        self.db_name = db_name

        self._modules_table = None
        self._license_allocation_table = None

    # ---------- table getters ----------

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

    def _license_allocation(self):
        if self._license_allocation_table is None:
            self._license_allocation_table = self._require_table("common.license_allocation")
        return self._license_allocation_table

    # ---------- public API ----------

    async def get_user_license(
        self,
        client_id: int,
        module_id: int,
        user_id: int,
        facility_id: Optional[int] = None,
    ) -> Optional[LicenseInfo]:
        """
        Get user's license for a module at a facility.

        Priority:
          1. User + Facility specific (best match)
          2. User + Org-wide (fallback)

        Pool licenses (user_id=NULL) are NOT returned.

        Args:
            client_id: Client ID
            module_id: Module ID
            user_id: User ID (required - no pool access)
            facility_id: Facility ID (optional, None checks org-wide only)

        Returns:
            LicenseInfo if found, None otherwise
        """
        la = self._license_allocation()
        session_factory = self.db.async_sessions[self.db_name]

        async with session_factory() as session:
            # Build conditions
            conditions: List[ColumnElement[bool]] = [
                la.c.client_id == client_id,
                la.c.module_id == module_id,
                la.c.user_id == user_id,  # Must match user (no pool)
                la.c.license_status == 'active',
                func.current_date().between(
                    la.c.license_start_date,
                    la.c.license_end_date
                ),
            ]

            # Facility: specific OR org-wide (NULL)
            if facility_id is not None:
                conditions.append(
                    or_(la.c.facility_id == facility_id, la.c.facility_id.is_(None))
                )
            else:
                conditions.append(la.c.facility_id.is_(None))

            # Priority: facility-specific first, then org-wide
            priority_expr = case(
                (la.c.facility_id.isnot(None), literal(1)),
                else_=literal(2)
            )

            stmt = (
                select(
                    la.c.license_id,
                    la.c.license_type,
                    la.c.license_status,
                    la.c.facility_id,
                    la.c.license_end_date,
                )
                .where(and_(*conditions))
                .order_by(priority_expr)
                .limit(1)
            )

            row = (await session.execute(stmt)).first()

            if row:
                return LicenseInfo(
                    license_id=row.license_id,
                    license_type=row.license_type,
                    license_status=row.license_status,
                    is_facility_specific=row.facility_id is not None,
                    expires_at=row.license_end_date,
                )

        return None

    async def get_modules_for_user(
        self,
        client_id: int,
        user_id: int,
        facility_id: Optional[int] = None,
    ) -> List[ModuleInfo]:
        """
        Get all modules with license info for a user at a facility.

        Args:
            client_id: Client ID
            user_id: User ID
            facility_id: Facility ID (optional)

        Returns:
            List of ModuleInfo with license data
        """
        m = self._modules()
        la = self._license_allocation()
        session_factory = self.db.async_sessions[self.db_name]

        async with session_factory() as session:
            # Subquery for user's best license per module
            # Priority: facility-specific > org-wide
            license_conditions: List[ColumnElement[bool]] = [
                la.c.client_id == client_id,
                la.c.user_id == user_id,
                la.c.license_status == 'active',
                func.current_date().between(
                    la.c.license_start_date,
                    la.c.license_end_date
                ),
            ]

            if facility_id is not None:
                license_conditions.append(
                    or_(la.c.facility_id == facility_id, la.c.facility_id.is_(None))
                )
            else:
                license_conditions.append(la.c.facility_id.is_(None))

            # Main query: all active modules with LEFT JOIN to licenses
            stmt = (
                select(
                    m.c.module_id,
                    m.c.module_name,
                    m.c.display_name,
                    m.c.description,
                    m.c.icon,
                    m.c.color,
                    m.c.display_order,
                    m.c.is_active,
                    la.c.license_id,
                    la.c.license_type,
                    la.c.license_status,
                    la.c.facility_id.label('license_facility_id'),
                    la.c.license_end_date,
                )
                .select_from(
                    m.outerjoin(
                        la,
                        and_(
                            la.c.module_id == m.c.module_id,
                            *license_conditions
                        )
                    )
                )
                .where(m.c.is_active == True)  # Only active modules
                .order_by(m.c.display_order)
            )

            rows = (await session.execute(stmt)).fetchall()

            # Group by module (may have multiple licenses, take best)
            modules_dict: Dict[int, ModuleInfo] = {}
            for row in rows:
                module_id = row.module_id

                # Create license info if exists
                license_info = None
                if row.license_id is not None:
                    license_info = LicenseInfo(
                        license_id=row.license_id,
                        license_type=row.license_type,
                        license_status=row.license_status,
                        is_facility_specific=row.license_facility_id is not None,
                        expires_at=row.license_end_date,
                    )

                # First occurrence or better license (facility-specific > org-wide)
                if module_id not in modules_dict:
                    modules_dict[module_id] = ModuleInfo(
                        module_id=row.module_id,
                        module_name=row.module_name,
                        display_name=row.display_name or row.module_name,
                        description=row.description or '',
                        icon=row.icon or 'Package',
                        color=row.color or 'blue',
                        display_order=row.display_order or 0,
                        is_active=row.is_active,
                        license=license_info,
                    )
                elif license_info and not modules_dict[module_id].license:
                    # Module exists but had no license, now has one
                    modules_dict[module_id].license = license_info
                elif (
                    license_info
                    and modules_dict[module_id].license
                    and license_info.is_facility_specific
                    and not modules_dict[module_id].license.is_facility_specific
                ):
                    # Prefer facility-specific over org-wide
                    modules_dict[module_id].license = license_info

            return list(modules_dict.values())

    async def is_licensed(
        self,
        client_id: int,
        user_id: int,
        module_name: str,
        facility_id: Optional[int] = None,
    ) -> bool:
        """
        Quick check if user has active license for a module.

        Args:
            client_id: Client ID
            user_id: User ID
            module_name: Module name (e.g., 'rxasset')
            facility_id: Facility ID (optional)

        Returns:
            True if user has active license, False otherwise
        """
        m = self._modules()
        la = self._license_allocation()
        session_factory = self.db.async_sessions[self.db_name]

        async with session_factory() as session:
            # Get module_id from module_name
            module_stmt = (
                select(m.c.module_id, m.c.is_active)
                .where(m.c.module_name == module_name)
                .limit(1)
            )
            module_row = (await session.execute(module_stmt)).first()

            if not module_row:
                return False

            # Check global maintenance
            if not module_row.is_active:
                return False

            # Check license
            conditions: List[ColumnElement[bool]] = [
                la.c.client_id == client_id,
                la.c.module_id == module_row.module_id,
                la.c.user_id == user_id,
                la.c.license_status == 'active',
                func.current_date().between(
                    la.c.license_start_date,
                    la.c.license_end_date
                ),
            ]

            if facility_id is not None:
                conditions.append(
                    or_(la.c.facility_id == facility_id, la.c.facility_id.is_(None))
                )
            else:
                conditions.append(la.c.facility_id.is_(None))

            license_stmt = (
                select(la.c.license_id)
                .where(and_(*conditions))
                .limit(1)
            )
            license_row = (await session.execute(license_stmt)).first()

            return license_row is not None

    async def get_user_modules_dict(
        self,
        client_id: int,
        user_id: int,
        facility_id: Optional[int] = None,
    ) -> Dict[str, bool]:
        """
        Get dict of module_name -> licensed for backward compatibility.

        Args:
            client_id: Client ID
            user_id: User ID
            facility_id: Facility ID (optional)

        Returns:
            Dict mapping module names to licensed boolean
        """
        modules = await self.get_modules_for_user(client_id, user_id, facility_id)
        return {m.module_name: m.can_access() for m in modules}

    # ---------- backward compatibility aliases ----------

    async def get_user_modules(
        self,
        user_id: int,
        client_id: Optional[int] = None,
        facility_id: Optional[int] = None,
    ) -> Dict[str, bool]:
        """
        Backward compatible method.

        DEPRECATED: Use get_user_modules_dict() with required client_id instead.
        """
        if client_id is None:
            # Can't check without client_id in new schema
            return {}
        return await self.get_user_modules_dict(client_id, user_id, facility_id)

    async def is_user_licensed(
        self,
        user_id: int,
        module_name: str,
        client_id: Optional[int] = None,
        facility_id: Optional[int] = None,
    ) -> bool:
        """
        Backward compatible method.

        DEPRECATED: Use is_licensed() with required client_id instead.
        """
        if client_id is None:
            return False
        return await self.is_licensed(client_id, user_id, module_name, facility_id)

    # ---------- module access check ----------

    async def check_module_access(
        self,
        client_id: int,
        user_id: int,
        module_name: str,
        facility_id: Optional[int] = None,
    ) -> Tuple[bool, Optional[str], Optional[LicenseInfo]]:
        """
        Check if user can access a module with detailed reason.

        Checks:
          1. modules.is_active (global maintenance)
          2. license exists for user
          3. license_status is 'active'
          4. dates are valid

        Args:
            client_id: Client ID
            user_id: User ID
            module_name: Module name (e.g., 'rxasset')
            facility_id: Facility ID (optional)

        Returns:
            Tuple of (has_access, reason, license_info)
            - has_access: True if access granted
            - reason: None if access granted, denial reason otherwise
            - license_info: LicenseInfo if found (even if not active)
        """
        m = self._modules()
        la = self._license_allocation()
        session_factory = self.db.async_sessions[self.db_name]

        async with session_factory() as session:
            # Step 1: Get module info
            module_stmt = (
                select(m.c.module_id, m.c.is_active)
                .where(m.c.module_name == module_name)
                .limit(1)
            )
            module_row = (await session.execute(module_stmt)).first()

            if not module_row:
                return (False, 'module_not_found', None)

            # Step 2: Check global maintenance
            if not module_row.is_active:
                return (False, 'maintenance', None)

            # Step 3: Find user's license (including inactive ones for status check)
            facility_condition = (
                or_(la.c.facility_id == facility_id, la.c.facility_id.is_(None))
                if facility_id is not None
                else la.c.facility_id.is_(None)
            )

            # Priority: facility-specific first, then org-wide
            priority_expr = case(
                (la.c.facility_id.isnot(None), literal(1)),
                else_=literal(2)
            )

            license_stmt = (
                select(
                    la.c.license_id,
                    la.c.license_type,
                    la.c.license_status,
                    la.c.facility_id,
                    la.c.license_start_date,
                    la.c.license_end_date,
                )
                .where(and_(
                    la.c.client_id == client_id,
                    la.c.module_id == module_row.module_id,
                    la.c.user_id == user_id,
                    facility_condition,
                ))
                .order_by(priority_expr)
                .limit(1)
            )
            license_row = (await session.execute(license_stmt)).first()

            # Step 4: No license found
            if not license_row:
                return (False, 'no_license', None)

            license_info = LicenseInfo(
                license_id=license_row.license_id,
                license_type=license_row.license_type,
                license_status=license_row.license_status,
                is_facility_specific=license_row.facility_id is not None,
                expires_at=license_row.license_end_date,
            )

            # Step 5: Check license status
            if license_row.license_status == 'expired':
                return (False, 'expired', license_info)
            if license_row.license_status == 'suspended':
                return (False, 'suspended', license_info)
            if license_row.license_status == 'cancelled':
                return (False, 'cancelled', license_info)

            # Step 6: Check dates (even if status is active)
            today = date.today()
            if today < license_row.license_start_date:
                return (False, 'not_started', license_info)
            if today > license_row.license_end_date:
                return (False, 'expired', license_info)

            # All checks passed
            return (True, None, license_info)

    # ---------- license code generation ----------

    @staticmethod
    def generate_license_code(
        license_id: int,
        module_id: int,
        client_id: int,
        license_type: str,
        billing_type: str = 'paid',
    ) -> str:
        """
        Generate a license code for a license allocation.

        Format: {TypeCode}-{ModuleId}-{ClientId}-{LicenseId}-{Checksum}

        Example: FAP-1000-42-123-A1B2C3D4

        Args:
            license_id: License ID
            module_id: Module ID
            client_id: Client ID
            license_type: 'Full' or 'ReadOnly'
            billing_type: 'paid', 'test', or 'internal'

        Returns:
            Generated license code string
        """
        # Get type code
        type_code = LICENSE_TYPE_CODES.get(
            (license_type, billing_type),
            DEFAULT_TYPE_CODE
        )

        # Build base code (without checksum)
        base_code = f"{type_code}-{module_id}-{client_id}-{license_id}"

        # Generate CRC32 checksum
        checksum = zlib.crc32(base_code.encode()) & 0xFFFFFFFF
        checksum_hex = format(checksum, '08X')

        return f"{base_code}-{checksum_hex}"

    @staticmethod
    def validate_license_code(license_code: str) -> Tuple[bool, Optional[int], Optional[str]]:
        """
        Validate a license code format and checksum.

        Args:
            license_code: License code to validate

        Returns:
            Tuple of (valid, license_id, error)
            - valid: True if code is valid
            - license_id: Extracted license ID if valid
            - error: Error message if invalid
        """
        parts = license_code.split('-')
        if len(parts) != 5:
            return (False, None, 'Invalid format: expected 5 parts')

        type_code, module_id_str, client_id_str, license_id_str, checksum = parts

        # Validate type code
        if type_code not in list(LICENSE_TYPE_CODES.values()) + [DEFAULT_TYPE_CODE]:
            return (False, None, f'Invalid type code: {type_code}')

        # Validate numeric parts
        try:
            module_id = int(module_id_str)
            client_id = int(client_id_str)
            license_id = int(license_id_str)
        except ValueError:
            return (False, None, 'Invalid format: IDs must be numeric')

        # Verify checksum
        base_code = f"{type_code}-{module_id}-{client_id}-{license_id}"
        expected_checksum = format(zlib.crc32(base_code.encode()) & 0xFFFFFFFF, '08X')

        if checksum.upper() != expected_checksum:
            return (False, None, 'Invalid checksum')

        return (True, license_id, None)

    async def generate_and_save_license_code(
        self,
        license_id: int,
        billing_type: str = 'paid',
    ) -> Optional[str]:
        """
        Generate license code for an existing license and save to database.

        Args:
            license_id: License ID to generate code for
            billing_type: 'paid', 'test', or 'internal'

        Returns:
            Generated license code or None if license not found
        """
        la = self._license_allocation()
        session_factory = self.db.async_sessions[self.db_name]

        async with session_factory() as session:
            # Get license info
            stmt = (
                select(
                    la.c.license_id,
                    la.c.module_id,
                    la.c.client_id,
                    la.c.license_type,
                )
                .where(la.c.license_id == license_id)
                .limit(1)
            )
            row = (await session.execute(stmt)).first()

            if not row:
                return None

            # Generate code
            license_code = self.generate_license_code(
                license_id=row.license_id,
                module_id=row.module_id,
                client_id=row.client_id,
                license_type=row.license_type,
                billing_type=billing_type,
            )

            # Save to database
            update_stmt = (
                update(la)
                .where(la.c.license_id == license_id)
                .values(license_code=license_code)
            )
            await session.execute(update_stmt)
            await session.commit()

            return license_code
