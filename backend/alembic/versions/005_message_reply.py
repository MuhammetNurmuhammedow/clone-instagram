"""Add reply_to_id to messages

Revision ID: 005_message_reply
Revises: 004_blocks
Create Date: 2026-11-19
"""
from alembic import op
import sqlalchemy as sa

revision = "005_message_reply"
down_revision = "004_blocks"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "messages",
        sa.Column("reply_to_id", sa.BigInteger(), nullable=True),
    )
    op.create_foreign_key(
        "fk_messages_reply_to_id",
        "messages",
        "messages",
        ["reply_to_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_messages_reply_to_id", "messages", ["reply_to_id"])


def downgrade():
    op.drop_index("ix_messages_reply_to_id", table_name="messages")
    op.drop_constraint("fk_messages_reply_to_id", "messages", type_="foreignkey")
    op.drop_column("messages", "reply_to_id")

