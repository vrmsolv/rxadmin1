# db/models_rxasset.py
from sqlalchemy import (
    Table, Column, Integer, SmallInteger, BigInteger, String,
    Boolean, DateTime, ForeignKey, Index, UniqueConstraint
)
from db.models_base import metadata

# ---------- COMMON ----------
clients = Table(
    "clients", metadata,
    Column("client_id", SmallInteger, primary_key=True, autoincrement=True),
    Column("client_code", String(50), nullable=False, unique=True),
    Column("client_name", String(255)),
    Column("contact_email", String(320), unique=True),
    Column("created_dt", DateTime(False), nullable=False),
    Column("updated_dt", DateTime(False), nullable=False),
    schema="common",
)

facility = Table(
    "facility", metadata,
    Column("facility_id", Integer, primary_key=True, autoincrement=True),
    Column("facility_code", String(50), nullable=False, unique=True),
    Column("facility_name", String(255)),
    Column("facility_type", String(120)),
    Column("facility_address", String(255)),
    Column("client_id", SmallInteger, ForeignKey("common.clients.client_id", ondelete="RESTRICT"), nullable=False),
    Column("created_dt", DateTime(False), nullable=False),
    Column("updated_dt", DateTime(False), nullable=False),
    Column("updated_by", String(255)),
    schema="common",
)

users = Table(
    "users", metadata,
    Column("user_id", Integer, primary_key=True, autoincrement=True),
    Column("client_id", SmallInteger, ForeignKey("common.clients.client_id", ondelete="RESTRICT"), nullable=False),
    Column("email", String(255), nullable=False, unique=True),
    Column("password_hash", String(255), nullable=False),
    Column("password_set_dt", DateTime(False), nullable=False),
    Column("is_active", Boolean, nullable=False),
    Column("mfa_enabled", Boolean, nullable=False),
    Column("mfa_totp_secret", String(160)),
    Column("updated_by", String(255)),
    Column("created_dt", DateTime(False), nullable=False),
    Column("updated_dt", DateTime(False), nullable=False),
    schema="common",
)

sessions = Table(
    "sessions", metadata,
    Column("session_id", BigInteger, primary_key=True, autoincrement=True),
    Column("user_id", Integer, ForeignKey("common.users.user_id", ondelete="RESTRICT"), nullable=False),
    Column("session_token", String(255), nullable=False, unique=True),
    Column("last_login", DateTime(False)),
    Column("last_seen_dt", DateTime(False), nullable=False),
    Column("expires_dt", DateTime(False), nullable=False),
    Column("ip_address", String(45)),
    Column("updated_dt", DateTime(False), nullable=False),
    schema="common",
)
Index("ix_sessions_user", sessions.c.user_id)
Index("ix_sessions_exp", sessions.c.expires_dt)

email_otp = Table(
    "email_otp", metadata,
    Column("otp_id", Integer, primary_key=True, autoincrement=True),
    Column("user_id", Integer, ForeignKey("common.users.user_id", ondelete="RESTRICT"), nullable=False),
    Column("code_hash", String(255), nullable=False),
    Column("expires_dt", DateTime(False), nullable=False),
    Column("attempts", Integer, nullable=False),
    Column("last_sent_dt", DateTime(False), nullable=False),
    Column("updated_dt", DateTime(False), nullable=False),
    schema="common",
)
Index("ix_email_otp_user", email_otp.c.user_id)

password_reset = Table(
    "password_reset", metadata,
    Column("reset_id", BigInteger, primary_key=True, autoincrement=True),
    Column("user_id", Integer, ForeignKey("common.users.user_id", ondelete="RESTRICT"), nullable=False),
    Column("token_hash", String(64), nullable=False, unique=True),
    Column("created_dt", DateTime(False), nullable=False),
    Column("expires_dt", DateTime(False), nullable=False),
    Column("used_dt", DateTime(False)),
    Column("updated_by", String(255)),
    Column("updated_dt", DateTime(False), nullable=False),
    schema="common",
)

password_history = Table(
    "password_history", metadata,
    Column("history_id", BigInteger, primary_key=True, autoincrement=True),
    Column("user_id", Integer, ForeignKey("common.users.user_id", ondelete="RESTRICT"), nullable=False),
    Column("password_hash", String(255), nullable=False),
    Column("set_dt", DateTime(False), nullable=False),
    Column("updated_by", String(255)),
    schema="common",
)

# ---------- ASSET ----------
roles = Table(
    "roles", metadata,
    Column("role_id", Integer, primary_key=True, autoincrement=True),
    Column("role_name", String(50), nullable=False, unique=True),
    Column("created_dt", DateTime(False), nullable=False),
    Column("updated_dt", DateTime(False), nullable=False),
    schema="asset",
)

user_roles = Table(
    "user_roles", metadata,
    Column("user_role_id", BigInteger, primary_key=True, autoincrement=True),
    Column("user_id", Integer, ForeignKey("common.users.user_id", ondelete="RESTRICT"), nullable=False),
    Column("role_id", Integer, ForeignKey("asset.roles.role_id", ondelete="RESTRICT"), nullable=False),
    Column("facility_id", Integer),
    Column("created_dt", DateTime(False), nullable=False),
    Column("updated_dt", DateTime(False), nullable=False),
    UniqueConstraint("user_id", "role_id", "facility_id", name="uq_user_role"),
    schema="asset",
)
