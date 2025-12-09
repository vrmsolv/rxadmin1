from logging.config import fileConfig
from sqlalchemy import engine_from_config, pool
from alembic import context
import os, sys

# --- Make project importable ---
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), os.pardir))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

# --- Alembic Config ---
config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# --- Import models ---
from db.models_base import metadata
import db.models_rxasset
import db.models_licensing
import db.models_rxadmin

target_metadata = metadata

# --- Filter: include only our schemas ---
def include_object(obj, name, type_, reflected, compare_to):
    schema = getattr(obj, "schema", None)
    if type_ == "table" and schema not in ("common", "asset"):
        return False
    return True

# --- DB URL ---
def get_url():
    return os.getenv("DATABASE_URL") or config.get_main_option("sqlalchemy.url")

# --- Run offline ---
def run_migrations_offline():
    context.configure(
        url=get_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        compare_type=True,
        compare_server_default=True,
        include_schemas=True,
        include_object=include_object,
        version_table="alembic_version",
        version_table_schema="common",
    )
    with context.begin_transaction():
        context.run_migrations()

# --- Run online ---
def run_migrations_online():
    connectable = engine_from_config(
        {"sqlalchemy.url": get_url()},
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        # ✅ Ensure schemas exist and visible
        connection.exec_driver_sql("CREATE SCHEMA IF NOT EXISTS common;")
        connection.exec_driver_sql("CREATE SCHEMA IF NOT EXISTS asset;")
        connection.exec_driver_sql("SET search_path TO common, asset, public;")

        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            include_schemas=True,
            include_object=include_object,
            compare_type=True,
            compare_server_default=True,
            version_table="alembic_version",
            version_table_schema="common",
        )

        with context.begin_transaction():
            context.run_migrations()

# --- Entry point ---
if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
