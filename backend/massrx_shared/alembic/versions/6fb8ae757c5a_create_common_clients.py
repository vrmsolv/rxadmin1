"""create common.clients

Revision ID: 6fb8ae757c5a
Revises: 6c7b342cf3ac   # <-- must be the last good revision BEFORE the FK migration
Create Date: 2025-10-30 14:14:45.477201
"""
from alembic import op
import sqlalchemy as sa

revision = "6fb8ae757c5a"
down_revision = "6c7b342cf3ac"  # <-- CHANGE THIS
branch_labels = None
depends_on = None

def upgrade():
    # make sure schema exists (safe if it already does)
    op.execute("CREATE SCHEMA IF NOT EXISTS common")

    op.create_table(
        "clients",
        sa.Column("client_id", sa.SmallInteger, primary_key=True, nullable=False),
        # minimal columns to satisfy FK now; expand later as needed
        sa.Column("client_name", sa.String(100), nullable=False, server_default="default"),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default=sa.text("true")),
        sa.Column("created_dt", sa.TIMESTAMP(timezone=False), server_default=sa.text("NOW()")),
        sa.Column("updated_dt", sa.TIMESTAMP(timezone=False), server_default=sa.text("NOW()")),
        schema="common",
    )
    # remove temporary default if you don't want it persisted
    op.execute("ALTER TABLE common.clients ALTER COLUMN client_name DROP DEFAULT;")

def downgrade():
    op.drop_table("clients", schema="common")
