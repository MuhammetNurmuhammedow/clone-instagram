"""
Follow endpoints: follow/unfollow, followers, following, suggestions, friends
Route order matters: static routes (/suggestions, /search, /me/...) MUST come before parameterized ones (/{target_user_id}).
"""
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, and_, or_
from sqlalchemy.exc import IntegrityError

from app.api.v1.deps import CurrentUser
from app.db.database import get_db
from app.models.models import Follow, User, Post
from app.schemas.schemas import FollowResponse, FollowListResponse, UserPublic
from app.services import redis_service as rs

router = APIRouter(prefix="/follows", tags=["follows"])


# ─────────────────────────────────────────────────────────────────────────────
# REUSABLE QUERY HELPERS
# ─────────────────────────────────────────────────────────────────────────────

async def _query_friends(
    user_id: int,
    db: AsyncSession,
    cursor_id: Optional[int] = None,
    limit: int = 20,
) -> FollowListResponse:
    """Mutual followers: user_id follows them AND they follow user_id back."""
    limit = min(limit, 50)
    following_subq = select(Follow.following_id).where(Follow.follower_id == user_id)

    query = (
        select(User, Follow.id.label("fid"))
        .join(Follow, and_(Follow.follower_id == User.id, Follow.following_id == user_id))
        .where(User.id.in_(following_subq))
        .order_by(Follow.id.desc())
    )
    if cursor_id:
        query = query.where(Follow.id < cursor_id)
    query = query.limit(limit + 1)

    result = await db.execute(query)
    rows = result.all()

    has_more = len(rows) > limit
    if has_more:
        rows = rows[:limit]

    users = [row[0] for row in rows]
    next_cursor = rows[-1][1] if has_more else None

    return FollowListResponse(
        users=[UserPublic.model_validate(u) for u in users],
        next_cursor=next_cursor,
        has_more=has_more,
    )


async def _query_followers(
    user_id: int,
    db: AsyncSession,
    cursor_id: Optional[int] = None,
    limit: int = 20,
) -> FollowListResponse:
    limit = min(limit, 50)
    query = (
        select(User, Follow.id.label("fid"))
        .join(Follow, and_(Follow.follower_id == User.id, Follow.following_id == user_id))
        .order_by(Follow.id.desc())
    )
    if cursor_id:
        query = query.where(Follow.id < cursor_id)
    query = query.limit(limit + 1)

    result = await db.execute(query)
    rows = result.all()

    has_more = len(rows) > limit
    if has_more:
        rows = rows[:limit]

    users = [row[0] for row in rows]
    next_cursor = rows[-1][1] if has_more else None

    return FollowListResponse(
        users=[UserPublic.model_validate(u) for u in users],
        next_cursor=next_cursor,
        has_more=has_more,
    )


async def _query_following(
    user_id: int,
    db: AsyncSession,
    cursor_id: Optional[int] = None,
    limit: int = 20,
) -> FollowListResponse:
    limit = min(limit, 50)
    query = (
        select(User, Follow.id.label("fid"))
        .join(Follow, and_(Follow.following_id == User.id, Follow.follower_id == user_id))
        .order_by(Follow.id.desc())
    )
    if cursor_id:
        query = query.where(Follow.id < cursor_id)
    query = query.limit(limit + 1)

    result = await db.execute(query)
    rows = result.all()

    has_more = len(rows) > limit
    if has_more:
        rows = rows[:limit]

    users = [row[0] for row in rows]
    next_cursor = rows[-1][1] if has_more else None

    return FollowListResponse(
        users=[UserPublic.model_validate(u) for u in users],
        next_cursor=next_cursor,
        has_more=has_more,
    )


# ─────────────────────────────────────────────────────────────────────────────
# STATIC ROUTES — must come BEFORE /{target_user_id}
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/suggestions", response_model=FollowListResponse)
async def follow_suggestions(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
    limit: int = Query(default=10, le=50),
):
    """Friends-of-friends suggestions; falls back to active users not yet followed."""
    limit = min(limit, 50)

    following_subq = (
        select(Follow.following_id)
        .where(Follow.follower_id == current_user.id)
        .scalar_subquery()
    )

    fof_ids_subq = (
        select(Follow.following_id)
        .where(
            Follow.follower_id.in_(following_subq),
            Follow.following_id != current_user.id,
            ~Follow.following_id.in_(following_subq),
        )
        .group_by(Follow.following_id)
        .order_by(func.count().desc())
        .limit(limit)
        .scalar_subquery()
    )

    result = await db.execute(
        select(User)
        .where(User.id.in_(fof_ids_subq), User.is_active == True)
        .limit(limit)
    )
    users = list(result.scalars().all())

    # Pad with other active users if not enough suggestions
    if len(users) < limit:
        already_ids = [u.id for u in users] + [current_user.id]
        pad_result = await db.execute(
            select(User)
            .where(
                User.is_active == True,
                User.id != current_user.id,
                ~User.id.in_(following_subq),
                ~User.id.in_(already_ids),
            )
            .order_by(func.random())
            .limit(limit - len(users))
        )
        users = users + list(pad_result.scalars().all())

    return FollowListResponse(
        users=[UserPublic.model_validate(u) for u in users],
        has_more=False,
    )


@router.get("/search", response_model=FollowListResponse)
async def search_users(
    current_user: CurrentUser,
    q: str = Query(..., min_length=1, max_length=100),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(default=20, le=50),
):
    """Search users by username or full_name for Friends page search."""
    q = q.strip()
    limit = min(limit, 50)

    result = await db.execute(
        select(User)
        .where(
            User.is_active == True,
            (
                User.username.ilike(f"%{q}%")
                | func.coalesce(User.full_name, "").ilike(f"%{q}%")
            ),
        )
        .order_by(User.username)
        .limit(limit)
    )
    users = result.scalars().all()

    return FollowListResponse(
        users=[UserPublic.model_validate(u) for u in users],
        has_more=False,
    )


# ── /me follow routes (token-based convenience) ──

@router.get("/me/friends", response_model=FollowListResponse)
async def get_my_friends(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
    cursor_id: Optional[int] = None,
    limit: int = Query(default=20, le=50),
):
    return await _query_friends(current_user.id, db, cursor_id, limit)


@router.get("/me/followers", response_model=FollowListResponse)
async def get_my_followers(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
    cursor_id: Optional[int] = None,
    limit: int = Query(default=20, le=50),
):
    return await _query_followers(current_user.id, db, cursor_id, limit)


@router.get("/me/following", response_model=FollowListResponse)
async def get_my_following(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
    cursor_id: Optional[int] = None,
    limit: int = Query(default=20, le=50),
):
    return await _query_following(current_user.id, db, cursor_id, limit)


# ─────────────────────────────────────────────────────────────────────────────
# PARAMETERIZED ROUTES
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/{target_user_id}", response_model=FollowResponse)
async def toggle_follow(
    target_user_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    from app.api.v1.endpoints.users import get_follow_counts_db, sync_follow_counts
    from app.models.models import PostStatus, Block

    if target_user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Kendinizi takip edemezsiniz")

    target_res = await db.execute(
        select(User).where(User.id == target_user_id, User.is_active == True)
    )
    target_user = target_res.scalar_one_or_none()
    if not target_user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")

    existing = await db.execute(
        select(Follow).where(
            Follow.follower_id == current_user.id,
            Follow.following_id == target_user_id,
        )
    )
    follow = existing.scalar_one_or_none()

    if follow:
        # Unfollow
        await db.delete(follow)
        await db.commit()

        # Clean up target's posts from follower's feed (single Redis call)
        target_posts = await db.execute(
            select(Post.id).where(Post.user_id == target_user_id)
        )
        t_pids = [row[0] for row in target_posts.all()]
        try:
            await rs.remove_posts_from_feed(current_user.id, t_pids)
        except Exception:
            pass
        is_following = False
    else:
        # Blocked in either direction → following is not allowed
        block_res = await db.execute(
            select(Block.id).where(
                or_(
                    and_(Block.blocker_id == current_user.id, Block.blocked_id == target_user_id),
                    and_(Block.blocker_id == target_user_id, Block.blocked_id == current_user.id),
                )
            ).limit(1)
        )
        if block_res.scalar_one_or_none() is not None:
            raise HTTPException(status_code=403, detail="Bu kullanıcıyı takip edemezsiniz")

        # Follow
        db.add(Follow(follower_id=current_user.id, following_id=target_user_id))
        try:
            await db.flush()
        except IntegrityError:
            # Concurrent double-click: the follow already exists
            await db.rollback()
        else:
            from app.services.notification_service import create_notification, push_notification_realtime
            await create_notification(db, recipient_id=target_user_id, sender_id=current_user.id, type="follow")
            await db.commit()
            await push_notification_realtime(target_user_id, "follow", current_user.id)

        # Fan-out: add target's recent ready posts to follower's feed
        recent = await db.execute(
            select(Post.id, Post.created_at)
            .where(Post.user_id == target_user_id, Post.status == PostStatus.ready)
            .order_by(Post.created_at.desc())
            .limit(50)
        )
        for post_id, created_at in recent.all():
            await rs.add_post_to_own_feed(current_user.id, post_id, created_at.timestamp())
        is_following = True

    # Counts always come from PostgreSQL → Redis counters can never drift
    target_counts = await get_follow_counts_db(target_user_id, db)
    me_counts = await get_follow_counts_db(current_user.id, db)
    await sync_follow_counts(target_user_id, *target_counts)
    await sync_follow_counts(current_user.id, *me_counts)
    await rs.invalidate_profile_cache(target_user_id)
    await rs.invalidate_profile_cache(current_user.id)
    return FollowResponse(is_following=is_following, follower_count=target_counts[0])


@router.get("/{user_id}/friends", response_model=FollowListResponse)
async def get_friends(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    cursor_id: Optional[int] = None,
    limit: int = Query(default=20, le=50),
):
    return await _query_friends(user_id, db, cursor_id, limit)


@router.get("/{user_id}/followers", response_model=FollowListResponse)
async def get_followers(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    cursor_id: Optional[int] = None,
    limit: int = Query(default=20, le=50),
):
    return await _query_followers(user_id, db, cursor_id, limit)


@router.get("/{user_id}/following", response_model=FollowListResponse)
async def get_following(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    cursor_id: Optional[int] = None,
    limit: int = Query(default=20, le=50),
):
    return await _query_following(user_id, db, cursor_id, limit)
