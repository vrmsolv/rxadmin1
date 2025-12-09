"""add missing common + asset tables"""

from alembic import op
import sqlalchemy as sa

# IDs
revision = "f5db11546699"
down_revision = "94e73134ca52"
branch_labels = None
depends_on = None

def upgrade():
    # ensure schemas
    op.execute("CREATE SCHEMA IF NOT EXISTS common;")
    op.execute("CREATE SCHEMA IF NOT EXISTS asset;")

    # ---------- COMMON (missing ones) ----------
    op.create_table(
        "sessions",
        sa.Column("session_id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("common.users.user_id", ondelete="RESTRICT"), nullable=False),
        sa.Column("session_token", sa.String(255), nullable=False, unique=True),
        sa.Column("last_login", sa.DateTime()),
        sa.Column("last_seen_dt", sa.DateTime(), nullable=False),
        sa.Column("expires_dt", sa.DateTime(), nullable=False),
        sa.Column("ip_address", sa.String(45)),
        sa.Column("updated_dt", sa.DateTime(), nullable=False),
        schema="common",
    )
    op.create_index("ix_sessions_user", "sessions", ["user_id"], schema="common")
    op.create_index("ix_sessions_exp",  "sessions", ["expires_dt"], schema="common")

    op.create_table(
        "email_otp",
        sa.Column("otp_id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("common.users.user_id", ondelete="RESTRICT"), nullable=False),
        sa.Column("code_hash", sa.String(255), nullable=False),
        sa.Column("expires_dt", sa.DateTime(), nullable=False),
        sa.Column("attempts", sa.Integer, nullable=False),
        sa.Column("last_sent_dt", sa.DateTime(), nullable=False),
        sa.Column("updated_dt", sa.DateTime(), nullable=False),
        schema="common",
    )
    op.create_index("ix_email_otp_user", "email_otp", ["user_id"], schema="common")

    op.create_table(
        "password_reset",
        sa.Column("reset_id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("common.users.user_id", ondelete="RESTRICT"), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("created_dt", sa.DateTime(), nullable=False),
        sa.Column("expires_dt", sa.DateTime(), nullable=False),
        sa.Column("used_dt", sa.DateTime()),
        sa.Column("updated_by", sa.String(255)),
        sa.Column("updated_dt", sa.DateTime(), nullable=False),
        schema="common",
    )

    op.create_table(
        "password_history",
        sa.Column("history_id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("common.users.user_id", ondelete="RESTRICT"), nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("set_dt", sa.DateTime(), nullable=False),
        sa.Column("updated_by", sa.String(255)),
        schema="common",
    )

    # ---------- ASSET ----------
    op.create_table(
        "roles",
        sa.Column("role_id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("role_name", sa.String(50), nullable=False, unique=True),
        sa.Column("created_dt", sa.DateTime(), nullable=False),
        sa.Column("updated_dt", sa.DateTime(), nullable=False),
        schema="asset",
    )

    op.create_table(
        "user_roles",
        sa.Column("user_role_id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("common.users.user_id", ondelete="RESTRICT"), nullable=False),
        sa.Column("role_id", sa.Integer, sa.ForeignKey("asset.roles.role_id", ondelete="RESTRICT"), nullable=False),
        sa.Column("facility_id", sa.Integer),
        sa.Column("created_dt", sa.DateTime(), nullable=False),
        sa.Column("updated_dt", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("user_id", "role_id", "facility_id", name="uq_user_role"),
        schema="asset",
    )

def downgrade():
    # asset
    op.drop_table("user_roles", schema="asset")
    op.drop_table("roles", schema="asset")
    # common
    op.drop_table("password_history", schema="common")
    op.drop_table("password_reset",   schema="common")
    op.drop_index("ix_email_otp_user", table_name="email_otp", schema="common")
    op.drop_table("email_otp", schema="common")
    op.drop_index("ix_sessions_exp",  table_name="sessions", schema="common")
    op.drop_index("ix_sessions_user", table_name="sessions", schema="common")
    op.drop_table("sessions", schema="common")
