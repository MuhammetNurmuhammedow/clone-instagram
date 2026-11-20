"""
Like endpoints: toggle like, get like status
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete

from app.api.v1.deps import CurrentUser
from app.db.database import get_db
from app.models.models import Post, Like, PostStatus
from app.schemas.schemas import LikeResponse
from app.services import redis_service as rs

router = APIRouter(prefix="/likes", tags=["likes"])


@router.post("/{post_id}", response_model=LikeResponse)
async def toggle_like(
    post_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    # Verify post exists
    result = await db.execute(select(Post).where(Post.id == post_id, Post.status == PostStatus.ready))
    post = result.scalar_one_or_none()
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")

    # Check rate limit
    allowed = await rs.check_rate_limit(current_user.id, "like", max_requests=60)
    if not allowed:
        raise HTTPException(status_code=429, detail="Too many requests")

    # Seed Redis like_count from DB if key is missing (cold cache)
    r_count = await rs.get_like_count(post_id)
    if r_count is None:
        await rs.set_like_count(post_id, post.like_count)

    # Toggle in Redis (idempotent)
    liked_now, new_count = await rs.toggle_like(current_user.id, post_id)

    # Sync to PostgreSQL (upsert / delete)
    if liked_now:
        # Insert if not exists
        existing = await db.execute(
            select(Like).where(Like.user_id == current_user.id, Like.post_id == post_id)
        )
        if not existing.scalar_one_or_none():
            like = Like(user_id=current_user.id, post_id=post_id)
            db.add(like)
        # Update counter on post
        post.like_count = new_count
        # Queue notification (no commit yet)
        from app.services.notification_service import create_notification
        await create_notification(db, recipient_id=post.user_id, sender_id=current_user.id, type="like", post_id=post_id)
    else:
        await db.execute(
            delete(Like).where(Like.user_id == current_user.id, Like.post_id == post_id)
        )
        post.like_count = new_count

    await db.commit()
    # Invalidate post cache so feed reflects new count
    await rs.invalidate_post_cache(post_id)

    return LikeResponse(is_liked=liked_now, like_count=new_count)


@router.get("/{post_id}/status", response_model=LikeResponse)
async def like_status(
    post_id: int,
    current_user: CurrentUser,
):
    is_liked = await rs.is_post_liked(current_user.id, post_id)
    like_count = await rs.get_like_count(post_id)
    return LikeResponse(is_liked=is_liked, like_count=like_count or 0)

