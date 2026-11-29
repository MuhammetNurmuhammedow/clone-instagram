"""
Admin Panel endpoints: platform KPIs, user moderation/premium/admin management, post & comment moderation
"""
import math
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.deps import AdminUser, is_user_premium
from app.core.config import settings
from app.db.database import get_db
from app.models.models import (
    Comment,
    Follow,
    Like,
    Message,
    Post,
    PostStatus,
    PremiumRequest,
    Story,
    User,
)
from app.schemas.schemas import (
    AdminCommentOut,
    AdminCommentsResponse,
    AdminPostOut,
    AdminPostsResponse,
    AdminPremiumDecisionRequest,
    AdminPremiumRequestOut,
    AdminPremiumRequestsResponse,
    AdminStatsResponse,
    AdminUserOut,
    AdminUserUpdate,
    AdminUsersResponse,
)
from app.services import redis_service as rs
from app.services.notification_service import create_notification, push_notification_realtime

router = APIRouter(prefix="/admin", tags=["admin"])
MEDIA_ROOT = Path(settings.MEDIA_ROOT)


def _media_url(path: Optional[str]) -> Optional[str]:
    if not path:
        return None
    if path.startswith("http://") or path.startswith("https://"):
        return path
    clean = path.replace("\\", "/").lstrip("/")
    if clean.startswith("media/"):
        clean = clean[len("media/"):].lstrip("/")
    return f"{settings.MEDIA_URL}/{clean}"


@router.get("/stats", response_model=AdminStatsResponse)
async def get_admin_stats(
    _admin: AdminUser,
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    since_24h = now - timedelta(hours=24)

    total_users = (await db.execute(select(func.count(User.id)))).scalar_one() or 0
    active_users = (
        await db.execute(select(func.count(User.id)).where(User.is_active == True))
    ).scalar_one() or 0
    banned_users = total_users - active_users
    premium_users = (
        await db.execute(
            select(func.count(User.id)).where(
                User.is_premium == True,
                or_(User.premium_expires_at.is_(None), User.premium_expires_at > now),
            )
        )
    ).scalar_one() or 0
    admin_users = (
        await db.execute(select(func.count(User.id)).where(User.is_admin == True))
    ).scalar_one() or 0

    total_posts = (await db.execute(select(func.count(Post.id)))).scalar_one() or 0
    ready_posts = (
        await db.execute(select(func.count(Post.id)).where(Post.status == PostStatus.ready))
    ).scalar_one() or 0
    processing_posts = (
        await db.execute(select(func.count(Post.id)).where(Post.status == PostStatus.processing))
    ).scalar_one() or 0
    failed_posts = (
        await db.execute(select(func.count(Post.id)).where(Post.status == PostStatus.failed))
    ).scalar_one() or 0

    total_comments = (await db.execute(select(func.count(Comment.id)))).scalar_one() or 0
    total_likes = (await db.execute(select(func.count(Like.id)))).scalar_one() or 0
    total_stories = (await db.execute(select(func.count(Story.id)))).scalar_one() or 0
    total_messages = (await db.execute(select(func.count(Message.id)))).scalar_one() or 0

    new_users_24h = (
        await db.execute(select(func.count(User.id)).where(User.created_at >= since_24h))
    ).scalar_one() or 0
    new_posts_24h = (
        await db.execute(select(func.count(Post.id)).where(Post.created_at >= since_24h))
    ).scalar_one() or 0
    pending_premium_requests = (
        await db.execute(select(func.count(PremiumRequest.id)).where(PremiumRequest.status == "pending"))
    ).scalar_one() or 0

    return AdminStatsResponse(
        total_users=total_users,
        active_users=active_users,
        banned_users=banned_users,
        premium_users=premium_users,
        admin_users=admin_users,
        pending_premium_requests=pending_premium_requests,
        total_posts=total_posts,
        ready_posts=ready_posts,
        processing_posts=processing_posts,
        failed_posts=failed_posts,
        total_comments=total_comments,
        total_likes=total_likes,
        total_stories=total_stories,
        total_messages=total_messages,
        new_users_24h=new_users_24h,
        new_posts_24h=new_posts_24h,
    )


@router.get("/users", response_model=AdminUsersResponse)
async def list_admin_users(
    _admin: AdminUser,
    db: AsyncSession = Depends(get_db),
    q: Optional[str] = Query(None, max_length=100),
    filter: str = Query("all", pattern=r"^(all|premium|banned|admin)$"),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=50),
):
    now = datetime.now(timezone.utc)
    conditions = []
    if q and q.strip():
        term = f"%{q.strip()}%"
        conditions.append(
            or_(
                User.username.ilike(term),
                User.email.ilike(term),
                User.full_name.ilike(term),
            )
        )
    if filter == "premium":
        conditions.append(User.is_premium == True)
        conditions.append(or_(User.premium_expires_at.is_(None), User.premium_expires_at > now))
    elif filter == "banned":
        conditions.append(User.is_active == False)
    elif filter == "admin":
        conditions.append(User.is_admin == True)

    count_q = select(func.count(User.id))
    list_q = select(User).order_by(User.id.desc())
    for cond in conditions:
        count_q = count_q.where(cond)
        list_q = list_q.where(cond)

    total = (await db.execute(count_q)).scalar_one() or 0
    pages = max(1, math.ceil(total / limit))
    offset = (page - 1) * limit

    users = list((await db.execute(list_q.offset(offset).limit(limit))).scalars().all())
    u_ids = [u.id for u in users]

    post_counts: dict[int, int] = {}
    follower_counts: dict[int, int] = {}
    if u_ids:
        pc_res = await db.execute(
            select(Post.user_id, func.count(Post.id))
            .where(Post.user_id.in_(u_ids))
            .group_by(Post.user_id)
        )
        post_counts = {uid: cnt for uid, cnt in pc_res.all()}

        fc_res = await db.execute(
            select(Follow.following_id, func.count(Follow.id))
            .where(Follow.following_id.in_(u_ids))
            .group_by(Follow.following_id)
        )
        follower_counts = {uid: cnt for uid, cnt in fc_res.all()}

    out = [
        AdminUserOut(
            id=u.id,
            username=u.username,
            email=u.email,
            full_name=u.full_name,
            avatar_url=_media_url(u.avatar_url),
            is_active=u.is_active,
            is_admin=u.is_admin,
            is_premium=is_user_premium(u),
            premium_expires_at=u.premium_expires_at,
            created_at=u.created_at,
            post_count=post_counts.get(u.id, 0),
            follower_count=follower_counts.get(u.id, 0),
        )
        for u in users
    ]

    return AdminUsersResponse(users=out, total=total, page=page, pages=pages)


@router.patch("/users/{user_id}", response_model=AdminUserOut)
async def update_admin_user(
    user_id: int,
    payload: AdminUserUpdate,
    admin: AdminUser,
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(User).where(User.id == user_id))
    user = res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")

    if user.id == admin.id:
        if payload.is_active is False:
            raise HTTPException(status_code=400, detail="Kendi hesabınızı devre dışı bırakamazsınız")
        if payload.is_admin is False:
            raise HTTPException(status_code=400, detail="Kendi admin yetkinizi kaldıramazsınız")

    if payload.is_active is not None:
        user.is_active = payload.is_active
    if payload.is_admin is not None:
        user.is_admin = payload.is_admin
    if payload.is_premium is not None:
        now = datetime.now(timezone.utc)
        if payload.is_premium:
            was_active = is_user_premium(user)
            days = payload.premium_days if payload.premium_days and payload.premium_days > 0 else 30
            max_expiry = now + timedelta(days=365 * 5)
            user.is_premium = True
            if not was_active:
                user.premium_since = now
                user.premium_expires_at = min(now + timedelta(days=days), max_expiry)
            elif user.premium_expires_at is not None:
                user.premium_expires_at = min(user.premium_expires_at + timedelta(days=days), max_expiry)
        else:
            user.is_premium = False
            user.premium_since = None
            user.premium_expires_at = None

    await db.commit()
    await db.refresh(user)
    await rs.invalidate_profile_cache(user.id)
    if payload.is_premium is not None:
        p_ids_res = await db.execute(select(Post.id).where(Post.user_id == user.id))
        for pid in p_ids_res.scalars().all():
            await rs.invalidate_post_cache(pid)

    pc = (await db.execute(select(func.count(Post.id)).where(Post.user_id == user.id))).scalar_one() or 0
    fc = (await db.execute(select(func.count(Follow.id)).where(Follow.following_id == user.id))).scalar_one() or 0

    return AdminUserOut(
        id=user.id,
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        avatar_url=_media_url(user.avatar_url),
        is_active=user.is_active,
        is_admin=user.is_admin,
        is_premium=is_user_premium(user),
        premium_expires_at=user.premium_expires_at,
        created_at=user.created_at,
        post_count=pc,
        follower_count=fc,
    )


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_admin_user(
    user_id: int,
    admin: AdminUser,
    db: AsyncSession = Depends(get_db),
):
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="Kendi hesabınızı silemezsiniz")

    res = await db.execute(select(User).where(User.id == user_id))
    user = res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")

    await db.delete(user)
    await db.commit()
    await rs.invalidate_profile_cache(user_id)


@router.get("/posts", response_model=AdminPostsResponse)
async def list_admin_posts(
    _admin: AdminUser,
    db: AsyncSession = Depends(get_db),
    q: Optional[str] = Query(None, max_length=100),
    status_filter: str = Query("all", alias="status", pattern=r"^(all|ready|processing|failed)$"),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=50),
):
    conditions = []
    if status_filter != "all":
        conditions.append(Post.status == PostStatus(status_filter))
    if q and q.strip():
        term = f"%{q.strip()}%"
        conditions.append(or_(Post.caption.ilike(term), User.username.ilike(term)))

    count_q = select(func.count(Post.id)).join(User, User.id == Post.user_id)
    list_q = (
        select(Post)
        .join(User, User.id == Post.user_id)
        .options(selectinload(Post.author), selectinload(Post.media))
        .order_by(Post.id.desc())
    )
    for cond in conditions:
        count_q = count_q.where(cond)
        list_q = list_q.where(cond)

    total = (await db.execute(count_q)).scalar_one() or 0
    pages = max(1, math.ceil(total / limit))
    offset = (page - 1) * limit

    posts = list((await db.execute(list_q.offset(offset).limit(limit))).scalars().all())
    out = []
    for p in posts:
        thumb = None
        if p.media:
            m = p.media[0]
            thumb = _media_url(m.thumbnail_path or m.small_path or m.medium_path or m.original_path)
        out.append(
            AdminPostOut(
                id=p.id,
                user_id=p.user_id,
                author_username=p.author.username if p.author else f"user#{p.user_id}",
                caption=p.caption,
                post_type=p.post_type.value if hasattr(p.post_type, "value") else str(p.post_type),
                status=p.status.value if hasattr(p.status, "value") else str(p.status),
                thumbnail_url=thumb,
                like_count=p.like_count,
                comment_count=p.comment_count,
                created_at=p.created_at,
            )
        )

    return AdminPostsResponse(posts=out, total=total, page=page, pages=pages)


@router.delete("/posts/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_admin_post(
    post_id: int,
    _admin: AdminUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Post)
        .options(selectinload(Post.media), selectinload(Post.video_variants))
        .where(Post.id == post_id)
    )
    post = result.scalar_one_or_none()
    if not post:
        raise HTTPException(status_code=404, detail="Gönderi bulunamadı")

    author_id = post.user_id

    # Clean up disk files
    try:
        for sub in ("hls", "photos"):
            d = MEDIA_ROOT / sub / str(post_id)
            if d.exists() and d.is_dir():
                shutil.rmtree(d, ignore_errors=True)
        for m in (post.media or []):
            for path_attr in (m.original_path, m.small_path, m.medium_path, m.large_path, m.thumbnail_path):
                if path_attr:
                    full_p = MEDIA_ROOT / path_attr
                    if full_p.exists() and full_p.is_file():
                        full_p.unlink(missing_ok=True)
    except Exception:
        pass

    # Remove from follower feeds
    try:
        followers_res = await db.execute(select(Follow.follower_id).where(Follow.following_id == author_id))
        f_ids = [r[0] for r in followers_res.all()] + [author_id]
        await rs.remove_from_feeds(f_ids, post_id)
    except Exception:
        pass

    await db.delete(post)
    await db.commit()
    await rs.purge_post_keys(post_id)
    await rs.invalidate_profile_cache(author_id)


@router.get("/comments", response_model=AdminCommentsResponse)
async def list_admin_comments(
    _admin: AdminUser,
    db: AsyncSession = Depends(get_db),
    q: Optional[str] = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=50),
):
    conditions = []
    if q and q.strip():
        term = f"%{q.strip()}%"
        conditions.append(or_(Comment.content.ilike(term), User.username.ilike(term)))

    count_q = select(func.count(Comment.id)).join(User, User.id == Comment.user_id)
    list_q = (
        select(Comment, User.username)
        .join(User, User.id == Comment.user_id)
        .order_by(Comment.id.desc())
    )
    for cond in conditions:
        count_q = count_q.where(cond)
        list_q = list_q.where(cond)

    total = (await db.execute(count_q)).scalar_one() or 0
    pages = max(1, math.ceil(total / limit))
    offset = (page - 1) * limit

    rows = (await db.execute(list_q.offset(offset).limit(limit))).all()
    out = [
        AdminCommentOut(
            id=c.id,
            post_id=c.post_id,
            user_id=c.user_id,
            author_username=username,
            content=c.content,
            parent_id=c.parent_id,
            like_count=c.like_count,
            created_at=c.created_at,
        )
        for c, username in rows
    ]
    return AdminCommentsResponse(comments=out, total=total, page=page, pages=pages)


@router.delete("/comments/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_admin_comment(
    comment_id: int,
    _admin: AdminUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Comment).where(Comment.id == comment_id))
    comment = result.scalar_one_or_none()
    if not comment:
        raise HTTPException(status_code=404, detail="Yorum bulunamadı")

    post_id = comment.post_id
    child_count_res = await db.execute(
        select(func.count(Comment.id)).where(Comment.parent_id == comment_id)
    )
    total_removed = 1 + (child_count_res.scalar_one() or 0)

    await db.delete(comment)
    res = await db.execute(
        update(Post)
        .where(Post.id == post_id)
        .values(comment_count=func.greatest(Post.comment_count - total_removed, 0))
        .returning(Post.comment_count)
    )
    new_count = res.scalar_one_or_none()
    await db.commit()

    if new_count is not None:
        try:
            await rs.set_comment_count(post_id, new_count)
        except Exception:
            pass
    await rs.invalidate_post_cache(post_id)


# ─────────────────────────── Premium Requests Moderation ───────────────────

def _to_admin_req_out(req: PremiumRequest, user: User) -> AdminPremiumRequestOut:
    return AdminPremiumRequestOut(
        id=req.id,
        user_id=req.user_id,
        plan=req.plan,
        price_usd=float(req.price_usd),
        payment_method=req.payment_method,
        note=req.note,
        status=req.status,
        admin_note=req.admin_note,
        reviewed_at=req.reviewed_at,
        created_at=req.created_at,
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        avatar_url=_media_url(user.avatar_url),
        is_premium=is_user_premium(user),
    )


@router.get("/premium-requests", response_model=AdminPremiumRequestsResponse)
async def list_admin_premium_requests(
    _admin: AdminUser,
    db: AsyncSession = Depends(get_db),
    status_filter: str = Query("pending", alias="status", pattern=r"^(all|pending|approved|rejected|canceled)$"),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=50),
):
    conditions = []
    if status_filter != "all":
        conditions.append(PremiumRequest.status == status_filter)

    count_q = select(func.count(PremiumRequest.id)).join(User, User.id == PremiumRequest.user_id)
    list_q = (
        select(PremiumRequest, User)
        .join(User, User.id == PremiumRequest.user_id)
        .order_by(PremiumRequest.id.desc())
    )
    for cond in conditions:
        count_q = count_q.where(cond)
        list_q = list_q.where(cond)

    total = (await db.execute(count_q)).scalar_one() or 0
    pending_count = (
        await db.execute(select(func.count(PremiumRequest.id)).where(PremiumRequest.status == "pending"))
    ).scalar_one() or 0
    pages = max(1, math.ceil(total / limit))
    offset = (page - 1) * limit

    rows = (await db.execute(list_q.offset(offset).limit(limit))).all()
    out = [_to_admin_req_out(req, usr) for req, usr in rows]

    return AdminPremiumRequestsResponse(
        requests=out,
        total=total,
        pending_count=pending_count,
        page=page,
        pages=pages,
    )


@router.post("/premium-requests/{request_id}/approve", response_model=AdminPremiumRequestOut)
async def approve_premium_request(
    request_id: int,
    admin: AdminUser,
    payload: Optional[AdminPremiumDecisionRequest] = Body(default=None),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(PremiumRequest, User)
        .join(User, User.id == PremiumRequest.user_id)
        .where(PremiumRequest.id == request_id)
    )
    row = res.first()
    if not row:
        raise HTTPException(status_code=404, detail="Premium talebi bulunamadı")
    req, target_user = row
    if req.status != "pending":
        raise HTTPException(status_code=400, detail="Yalnızca beklemedeki talepler onaylanabilir")

    now = datetime.now(timezone.utc)
    days = 365 if req.plan == "yearly" else 30
    max_expiry = now + timedelta(days=365 * 5)

    was_active = is_user_premium(target_user)
    target_user.is_premium = True
    if not was_active:
        target_user.premium_since = now
        target_user.premium_expires_at = min(now + timedelta(days=days), max_expiry)
    elif target_user.premium_expires_at is not None:
        target_user.premium_expires_at = min(target_user.premium_expires_at + timedelta(days=days), max_expiry)

    req.status = "approved"
    req.reviewed_by_id = admin.id
    req.reviewed_at = now
    req.admin_note = payload.admin_note.strip() if (payload and payload.admin_note) else None

    await create_notification(
        db,
        recipient_id=target_user.id,
        sender_id=admin.id,
        type="premium_approved",
        comment_text="$39.99 Yıllık" if req.plan == "yearly" else "$4.99 Aylık",
    )

    await db.commit()
    await db.refresh(req)
    await db.refresh(target_user)
    await push_notification_realtime(target_user.id, "premium_approved", admin.id)
    await rs.invalidate_profile_cache(target_user.id)
    p_ids_res = await db.execute(select(Post.id).where(Post.user_id == target_user.id))
    for pid in p_ids_res.scalars().all():
        await rs.invalidate_post_cache(pid)

    return _to_admin_req_out(req, target_user)


@router.post("/premium-requests/{request_id}/reject", response_model=AdminPremiumRequestOut)
async def reject_premium_request(
    request_id: int,
    admin: AdminUser,
    payload: Optional[AdminPremiumDecisionRequest] = Body(default=None),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(PremiumRequest, User)
        .join(User, User.id == PremiumRequest.user_id)
        .where(PremiumRequest.id == request_id)
    )
    row = res.first()
    if not row:
        raise HTTPException(status_code=404, detail="Premium talebi bulunamadı")
    req, target_user = row
    if req.status != "pending":
        raise HTTPException(status_code=400, detail="Yalnızca beklemedeki talepler reddedilebilir")

    now = datetime.now(timezone.utc)
    req.status = "rejected"
    req.reviewed_by_id = admin.id
    req.reviewed_at = now
    req.admin_note = payload.admin_note.strip() if (payload and payload.admin_note) else None

    await create_notification(
        db,
        recipient_id=target_user.id,
        sender_id=admin.id,
        type="premium_rejected",
        comment_text=req.admin_note or "Talebiniz onaylanmadı.",
    )

    await db.commit()
    await db.refresh(req)
    await push_notification_realtime(target_user.id, "premium_rejected", admin.id)
    return _to_admin_req_out(req, target_user)
