"""
Alembic environment configuration for synchronous migrations with schema-level version tracking.
Uses psycopg driver for reliability with migration tooling.
Maintains alembic_version table in auth schema for auth domain isolation.
Uses raw SQL migrations (no SQLAlchemy ORM models).
"""

import os
from logging.config import fileConfig
from urllib.parse import quote_plus

from alembic import context
from dotenv import load_dotenv
from sqlalchemy import engine_from_config, pool, text

# Note: Raw SQL migrations - no SQLAlchemy models needed
# target_metadata set to None for raw SQL migration mode

# Load environment variables from .env file
load_dotenv()

# this is the Alembic Config object
config = context.config

# Build synchronous database URL from environment variables
# Use psycopg driver for migrations (more reliable than async drivers)
db_host = os.getenv("DB_HOST", "localhost")
db_port = os.getenv("DB_PORT", "5432")
db_name = os.getenv("DB_NAME", "rxadmin")
db_user = os.getenv("DB_USER", "postgres")
db_password = os.getenv("DB_PASSWORD", "password")


# URL-encode password to handle special characters, then escape % for configparser
encoded_password = quote_plus(db_password).replace("%", "%%")

# Build sync URL for Alembic migrations
sync_database_url = (
    f"postgresql+psycopg://{db_user}:{encoded_password}@{db_host}:{db_port}/{db_name}"
)

# Override sqlalchemy.url with the sync URL
config.set_main_option("sqlalchemy.url", sync_database_url)

# Interpret the config file for Python logging.
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Raw SQL migrations - set to None (no ORM metadata needed)
target_metadata = None


def run_migrations_offline() -> None:
    """
    Run migrations in 'offline' mode.

    This configures the context with just a URL
    and not an Engine, though an Engine is acceptable
    here as well. By skipping the Engine creation
    we don't even need a DBAPI to be available.

    Calls to context.execute() here emit the given string to the
    script output.
    """
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        compare_server_default=True,
        version_table_schema="auth",
        version_table="alembic_version",
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """
    Run migrations in 'online' mode with a synchronous engine.

    Creates a synchronous Engine and runs migrations in a transaction.
    Ensures the target schema exists before setting up version table tracking.
    """
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        # Ensure the schema exists before Alembic tries to create version table
        connection.execute(text("CREATE SCHEMA IF NOT EXISTS auth"))
        connection.commit()
        
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=True,
            compare_server_default=True,
            version_table_schema="auth",
            version_table="alembic_version",
        )

        with context.begin_transaction():
            context.run_migrations()

    connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
