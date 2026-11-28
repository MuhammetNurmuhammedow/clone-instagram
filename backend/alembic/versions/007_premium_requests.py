"""Add premium_requests table for USD plan request & admin approval workflow

Revision ID: 007_premium_requests
Revises: 006_admin_premium_comments
Create Date: 2026-11-28
"""
from alembic import op
import sqlalchemy as sa

revision = "007_premium_requests"
down_revision = "006_admin_premium_comments"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "premium_requests",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("plan", sa.String(length=20), nullable=False),
        sa.Column("price_usd", sa.Numeric(10, 2), nullable=False),
        sa.Column("payment_method", sa.String(length=50), server_default="card", nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=20), server_default="pending", nullable=False),
        sa.Column("admin_note", sa.Text(), nullable=True),
        sa.Column("reviewed_by_id", sa.BigInteger(), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["reviewed_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_premium_requests_user_id_status", "premium_requests", ["user_id", "status"])
    op.create_index("ix_premium_requests_status_created_at", "premium_requests", ["status", "created_at"])


def downgrade():
    op.drop_index("ix_premium_requests_status_created_at", table_name="premium_requests")
    op.drop_index("ix_premium_requests_user_id_status", table_name="premium_requests")
    op.drop_table("premium_requests")
