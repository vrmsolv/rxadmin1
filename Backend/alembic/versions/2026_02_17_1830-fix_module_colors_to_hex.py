"""fix_module_colors_to_hex

Revision ID: fix_module_colors_hex
Revises: 4be27bdbbe2d
Create Date: 2026-02-17 18:30:00.000000

"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'fix_module_colors_hex'
down_revision: Union[str, None] = '4be27bdbbe2d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Update module colors from names to hex values.

    The frontend expects hex color codes (e.g. '#3B82F6') but the seed data
    inserted plain color names ('blue', 'green', etc.) which resulted in
    invalid CSS values like '#blue'.
    """
    op.execute("""
        UPDATE auth.modules SET color = '#3B82F6' WHERE lower(module_name) = 'rxadmin' AND color NOT LIKE '#%';
    """)
    op.execute("""
        UPDATE auth.modules SET color = '#22C55E' WHERE lower(module_name) = 'rxasset' AND color NOT LIKE '#%';
    """)
    op.execute("""
        UPDATE auth.modules SET color = '#A855F7' WHERE lower(module_name) = 'rxcatalog' AND color NOT LIKE '#%';
    """)
    op.execute("""
        UPDATE auth.modules SET color = '#F97316' WHERE lower(module_name) = 'rxplan' AND color NOT LIKE '#%';
    """)


def downgrade() -> None:
    """Revert hex colors back to color names."""
    op.execute("""
        UPDATE auth.modules SET color = 'blue' WHERE lower(module_name) = 'rxadmin';
    """)
    op.execute("""
        UPDATE auth.modules SET color = 'green' WHERE lower(module_name) = 'rxasset';
    """)
    op.execute("""
        UPDATE auth.modules SET color = 'purple' WHERE lower(module_name) = 'rxcatalog';
    """)
    op.execute("""
        UPDATE auth.modules SET color = 'orange' WHERE lower(module_name) = 'rxplan';
    """)
