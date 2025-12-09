from alembic import op
import sqlalchemy as sa

revision = "94e73134ca52"
down_revision = "6fb8ae757c5a"
branch_labels = None
depends_on = None

def upgrade():
    op.create_table(
        "client_modules",
        sa.Column("client_id", sa.SmallInteger(), nullable=False),
        sa.Column("module_name", sa.String(length=100), nullable=False),
        sa.Column("licensed", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("updated_dt", sa.DateTime(timezone=False), server_default=sa.text("NOW()")),
        sa.ForeignKeyConstraint(
            ["client_id"],
            ["common.clients.client_id"],
            ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("client_id", "module_name"),
        schema="common"
    )

    op.create_index(
        "ix_client_modules_client",
        "client_modules",
        ["client_id"],
        unique=False,
        schema="common"
    )

def downgrade():
    op.drop_index(
        "ix_client_modules_client",
        table_name="client_modules",
        schema="common"
    )
    op.drop_table("client_modules", schema="common")
