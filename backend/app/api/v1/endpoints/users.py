"""
User / Profile endpoints
Route order: /me first, then /{username} (string catch-all last).
Posts use /id/{user_id}/posts to avoid conflict with /{username}.
"""
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, delete, or_, and_
from sqlalchemy.orm import selectinload

import hashlib
from pathlib import Path
import aiofiles

from app.api.v1.deps import CurrentUser, OptionalUser
from app.core.config import settings
from app.db.database import get_db
from app.models.models import User, Post, Follow, PostStatus, Block
from app.schemas.schemas import UserProfile, UpdateProfileRequest, BlockResponse
from app.services import redis_service as rs

router = APIRouter(prefix="/users", tags=["users"])

MEDIA_ROOT = Path(settings.MEDIA_ROOT)


# ─────────────────────────── /me routes ─────────────────────────────────────

@router.get("/me", response_model=UserProfile)
async def get_me(current_user: CurrentUser, db: AsyncSession = Depends(get_db)):
    return await _build_profile(current_user, current_user.id, db)


@router.patch("/me", response_model=UserProfile)
async def update_me(
    payload: UpdateProfileRequest,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    if payload.full_name is not None:
        current_user.full_name = payload.full_name
    if payload.bio is not None:
        current_user.bio = payload.bio
    if payload.is_private is not None:
        current_user.is_private = payload.is_private

    await db.commit()
    await db.refresh(current_user)
    await rs.invalidate_profile_cache(current_user.id)
    return await _build_profile(current_user, current_user.id, db)


@router.post("/me/avatar")
async def upload_avatar(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
    file: UploadFile = File(...),
):
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Avatar too large (max 5MB)")

    file_hash = hashlib.sha256(content).hexdigest()[:16]
    avatars_dir = MEDIA_ROOT / "photos" / "avatars"
    avatars_dir.mkdir(parents=True, exist_ok=True)

    from PIL import Image
    import io

    img = Image.open(io.BytesIO(content)).convert("RGB")
    img.thumbnail((400, 400))

    out_path = avatars_dir / f"{file_hash}.webp"
    async with aiofiles.open(out_path, "wb") as f:
        buf = io.BytesIO()
        img.save(buf, format="WEBP", quality=85)
        await f.write(buf.getvalue())

    rel_path = str(out_path.relative_to(MEDIA_ROOT))
    current_user.avatar_url = rel_path
    await db.commit()
    await rs.invalidate_profile_cache(current_user.id)

    return {"avatar_url": f"{settings.MEDIA_URL}/{rel_path}"}


# ─────────────────────────── posts by user id ───────────────────────────────
# This route uses explicit /id/{user_id}/posts to avoid conflict with /{username}

@router.get("/id/{user_id}/posts")
async def get_user_posts(
    user_id: int,
    current_user: OptionalUser = None,
    db: AsyncSession = Depends(get_db),
    cursor_id: Optional[int] = None,
    limit: int = 12,
):
    limit = min(limit, 30)
    is_owner = (current_user and current_user.id == user_id)
    if is_owner:
        allowed_statuses = [PostStatus.ready, PostStatus.processing, PostStatus.failed]
    else:
        allowed_statuses = [PostStatus.ready]

    query = (
        select(Post)
        .options(selectinload(Post.media))
        .where(Post.user_id == user_id, Post.status.in_(allowed_statuses))
        .order_by(Post.id.desc())
    )
    if cursor_id:
        query = query.where(Post.id < cursor_id)
    query = query.limit(limit + 1)

    result = await db.execute(query)
    posts = result.scalars().all()

    has_more = len(posts) > limit
    if has_more:
        posts = posts[:limit]

    formatted_posts = []
    for p in posts:
        thumb = None
        if p.media:
            m = p.media[0]
            thumb_path = m.thumbnail_path or m.small_path or m.medium_path
            if thumb_path:
                thumb = f"{settings.MEDIA_URL}/{thumb_path}"
        formatted_posts.append({
            "id": p.id,
            "created_at": p.created_at.isoformat(),
            "post_type": p.post_type,
            "status": p.status,
            "thumbnail_url": thumb,
        })

    return {
        "posts": formatted_posts,
        "next_cursor": posts[-1].id if has_more else None,
        "has_more": has_more,
    }


# ─────────────────────────── Block / Unblock routes ────────────────────────
# Must come before /{username}

@router.post("/id/{target_user_id}/block", response_model=BlockResponse)
@router.post("/{target_user_id:int}/block", response_model=BlockResponse)
async def block_user(
    target_user_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    if target_user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Kendinizi engelleyemezsiniz")

    target = (
        await db.execute(select(User).where(User.id == target_user_id, User.is_active == True))
    ).scalar_one_or_none()
    if not target:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")

    existing = (
        await db.execute(
            select(Block).where(
                Block.blocker_id == current_user.id,
                Block.blocked_id == target_user_id,
            )
        )
    ).scalar_one_or_none()

    if not existing:
        db.add(Block(blocker_id=current_user.id, blocked_id=target_user_id))

        # Remove mutual follow links upon blocking
        await db.execute(
            delete(Follow).where(
                or_(
                    and_(Follow.follower_id == current_user.id, Follow.following_id == target_user_id),
                    and_(Follow.follower_id == target_user_id, Follow.following_id == current_user.id),
                )
            )
        )
        await db.commit()
        await rs.invalidate_profile_cache(current_user.id)
        await rs.invalidate_profile_cache(target_user_id)

    return BlockResponse(is_blocked=True, message="Kullanıcı engellendi")


@router.post("/id/{target_user_id}/unblock", response_model=BlockResponse)
@router.post("/{target_user_id:int}/unblock", response_model=BlockResponse)
@router.delete("/id/{target_user_id}/block", response_model=BlockResponse)
@router.delete("/{target_user_id:int}/block", response_model=BlockResponse)
async def unblock_user(
    target_user_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    await db.execute(
        delete(Block).where(
            Block.blocker_id == current_user.id,
            Block.blocked_id == target_user_id,
        )
    )
    await db.commit()
    await rs.invalidate_profile_cache(current_user.id)
    await rs.invalidate_profile_cache(target_user_id)
    return BlockResponse(is_blocked=False, message="Engelleme kaldırıldı")


# ─────────────────────────── /{username} catch-all ─────────────────────────
# Must be last to avoid shadowing other routes

@router.get("/{username}", response_model=UserProfile)
async def get_profile(
    username: str,
    current_user: OptionalUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(User).where(User.username == username, User.is_active == True)
    )
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Try cache
    cached = await rs.get_cached_profile(user.id)
    if cached:
        if current_user:
            cached["is_following"] = await _is_following(current_user.id, user.id, db)
            cached["is_followed_by"] = await _is_following(user.id, current_user.id, db)
            cached["is_mutual"] = cached["is_following"] and cached["is_followed_by"]
            cached["is_blocked_by_me"] = await _is_blocked(current_user.id, user.id, db)
            cached["is_blocked_by_other"] = await _is_blocked(user.id, current_user.id, db)
        else:
            cached["is_following"] = False
            cached["is_followed_by"] = False
            cached["is_mutual"] = False
            cached["is_blocked_by_me"] = False
            cached["is_blocked_by_other"] = False
        return cached

    profile = await _build_profile(user, current_user.id if current_user else None, db)
    await rs.cache_profile(user.id, profile.model_dump(mode="json") if hasattr(profile, "model_dump") else profile)
    return profile


# ─────────────────────────── helpers ────────────────────────────────────────

async def _is_following(follower_id: int, following_id: int, db: AsyncSession) -> bool:
    result = await db.execute(
        select(Follow).where(
            Follow.follower_id == follower_id, Follow.following_id == following_id
        )
    )
    return result.scalar_one_or_none() is not None


async def _is_blocked(blocker_id: int, blocked_id: int, db: AsyncSession) -> bool:
    result = await db.execute(
        select(Block.id).where(
            Block.blocker_id == blocker_id, Block.blocked_id == blocked_id
        )
    )
    return result.scalar_one_or_none() is not None


async def _build_profile(user: User, viewer_id: Optional[int], db: AsyncSession) -> UserProfile:
    # Get counts from Redis; if zero fall back to DB (handles cold start / existing data)
    redis_counts = await rs.get_follow_counts(user.id)
    follower_count = redis_counts["follower_count"]
    following_count = redis_counts["following_count"]

    # DB fallback when Redis has no data yet
    if follower_count == 0:
        fc_res = await db.execute(
            select(func.count(Follow.id)).where(Follow.following_id == user.id)
        )
        db_fc = fc_res.scalar_one() or 0
        if db_fc > 0:
            follower_count = db_fc
            await rs.set_follower_count(user.id, db_fc)

    if following_count == 0:
        fg_res = await db.execute(
            select(func.count(Follow.id)).where(Follow.follower_id == user.id)
        )
        db_fg = fg_res.scalar_one() or 0
        if db_fg > 0:
            following_count = db_fg
            await rs.set_following_count(user.id, db_fg)

    post_count_result = await db.execute(
        select(func.count(Post.id)).where(Post.user_id == user.id, Post.status == PostStatus.ready)
    )
    post_count = post_count_result.scalar_one() or 0

    is_following = False
    is_followed_by = False
    is_blocked_by_me = False
    is_blocked_by_other = False
    if viewer_id and viewer_id != user.id:
        is_following = await _is_following(viewer_id, user.id, db)
        is_followed_by = await _is_following(user.id, viewer_id, db)
        is_blocked_by_me = await _is_blocked(viewer_id, user.id, db)
        is_blocked_by_other = await _is_blocked(user.id, viewer_id, db)

    return UserProfile(
        id=user.id,
        username=user.username,
        full_name=user.full_name,
        bio=user.bio,
        avatar_url=f"{settings.MEDIA_URL}/{user.avatar_url}" if user.avatar_url else None,
        is_private=user.is_private,
        created_at=user.created_at,
        follower_count=follower_count,
        following_count=following_count,
        post_count=post_count,
        is_following=is_following,
        is_followed_by=is_followed_by,
        is_mutual=is_following and is_followed_by,
        is_blocked_by_me=is_blocked_by_me,
        is_blocked_by_other=is_blocked_by_other,
    )
