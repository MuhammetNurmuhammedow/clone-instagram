"""Initial migration - all tables, indexes, pg_trgm extension

Revision ID: 001_initial
Revises:
Create Date: 2024-01-01 00:00:00.000000
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '001_initial'
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── Enable pg_trgm ────────────────────────────────────────────────
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")

    # ── Users ────────────────────────────────────────────────────────
    op.create_table(
        "users",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("username", sa.String(30), nullable=False),
        sa.Column("email", sa.String(255), nullable=False),
        sa.Column("full_name", sa.String(100), nullable=False, server_default=""),
        sa.Column("bio", sa.Text(), nullable=True),
        sa.Column("avatar_url", sa.String(500), nullable=True),
        sa.Column("hashed_password", sa.String(255), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("is_private", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
    )
    op.create_unique_constraint("uq_users_username", "users", ["username"])
    op.create_unique_constraint("uq_users_email", "users", ["email"])
    op.create_index("ix_users_username", "users", ["username"])

    # Trigram indexes for search
    op.execute("CREATE INDEX ix_users_username_trgm ON users USING GIN (username gin_trgm_ops)")
    op.execute("CREATE INDEX ix_users_full_name_trgm ON users USING GIN (full_name gin_trgm_ops)")

    # ── Follows ───────────────────────────────────────────────────────
    op.create_table(
        "follows",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("follower_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("following_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
    )
    op.create_unique_constraint("uq_follows", "follows", ["follower_id", "following_id"])
    op.create_index("ix_follows_follower_id", "follows", ["follower_id"])
    op.create_index("ix_follows_following_id", "follows", ["following_id"])

    # ── Posts ─────────────────────────────────────────────────────────
    op.create_table(
        "posts",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("caption", sa.Text(), nullable=True),
        sa.Column("post_type", sa.Enum("photo", "video", name="posttype"), nullable=False),
        sa.Column("status", sa.Enum("processing", "ready", "failed", name="poststatus"), nullable=False, server_default="processing"),
        sa.Column("like_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("comment_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
    )
    op.create_index("ix_posts_user_id_created_at", "posts", ["user_id", sa.text("created_at DESC")])
    op.create_index("ix_posts_status_created_at", "posts", ["status", sa.text("created_at DESC")])
    op.execute("CREATE INDEX ix_posts_caption_trgm ON posts USING GIN (caption gin_trgm_ops)")

    # ── Post Media ────────────────────────────────────────────────────
    op.create_table(
        "post_media",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("post_id", sa.BigInteger(), sa.ForeignKey("posts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("file_hash", sa.String(64), nullable=False),
        sa.Column("original_path", sa.String(500), nullable=False),
        sa.Column("small_path", sa.String(500), nullable=True),
        sa.Column("medium_path", sa.String(500), nullable=True),
        sa.Column("large_path", sa.String(500), nullable=True),
        sa.Column("thumbnail_path", sa.String(500), nullable=True),
        sa.Column("width", sa.Integer(), nullable=True),
        sa.Column("height", sa.Integer(), nullable=True),
        sa.Column("size_bytes", sa.BigInteger(), nullable=True),
        sa.Column("mime_type", sa.String(100), nullable=False),
        sa.Column("order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
    )
    op.create_index("ix_post_media_post_id", "post_media", ["post_id"])

    # ── Video Variants ────────────────────────────────────────────────
    op.create_table(
        "video_variants",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("post_id", sa.BigInteger(), sa.ForeignKey("posts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("resolution", sa.Enum("360p", "720p", "2k", name="videoresolution"), nullable=False),
        sa.Column("hls_path", sa.String(500), nullable=False),
        sa.Column("master_path", sa.String(500), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("bitrate_kbps", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
    )
    op.create_unique_constraint("uq_video_variant", "video_variants", ["post_id", "resolution"])
    op.create_index("ix_video_variants_post_id", "video_variants", ["post_id"])

    # ── Likes ─────────────────────────────────────────────────────────
    op.create_table(
        "likes",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("post_id", sa.BigInteger(), sa.ForeignKey("posts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
    )
    op.create_unique_constraint("uq_likes", "likes", ["user_id", "post_id"])
    op.create_index("ix_likes_post_id", "likes", ["post_id"])
    op.create_index("ix_likes_user_id", "likes", ["user_id"])

    # ── Comments ──────────────────────────────────────────────────────
    op.create_table(
        "comments",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.BigInteger(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("post_id", sa.BigInteger(), sa.ForeignKey("posts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
    )
    op.create_index("ix_comments_post_id_created_at", "comments", ["post_id", sa.text("created_at ASC")])
    op.create_index("ix_comments_user_id", "comments", ["user_id"])

    # ── Hashtags ──────────────────────────────────────────────────────
    op.create_table(
        "hashtags",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("name", sa.String(100), nullable=False, unique=True),
        sa.Column("post_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("NOW()")),
    )
    op.create_index("ix_hashtags_name", "hashtags", ["name"])
    op.execute("CREATE INDEX ix_hashtags_name_trgm ON hashtags USING GIN (name gin_trgm_ops)")

    # ── Post Hashtags ─────────────────────────────────────────────────
    op.create_table(
        "post_hashtags",
        sa.Column("post_id", sa.BigInteger(), sa.ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("hashtag_id", sa.BigInteger(), sa.ForeignKey("hashtags.id", ondelete="CASCADE"), primary_key=True),
    )
    op.create_index("ix_post_hashtags_hashtag_id", "post_hashtags", ["hashtag_id"])

    # ── pg_trgm similarity threshold ─────────────────────────────────
    op.execute("SET pg_trgm.similarity_threshold = 0.1")


def downgrade() -> None:
    op.drop_table("post_hashtags")
    op.drop_table("hashtags")
    op.drop_table("comments")
    op.drop_table("likes")
    op.drop_table("video_variants")
    op.drop_table("post_media")
    op.drop_table("posts")
    op.drop_table("follows")
    op.drop_table("users")

    # Drop enums
    op.execute("DROP TYPE IF EXISTS videoresolution")
    op.execute("DROP TYPE IF EXISTS poststatus")
    op.execute("DROP TYPE IF EXISTS posttype")

