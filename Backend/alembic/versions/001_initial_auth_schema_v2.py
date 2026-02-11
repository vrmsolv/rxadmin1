"""Initial auth schema creation from 001_init_auth_schema_v2.sql

Revision ID: 001_auth_initial_v2
Revises:
Create Date: 2026-02-09 00:00:00.000000

This migration creates the initial RxAdmin (auth) schema and tables as a fresh copy of the current common auth-related tables, with PKs standardized to INTEGER IDENTITY.

"""

from pathlib import Path

from alembic import op

# revision identifiers, used by Alembic.
revision = "001_auth_initial_v2"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Execute the initial schema SQL file."""
    sql_file = Path(__file__).parent.parent / "scripts" / "001_init_auth_schema_v2.sql"

    if not sql_file.exists():
        raise FileNotFoundError(f"SQL schema file not found at {sql_file}")

    with open(sql_file, "r", encoding="utf-8") as f:
        sql_script = f.read()

    # Strip BEGIN/COMMIT statements as Alembic manages transactions.
    sql_script = sql_script.replace("BEGIN;", "").replace("COMMIT;", "")

    connection = op.get_bind()

    try:
        raw_connection = connection.connection.driver_connection
        with raw_connection.cursor() as cursor:
            cursor.execute(sql_script)
    except Exception as exc:
        raise RuntimeError(f"Failed to execute schema migration: {exc}") from exc


def downgrade() -> None:
    """Drop the schema on downgrade."""
    op.execute("DROP SCHEMA IF EXISTS auth CASCADE")
