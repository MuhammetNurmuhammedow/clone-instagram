"""
Like endpoints: toggle like, get like status

PostgreSQL is the source of truth (likes table + posts.like_count, updated atomically).
Redis is only a mirror used for fast batch reads (feed is_liked / like counts),
so a Redis flush or restart can never corrupt like counts anymore.
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete, update, func
from sqlalchemy.dialects.postgresql import insert as pg_insert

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
    result = await db.execute(
        select(Post.id, Post.user_id, Post.like_count).where(Post.id == post_id, Post.status == PostStatus.ready)
    )
    post_row = result.first()
    if not post_row:
        raise HTTPException(status_code=404, detail="Post not found")
    post_owner_id = post_row.user_id

    # Check rate limit
    allowed = await rs.check_rate_limit(current_user.id, "like", max_requests=60)
    if not allowed:
        raise HTTPException(status_code=429, detail="Too many requests")

    existing = await db.execute(
        select(Like.id).where(Like.user_id == current_user.id, Like.post_id == post_id)
    )
    already_liked = existing.scalar_one_or_none() is not None

    if already_liked:
        # Unlike
        await db.execute(
            delete(Like).where(Like.user_id == current_user.id, Like.post_id == post_id)
        )
        res = await db.execute(
            update(Post)
            .where(Post.id == post_id)
            .values(like_count=func.greatest(Post.like_count - 1, 0))
            .returning(Post.like_count)
        )
        new_count = res.scalar_one()
        liked_now = False
    else:
        # Like (ON CONFLICT protects against double-click races)
        ins = await db.execute(
            pg_insert(Like)
            .values(user_id=current_user.id, post_id=post_id)
            .on_conflict_do_nothing(constraint="uq_likes")
            .returning(Like.id)
        )
        inserted = ins.scalar_one_or_none() is not None
        if inserted:
            res = await db.execute(
                update(Post)
                .where(Post.id == post_id)
                .values(like_count=Post.like_count + 1)
                .returning(Post.like_count)
            )
            new_count = res.scalar_one()
            from app.services.notification_service import create_notification
            await create_notification(
                db, recipient_id=post_owner_id, sender_id=current_user.id, type="like", post_id=post_id
            )
        else:
            new_count = post_row.like_count
        liked_now = True

    await db.commit()

    if liked_now:
        from app.services.notification_service import push_notification_realtime
        await push_notification_realtime(post_owner_id, "like", current_user.id)

    # Mirror into Redis + drop cached post JSON
    try:
        await rs.sync_like_state(current_user.id, post_id, liked_now, new_count)
    except Exception:
        pass
    await rs.invalidate_post_cache(post_id)

    return LikeResponse(is_liked=liked_now, like_count=new_count)


@router.get("/{post_id}/status", response_model=LikeResponse)
async def like_status(
    post_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    count_res = await db.execute(select(Post.like_count).where(Post.id == post_id))
    like_count = count_res.scalar_one_or_none()
    if like_count is None:
        raise HTTPException(status_code=404, detail="Post not found")
    liked_res = await db.execute(
        select(Like.id).where(Like.user_id == current_user.id, Like.post_id == post_id)
    )
    return LikeResponse(is_liked=liked_res.scalar_one_or_none() is not None, like_count=like_count)
