"""add_oauth2_columns

Revision ID: 4be27bdbbe2d
Revises: 001_auth_initial_v2
Create Date: 2026-02-11 15:56:04.639348

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '4be27bdbbe2d'
down_revision: Union[str, None] = '001_auth_initial_v2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    schema_name = "auth"  
    table_name = "users"

    # 1) Columns
    # auth_method should be NOT NULL with default 'local'
    op.add_column(
        table_name,
        sa.Column(
            "auth_method",
            sa.String(length=225),
            nullable=False,
            server_default=sa.text("'local'"),
        ),
        schema=schema_name,
    )

    op.add_column(
        table_name,
        sa.Column("sso_provider", sa.String(length=225), nullable=True),
        schema=schema_name,
    )

    op.add_column(
        table_name,
        sa.Column("sso_provider_id", sa.String(length=255), nullable=True),
        schema=schema_name,
    )

    # Optional but strongly recommended: constrain allowed values
    op.create_check_constraint(
        constraint_name="ck_users_auth_method",
        table_name=table_name,
        condition="auth_method IN ('local','oauth2','both')",
        schema=schema_name,
    )

    # 2) Indexes
    op.create_index(
        "idx_users_sso",
        table_name,
        ["sso_provider", "sso_provider_id"],
        unique=False,
        schema=schema_name,
    )

    op.create_index(
        "idx_users_auth_method",
        table_name,
        ["auth_method"],
        unique=False,
        schema=schema_name,
    )

    # If you don't want a permanent default at DB-level, you can drop it after backfill.
    # But keeping it is usually fine and matches the requirement.


def downgrade() -> None:
    schema_name = "auth"   
    table_name = "users"

    op.drop_index("idx_users_auth_method", table_name=table_name, schema=schema_name)
    op.drop_index("idx_users_sso", table_name=table_name, schema=schema_name)

    op.drop_constraint("ck_users_auth_method", table_name=table_name, schema=schema_name, type_="check")

    op.drop_column(table_name, "sso_provider_id", schema=schema_name)
    op.drop_column(table_name, "sso_provider", schema=schema_name)
    op.drop_column(table_name, "auth_method", schema=schema_name)