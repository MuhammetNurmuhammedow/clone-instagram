"""
Pydantic v2 Schemas
"""
from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel, EmailStr, Field, field_validator, ConfigDict


# ─────────────────────────── Auth Schemas ───────────────────────────────

class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=30, pattern=r"^[a-zA-Z0-9_\.]+$")
    email: EmailStr
    full_name: str = Field(..., min_length=1, max_length=100)
    password: str = Field(..., min_length=8, max_length=128)


class LoginRequest(BaseModel):
    username: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class RefreshRequest(BaseModel):
    refresh_token: str


# ─────────────────────────── User Schemas ───────────────────────────────

class UserPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    full_name: Optional[str] = ""
    bio: Optional[str] = None
    avatar_url: Optional[str] = None
    is_private: bool = False
    created_at: Optional[datetime] = None

    @field_validator("avatar_url", mode="before")
    @classmethod
    def format_avatar_url(cls, v):
        if not v:
            return None
        if isinstance(v, str) and not v.startswith("http://") and not v.startswith("https://"):
            from app.core.config import settings
            clean = v.lstrip("/")
            if clean.startswith("media/"):
                clean = clean[len("media/"):].lstrip("/")
            return f"{settings.MEDIA_URL}/{clean}"
        return v


class UserProfile(UserPublic):
    follower_count: int = 0
    following_count: int = 0
    post_count: int = 0
    is_following: bool = False
    is_followed_by: bool = False
    is_mutual: bool = False
    is_blocked_by_me: bool = False
    is_blocked_by_other: bool = False


class BlockResponse(BaseModel):
    is_blocked: bool
    message: str


class UpdateProfileRequest(BaseModel):
    full_name: Optional[str] = Field(None, max_length=100)
    bio: Optional[str] = Field(None, max_length=150)
    is_private: Optional[bool] = None


# ─────────────────────────── Post Schemas ───────────────────────────────

class PostMediaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    original_path: Optional[str] = None
    small_path: Optional[str] = None
    medium_path: Optional[str] = None
    large_path: Optional[str] = None
    thumbnail_path: Optional[str] = None
    width: Optional[int] = None
    height: Optional[int] = None
    mime_type: str


class VideoVariantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    resolution: str
    hls_path: str
    master_path: str
    width: int
    height: int
    bitrate_kbps: int


class PostOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    caption: Optional[str] = None
    post_type: str
    status: str
    like_count: int
    comment_count: int
    created_at: datetime
    author: Optional[UserPublic] = None
    media: List[PostMediaOut] = []
    video_variants: List[VideoVariantOut] = []
    is_liked: bool = False
    is_saved: bool = False
    hashtags: List[str] = []


class CreatePostRequest(BaseModel):
    caption: Optional[str] = Field(None, max_length=2200)


class UpdatePostRequest(BaseModel):
    caption: Optional[str] = Field(None, max_length=2200)


class FeedResponse(BaseModel):
    posts: List[PostOut]
    next_cursor: Optional[float] = None
    has_more: bool


class SaveResponse(BaseModel):
    is_saved: bool
    post_id: int


# ─────────────────────────── Like Schemas ───────────────────────────────

class LikeResponse(BaseModel):
    is_liked: bool
    like_count: int


# ─────────────────────────── Comment Schemas ────────────────────────────

class CommentCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=500)


class CommentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    post_id: int
    content: str
    created_at: datetime
    author: Optional[UserPublic] = None


class CommentsResponse(BaseModel):
    comments: List[CommentOut]
    next_cursor: Optional[int] = None
    has_more: bool


# ─────────────────────────── Follow Schemas ─────────────────────────────

class FollowResponse(BaseModel):
    is_following: bool
    follower_count: int


class FollowListResponse(BaseModel):
    users: List[UserPublic]
    next_cursor: Optional[int] = None
    has_more: bool


# ─────────────────────────── Search Schemas ─────────────────────────────

class SearchResponse(BaseModel):
    users: List[UserPublic] = []
    posts: List[PostOut] = []
    hashtags: List[str] = []
    query: str


# ─────────────────────────── Notification Schemas ───────────────────────

class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    recipient_id: int
    sender: UserPublic
    type: str
    post_id: Optional[int] = None
    comment_text: Optional[str] = None
    is_read: bool
    created_at: datetime


class NotificationsResponse(BaseModel):
    notifications: List[NotificationOut]
    unread_count: int


# ─────────────────────────── Story Schemas ──────────────────────────────

class StoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    author: Optional[UserPublic] = None
    media_path: str
    media_url: str
    media_type: str
    created_at: datetime
    expires_at: datetime


class StoryUserGroup(BaseModel):
    user: UserPublic
    has_unseen: bool = True
    stories: List[StoryOut]


# ─────────────────────────── Message / DM Schemas ───────────────────────

class MessageReplySnippet(BaseModel):
    """Lightweight preview of the replied-to message shown in the bubble."""
    id: int
    sender_id: int
    content: str


class MessageCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)
    reply_to_id: Optional[int] = None


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    conversation_id: int
    sender_id: int
    recipient_id: int
    content: str
    is_read: bool
    created_at: datetime
    sender: Optional[UserPublic] = None
    reply_to_id: Optional[int] = None
    reply_to: Optional[MessageReplySnippet] = None


class ConversationOut(BaseModel):
    id: int
    other_user: UserPublic
    last_message_text: Optional[str] = None
    last_message_at: datetime
    unread_count: int = 0
    is_mutual: bool = False
    has_replied: bool = False
    is_unlimited: bool = False
    messages_left: Optional[int] = None   # None if unlimited, 0..3 if quota applies
    is_blocked_by_me: bool = False
    is_blocked_by_other: bool = False


class ConversationDetailResponse(BaseModel):
    conversation_id: Optional[int] = None
    other_user: UserPublic
    is_mutual: bool
    has_replied: bool = False
    is_unlimited: bool = False
    messages_left: Optional[int] = None   # None if unlimited, 0..3 if non-mutual and no reply
    is_blocked_by_me: bool = False
    is_blocked_by_other: bool = False
    messages: List[MessageOut] = []


class SendMessageResponse(BaseModel):
    message: MessageOut
    is_mutual: bool
    has_replied: bool = False
    is_unlimited: bool = False
    messages_left: Optional[int] = None
    is_blocked_by_me: bool = False
    is_blocked_by_other: bool = False



