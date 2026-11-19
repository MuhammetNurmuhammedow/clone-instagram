"""Roadmap features: saved_posts, notifications, stories

Revision ID: 002_roadmap_features
Revises: 001_initial
Create Date: 2026-11-11 00:00:00.000000
"""
from alembic import op
import sqlalchemy as sa

revision = '002_roadmap_features'
down_revision = '001_initial'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── Saved Posts ──────────────────────────────────────────────────
    op.create_table(
        "saved_posts",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("post_id", sa.BigInteger(), sa.ForeignKey("posts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
    )
    op.create_unique_constraint("uq_saved_posts", "saved_posts", ["user_id", "post_id"])
    op.create_index("ix_saved_posts_user_id", "saved_posts", ["user_id"])
    op.create_index("ix_saved_posts_post_id", "saved_posts", ["post_id"])

    # ── Notifications ────────────────────────────────────────────────
    op.create_table(
        "notifications",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("recipient_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sender_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("type", sa.String(30), nullable=False),
        sa.Column("post_id", sa.BigInteger(), sa.ForeignKey("posts.id", ondelete="CASCADE"), nullable=True),
        sa.Column("comment_text", sa.String(255), nullable=True),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
    )
    op.create_index("ix_notifications_recipient_id_created_at", "notifications", ["recipient_id", "created_at"])
    op.create_index("ix_notifications_recipient_id_is_read", "notifications", ["recipient_id", "is_read"])

    # ── Stories ──────────────────────────────────────────────────────
    op.create_table(
        "stories",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("media_path", sa.String(500), nullable=False),
        sa.Column("media_type", sa.String(20), nullable=False, server_default="photo"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_stories_user_id_expires_at", "stories", ["user_id", "expires_at"])
    op.create_index("ix_stories_expires_at", "stories", ["expires_at"])


def downgrade() -> None:
    op.drop_table("stories")
    op.drop_table("notifications")
    op.drop_table("saved_posts")

