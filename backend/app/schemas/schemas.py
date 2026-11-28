"""
Pydantic v2 Schemas
"""
from datetime import datetime, timezone
from typing import Optional, List
from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator, ConfigDict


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
    is_premium: bool = False
    is_admin: bool = False
    created_at: Optional[datetime] = None

    @model_validator(mode="before")
    @classmethod
    def check_premium_expiry(cls, data):
        now = datetime.now(timezone.utc)
        if isinstance(data, dict):
            if data.get("is_premium") and data.get("premium_expires_at") is not None:
                exp = data["premium_expires_at"]
                exp_dt = (
                    datetime.fromisoformat(exp.replace("Z", "+00:00"))
                    if isinstance(exp, str)
                    else exp
                )
                if exp_dt.tzinfo is None:
                    exp_dt = exp_dt.replace(tzinfo=timezone.utc)
                if exp_dt <= now:
                    return {**data, "is_premium": False}
            return data

        is_prem = bool(getattr(data, "is_premium", False))
        exp = getattr(data, "premium_expires_at", None)
        if is_prem and exp is not None:
            exp_dt = exp if exp.tzinfo is not None else exp.replace(tzinfo=timezone.utc)
            if exp_dt <= now:
                return {
                    k: (False if k == "is_premium" else getattr(data, k))
                    for k in cls.model_fields
                    if hasattr(data, k)
                }
        return data

    @field_validator("avatar_url", mode="before")
    @classmethod
    def format_avatar_url(cls, v):
        if not v:
            return None
        if isinstance(v, str) and not v.startswith("http://") and not v.startswith("https://"):
            from app.core.config import settings
            clean = v.replace("\\", "/").lstrip("/")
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
    premium_since: Optional[datetime] = None
    premium_expires_at: Optional[datetime] = None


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
    parent_id: Optional[int] = None


class CommentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    post_id: int
    parent_id: Optional[int] = None
    content: str
    like_count: int = 0
    is_liked: bool = False
    reply_count: int = 0
    replies: List["CommentOut"] = []
    created_at: datetime
    author: Optional[UserPublic] = None


CommentOut.model_rebuild()


class CommentLikeResponse(BaseModel):
    comment_id: int
    is_liked: bool
    like_count: int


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


# ─────────────────────────── Premium Schemas ────────────────────────────

class PremiumActivateRequest(BaseModel):
    plan: str = Field(default="monthly", pattern=r"^(monthly|yearly)$")


class PremiumRequestCreate(BaseModel):
    plan: str = Field(..., pattern=r"^(monthly|yearly)$")
    payment_method: str = Field(default="card", pattern=r"^(card|bank_transfer|crypto)$")
    note: Optional[str] = Field(None, max_length=500)


class PremiumRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    plan: str
    price_usd: float
    payment_method: str
    note: Optional[str] = None
    status: str
    admin_note: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    created_at: datetime


class PremiumStatusResponse(BaseModel):
    is_premium: bool
    premium_since: Optional[datetime] = None
    premium_expires_at: Optional[datetime] = None
    benefits: List[str] = []
    pending_request: Optional[PremiumRequestOut] = None


class PremiumTopPost(BaseModel):
    id: int
    caption: Optional[str] = None
    post_type: str
    like_count: int
    comment_count: int
    thumbnail_url: Optional[str] = None
    created_at: datetime


class PremiumStatsResponse(BaseModel):
    total_posts: int
    total_likes_received: int
    total_comments_received: int
    total_saves_received: int
    follower_count: int
    following_count: int
    top_posts: List[PremiumTopPost] = []


# ─────────────────────────── Admin Schemas ──────────────────────────────

class AdminStatsResponse(BaseModel):
    total_users: int
    active_users: int
    banned_users: int
    premium_users: int
    admin_users: int
    pending_premium_requests: int = 0
    total_posts: int
    ready_posts: int
    processing_posts: int
    failed_posts: int
    total_comments: int
    total_likes: int
    total_stories: int
    total_messages: int
    new_users_24h: int
    new_posts_24h: int


class AdminPremiumRequestOut(PremiumRequestOut):
    username: str
    email: str
    full_name: str
    avatar_url: Optional[str] = None
    is_premium: bool = False


class AdminPremiumRequestsResponse(BaseModel):
    requests: List[AdminPremiumRequestOut]
    total: int
    pending_count: int
    page: int
    pages: int


class AdminPremiumDecisionRequest(BaseModel):
    admin_note: Optional[str] = Field(None, max_length=300)


class AdminUserOut(BaseModel):
    id: int
    username: str
    email: str
    full_name: str
    avatar_url: Optional[str] = None
    is_active: bool
    is_admin: bool
    is_premium: bool
    premium_expires_at: Optional[datetime] = None
    created_at: datetime
    post_count: int = 0
    follower_count: int = 0


class AdminUsersResponse(BaseModel):
    users: List[AdminUserOut]
    total: int
    page: int
    pages: int


class AdminUserUpdate(BaseModel):
    is_active: Optional[bool] = None
    is_premium: Optional[bool] = None
    is_admin: Optional[bool] = None
    premium_days: Optional[int] = Field(default=30, ge=0, le=3650)


class AdminPostOut(BaseModel):
    id: int
    user_id: int
    author_username: str
    caption: Optional[str] = None
    post_type: str
    status: str
    thumbnail_url: Optional[str] = None
    like_count: int
    comment_count: int
    created_at: datetime


class AdminPostsResponse(BaseModel):
    posts: List[AdminPostOut]
    total: int
    page: int
    pages: int


class AdminCommentOut(BaseModel):
    id: int
    post_id: int
    user_id: int
    author_username: str
    content: str
    parent_id: Optional[int] = None
    like_count: int = 0
    created_at: datetime


class AdminCommentsResponse(BaseModel):
    comments: List[AdminCommentOut]
    total: int
    page: int
    pages: int



