"""
SQLAlchemy ORM Models
"""
import enum
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import (
    BigInteger, Boolean, DateTime, Enum, ForeignKey,
    Index, Integer, Numeric, String, Text, UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base


def utcnow():
    return datetime.now(timezone.utc)


# ─────────────────────────── Enums ────────────────────────────

class PostType(str, enum.Enum):
    photo = "photo"
    video = "video"


class PostStatus(str, enum.Enum):
    processing = "processing"
    ready = "ready"
    failed = "failed"


class VideoResolution(str, enum.Enum):
    r360p = "360p"
    r720p = "720p"
    r2k = "2k"


# ─────────────────────────── Models ───────────────────────────

class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(30), unique=True, nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    bio: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    avatar_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_private: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_premium: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    premium_since: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    premium_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    posts: Mapped[list["Post"]] = relationship("Post", back_populates="author", lazy="noload")
    following: Mapped[list["Follow"]] = relationship("Follow", foreign_keys="Follow.follower_id", back_populates="follower", lazy="noload")
    followers: Mapped[list["Follow"]] = relationship("Follow", foreign_keys="Follow.following_id", back_populates="following_user", lazy="noload")

    __table_args__ = (
        Index("ix_users_username_trgm", "username", postgresql_using="gin", postgresql_ops={"username": "gin_trgm_ops"}),
        Index("ix_users_full_name_trgm", "full_name", postgresql_using="gin", postgresql_ops={"full_name": "gin_trgm_ops"}),
    )


class Follow(Base):
    __tablename__ = "follows"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    follower_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    following_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    follower: Mapped["User"] = relationship("User", foreign_keys=[follower_id], back_populates="following", lazy="noload")
    following_user: Mapped["User"] = relationship("User", foreign_keys=[following_id], back_populates="followers", lazy="noload")

    __table_args__ = (
        UniqueConstraint("follower_id", "following_id", name="uq_follows"),
        Index("ix_follows_follower_id", "follower_id"),
        Index("ix_follows_following_id", "following_id"),
    )


class Block(Base):
    __tablename__ = "blocks"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    blocker_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    blocked_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    blocker: Mapped["User"] = relationship("User", foreign_keys=[blocker_id], lazy="noload")
    blocked: Mapped["User"] = relationship("User", foreign_keys=[blocked_id], lazy="noload")

    __table_args__ = (
        UniqueConstraint("blocker_id", "blocked_id", name="uq_blocks"),
        Index("ix_blocks_blocker_id", "blocker_id"),
        Index("ix_blocks_blocked_id", "blocked_id"),
    )


class Post(Base):
    __tablename__ = "posts"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    caption: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    post_type: Mapped[PostType] = mapped_column(
        Enum(PostType, values_callable=lambda x: [e.value for e in x]),
        nullable=False,
    )
    status: Mapped[PostStatus] = mapped_column(
        Enum(PostStatus, values_callable=lambda x: [e.value for e in x]),
        default=PostStatus.processing,
        nullable=False,
    )
    like_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    comment_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    author: Mapped["User"] = relationship("User", back_populates="posts", lazy="noload")
    media: Mapped[list["PostMedia"]] = relationship("PostMedia", back_populates="post", lazy="noload", cascade="all, delete-orphan")
    video_variants: Mapped[list["VideoVariant"]] = relationship("VideoVariant", back_populates="post", lazy="noload", cascade="all, delete-orphan")
    likes: Mapped[list["Like"]] = relationship("Like", back_populates="post", lazy="noload", cascade="all, delete-orphan")
    comments: Mapped[list["Comment"]] = relationship("Comment", back_populates="post", lazy="noload", cascade="all, delete-orphan")
    post_hashtags: Mapped[list["PostHashtag"]] = relationship("PostHashtag", back_populates="post", lazy="noload", cascade="all, delete-orphan")

    __table_args__ = (
        Index("ix_posts_user_id_created_at", "user_id", "created_at"),
        Index("ix_posts_status_created_at", "status", "created_at"),
        Index("ix_posts_caption_trgm", "caption", postgresql_using="gin", postgresql_ops={"caption": "gin_trgm_ops"}),
    )


class PostMedia(Base):
    __tablename__ = "post_media"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    post_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("posts.id", ondelete="CASCADE"), nullable=False)
    file_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    original_path: Mapped[str] = mapped_column(String(500), nullable=False)
    small_path: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    medium_path: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    large_path: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    thumbnail_path: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    width: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    height: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    size_bytes: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    mime_type: Mapped[str] = mapped_column(String(100), nullable=False)
    order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    post: Mapped["Post"] = relationship("Post", back_populates="media", lazy="noload")

    __table_args__ = (
        Index("ix_post_media_post_id", "post_id"),
    )


class VideoVariant(Base):
    __tablename__ = "video_variants"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    post_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("posts.id", ondelete="CASCADE"), nullable=False)
    resolution: Mapped[VideoResolution] = mapped_column(
        Enum(VideoResolution, values_callable=lambda x: [e.value for e in x]),
        nullable=False,
    )
    hls_path: Mapped[str] = mapped_column(String(500), nullable=False)   # path to .m3u8 playlist
    master_path: Mapped[str] = mapped_column(String(500), nullable=False)  # path to master.m3u8
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    bitrate_kbps: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    post: Mapped["Post"] = relationship("Post", back_populates="video_variants", lazy="noload")

    __table_args__ = (
        UniqueConstraint("post_id", "resolution", name="uq_video_variant"),
        Index("ix_video_variants_post_id", "post_id"),
    )


class Like(Base):
    __tablename__ = "likes"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    post_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("posts.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    post: Mapped["Post"] = relationship("Post", back_populates="likes", lazy="noload")

    __table_args__ = (
        UniqueConstraint("user_id", "post_id", name="uq_likes"),
        Index("ix_likes_post_id", "post_id"),
        Index("ix_likes_user_id", "user_id"),
    )


class Comment(Base):
    __tablename__ = "comments"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    post_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("posts.id", ondelete="CASCADE"), nullable=False)
    parent_id: Mapped[Optional[int]] = mapped_column(BigInteger, ForeignKey("comments.id", ondelete="CASCADE"), nullable=True)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    like_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    post: Mapped["Post"] = relationship("Post", back_populates="comments", lazy="noload")
    parent: Mapped[Optional["Comment"]] = relationship(
        "Comment", remote_side="Comment.id", foreign_keys="Comment.parent_id", lazy="noload"
    )
    likes: Mapped[list["CommentLike"]] = relationship(
        "CommentLike", back_populates="comment", lazy="noload", cascade="all, delete-orphan"
    )

    __table_args__ = (
        Index("ix_comments_post_id_created_at", "post_id", "created_at"),
        Index("ix_comments_user_id", "user_id"),
        Index("ix_comments_parent_id", "parent_id"),
    )


class CommentLike(Base):
    __tablename__ = "comment_likes"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    comment_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("comments.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    comment: Mapped["Comment"] = relationship("Comment", back_populates="likes", lazy="noload")

    __table_args__ = (
        UniqueConstraint("user_id", "comment_id", name="uq_comment_likes"),
        Index("ix_comment_likes_comment_id", "comment_id"),
        Index("ix_comment_likes_user_id", "user_id"),
    )


class Hashtag(Base):
    __tablename__ = "hashtags"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    post_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    post_hashtags: Mapped[list["PostHashtag"]] = relationship("PostHashtag", back_populates="hashtag", lazy="noload")

    __table_args__ = (
        Index("ix_hashtags_name_trgm", "name", postgresql_using="gin", postgresql_ops={"name": "gin_trgm_ops"}),
    )


class PostHashtag(Base):
    __tablename__ = "post_hashtags"

    post_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True)
    hashtag_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("hashtags.id", ondelete="CASCADE"), primary_key=True)

    post: Mapped["Post"] = relationship("Post", back_populates="post_hashtags", lazy="noload")
    hashtag: Mapped["Hashtag"] = relationship("Hashtag", back_populates="post_hashtags", lazy="noload")

    __table_args__ = (
        Index("ix_post_hashtags_hashtag_id", "hashtag_id"),
    )


class SavedPost(Base):
    __tablename__ = "saved_posts"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    post_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("posts.id", ondelete="CASCADE"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    post: Mapped["Post"] = relationship("Post", lazy="noload")

    __table_args__ = (
        UniqueConstraint("user_id", "post_id", name="uq_saved_posts"),
        Index("ix_saved_posts_user_id", "user_id"),
        Index("ix_saved_posts_post_id", "post_id"),
    )


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    recipient_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    sender_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    type: Mapped[str] = mapped_column(String(30), nullable=False)  # "like", "comment", "follow"
    post_id: Mapped[Optional[int]] = mapped_column(BigInteger, ForeignKey("posts.id", ondelete="CASCADE"), nullable=True)
    comment_text: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    sender: Mapped["User"] = relationship("User", foreign_keys=[sender_id], lazy="noload")
    post: Mapped[Optional["Post"]] = relationship("Post", foreign_keys=[post_id], lazy="noload")

    __table_args__ = (
        Index("ix_notifications_recipient_id_created_at", "recipient_id", "created_at"),
        Index("ix_notifications_recipient_id_is_read", "recipient_id", "is_read"),
    )


class Story(Base):
    __tablename__ = "stories"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    media_path: Mapped[str] = mapped_column(String(500), nullable=False)
    media_type: Mapped[str] = mapped_column(String(20), nullable=False, default="photo")  # "photo" or "video"
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    author: Mapped["User"] = relationship("User", foreign_keys=[user_id], lazy="noload")

    __table_args__ = (
        Index("ix_stories_user_id_expires_at", "user_id", "expires_at"),
        Index("ix_stories_expires_at", "expires_at"),
    )


class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user1_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    user2_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    last_message_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    last_message_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    user1: Mapped["User"] = relationship("User", foreign_keys=[user1_id], lazy="noload")
    user2: Mapped["User"] = relationship("User", foreign_keys=[user2_id], lazy="noload")
    messages: Mapped[list["Message"]] = relationship("Message", back_populates="conversation", cascade="all, delete-orphan", lazy="noload")

    __table_args__ = (
        UniqueConstraint("user1_id", "user2_id", name="uq_conversations_user1_user2"),
        Index("ix_conversations_user1_id", "user1_id"),
        Index("ix_conversations_user2_id", "user2_id"),
        Index("ix_conversations_last_message_at", "last_message_at"),
    )


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    conversation_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False)
    sender_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    recipient_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    reply_to_id: Mapped[Optional[int]] = mapped_column(BigInteger, ForeignKey("messages.id", ondelete="SET NULL"), nullable=True)

    conversation: Mapped["Conversation"] = relationship("Conversation", back_populates="messages", lazy="noload")
    sender: Mapped["User"] = relationship("User", foreign_keys=[sender_id], lazy="noload")
    recipient: Mapped["User"] = relationship("User", foreign_keys=[recipient_id], lazy="noload")
    reply_to: Mapped[Optional["Message"]] = relationship("Message", foreign_keys="Message.reply_to_id", remote_side="Message.id", lazy="noload")

    __table_args__ = (
        Index("ix_messages_conversation_id_created_at", "conversation_id", "created_at"),
        Index("ix_messages_recipient_id_is_read", "recipient_id", "is_read"),
        Index("ix_messages_sender_id", "sender_id"),
    )


class PremiumRequest(Base):
    __tablename__ = "premium_requests"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    plan: Mapped[str] = mapped_column(String(20), nullable=False)  # "monthly" or "yearly"
    price_usd: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    payment_method: Mapped[str] = mapped_column(String(50), nullable=False, default="card")
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")  # pending | approved | rejected | canceled
    admin_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    reviewed_by_id: Mapped[Optional[int]] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    user: Mapped["User"] = relationship("User", foreign_keys=[user_id], lazy="noload")
    reviewer: Mapped[Optional["User"]] = relationship("User", foreign_keys=[reviewed_by_id], lazy="noload")

    __table_args__ = (
        Index("ix_premium_requests_user_id_status", "user_id", "status"),
        Index("ix_premium_requests_status_created_at", "status", "created_at"),
    )


