"""Add admin, premium fields on users, comment replies and comment likes

Revision ID: 006_admin_premium_comments
Revises: 005_message_reply
Create Date: 2026-11-26
"""
from alembic import op
import sqlalchemy as sa

revision = "006_admin_premium_comments"
down_revision = "005_message_reply"
branch_labels = None
depends_on = None


def upgrade():
    # User admin & premium fields
    op.add_column(
        "users",
        sa.Column("is_admin", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.add_column(
        "users",
        sa.Column("is_premium", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.add_column(
        "users",
        sa.Column("premium_since", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("premium_expires_at", sa.DateTime(timezone=True), nullable=True),
    )

    # Comment reply & like count fields
    op.add_column(
        "comments",
        sa.Column("parent_id", sa.BigInteger(), nullable=True),
    )
    op.create_foreign_key(
        "fk_comments_parent_id",
        "comments",
        "comments",
        ["parent_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index("ix_comments_parent_id", "comments", ["parent_id"])
    op.add_column(
        "comments",
        sa.Column("like_count", sa.Integer(), server_default="0", nullable=False),
    )

    # Comment likes table
    op.create_table(
        "comment_likes",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column("comment_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["comment_id"], ["comments.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "comment_id", name="uq_comment_likes"),
    )
    op.create_index("ix_comment_likes_comment_id", "comment_likes", ["comment_id"])
    op.create_index("ix_comment_likes_user_id", "comment_likes", ["user_id"])

    # Bootstrap first user as admin if no admin exists
    op.execute(
        """
        UPDATE users
        SET is_admin = true
        WHERE id = (SELECT id FROM users ORDER BY id ASC LIMIT 1)
          AND NOT EXISTS (SELECT 1 FROM users WHERE is_admin = true)
        """
    )


def downgrade():
    op.drop_index("ix_comment_likes_user_id", table_name="comment_likes")
    op.drop_index("ix_comment_likes_comment_id", table_name="comment_likes")
    op.drop_table("comment_likes")

    op.drop_column("comments", "like_count")
    op.drop_index("ix_comments_parent_id", table_name="comments")
    op.drop_constraint("fk_comments_parent_id", "comments", type_="foreignkey")
    op.drop_column("comments", "parent_id")

    op.drop_column("users", "premium_expires_at")
    op.drop_column("users", "premium_since")
    op.drop_column("users", "is_premium")
    op.drop_column("users", "is_admin")
