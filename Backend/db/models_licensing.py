# db/models_licensing.py
from sqlalchemy import (
    Table, Column, SmallInteger, String, Boolean, DateTime, text, Index, ForeignKey
)
from db.models_base import metadata

client_modules = Table(
    "client_modules",
    metadata,
    Column("client_id", SmallInteger,
           ForeignKey("common.clients.client_id", ondelete="RESTRICT"),
           primary_key=True,
           nullable=False),
    Column("module_name", String(100), primary_key=True, nullable=False),
    Column("licensed", Boolean, nullable=False, server_default=text("false")),
    Column("updated_dt", DateTime(False), server_default=text("NOW()")),
    schema="common",
)

Index("ix_client_modules_client", client_modules.c.client_id)
