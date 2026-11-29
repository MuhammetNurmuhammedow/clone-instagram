"""
Premium Account endpoints: status, USD request workflow, admin-only direct activation, cancel, and creator analytics
"""
from datetime import datetime, timedelta, timezone
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.deps import CurrentUser, is_user_premium
from app.core.config import settings
from app.db.database import get_db
from app.models.models import Follow, Post, PostStatus, PremiumRequest, SavedPost, User
from app.schemas.schemas import (
    PremiumActivateRequest,
    PremiumRequestCreate,
    PremiumRequestOut,
    PremiumStatsResponse,
    PremiumStatusResponse,
    PremiumTopPost,
)
from app.services import redis_service as rs
from app.services.notification_service import create_notification, push_notification_realtime

router = APIRouter(prefix="/premium", tags=["premium"])

MAX_PREMIUM_DAYS = 365 * 5
PLAN_PRICES_USD = {"monthly": 4.99, "yearly": 39.99}
PLAN_DAYS = {"monthly": 30, "yearly": 365}

PREMIUM_BENEFITS = [
    "Karşılıklı takip olmadan sınırsız Direkt Mesaj (3 mesaj limiti kalkar)",
    "Profilde, gönderilerde ve yorumlarda altın Premium rozeti",
    "48 saate kadar aktif kalan hikayeler ve 100MB'a kadar hikaye yükleme limiti",
    "Gelişmiş içerik ve profil etkileşim istatistikleri",
]


async def _invalidate_user_post_caches(user_id: int, db: AsyncSession) -> None:
    res = await db.execute(select(Post.id).where(Post.user_id == user_id))
    for pid in res.scalars().all():
        await rs.invalidate_post_cache(pid)


def _media_url(path: str | None) -> str | None:
    if not path:
        return None
    if path.startswith("http://") or path.startswith("https://"):
        return path
    clean = path.replace("\\", "/").lstrip("/")
    if clean.startswith("media/"):
        clean = clean[len("media/"):].lstrip("/")
    return f"{settings.MEDIA_URL}/{clean}"


@router.get("/status", response_model=PremiumStatusResponse)
async def get_premium_status(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    active = is_user_premium(current_user)
    pending_res = await db.execute(
        select(PremiumRequest)
        .where(PremiumRequest.user_id == current_user.id, PremiumRequest.status == "pending")
        .order_by(PremiumRequest.id.desc())
        .limit(1)
    )
    pending_req = pending_res.scalar_one_or_none()
    return PremiumStatusResponse(
        is_premium=active,
        premium_since=current_user.premium_since if active else None,
        premium_expires_at=current_user.premium_expires_at if active else None,
        benefits=PREMIUM_BENEFITS,
        pending_request=PremiumRequestOut.model_validate(pending_req) if pending_req else None,
    )


@router.post("/requests", response_model=PremiumRequestOut, status_code=status.HTTP_201_CREATED)
async def create_premium_request(
    payload: PremiumRequestCreate,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    if is_user_premium(current_user) and current_user.premium_expires_at is None:
        raise HTTPException(status_code=400, detail="Süresiz Premium üyeliğiniz zaten aktif")

    existing_res = await db.execute(
        select(PremiumRequest.id).where(
            PremiumRequest.user_id == current_user.id,
            PremiumRequest.status == "pending",
        )
    )
    if existing_res.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=400,
            detail="Zaten inceleme bekleyen bir Premium talebiniz bulunuyor",
        )

    price_usd = PLAN_PRICES_USD[payload.plan]
    clean_note = payload.note.strip() if payload.note else None

    req = PremiumRequest(
        user_id=current_user.id,
        plan=payload.plan,
        price_usd=price_usd,
        payment_method=payload.payment_method,
        note=clean_note or None,
        status="pending",
    )
    db.add(req)
    await db.flush()

    # Notify active admins about incoming request
    plan_label = "Aylık ($4.99)" if payload.plan == "monthly" else "Yıllık ($39.99)"
    admins_res = await db.execute(
        select(User.id).where(User.is_admin == True, User.is_active == True)
    )
    admin_ids = list(admins_res.scalars().all())
    for admin_id in admin_ids:
        await create_notification(
            db,
            recipient_id=admin_id,
            sender_id=current_user.id,
            type="premium_request",
            comment_text=plan_label,
        )

    await db.commit()
    await db.refresh(req)
    for admin_id in admin_ids:
        await push_notification_realtime(admin_id, "premium_request", current_user.id)
    return PremiumRequestOut.model_validate(req)


@router.get("/requests/me", response_model=List[PremiumRequestOut])
async def list_my_premium_requests(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(PremiumRequest)
        .where(PremiumRequest.user_id == current_user.id)
        .order_by(PremiumRequest.id.desc())
        .limit(20)
    )
    return [PremiumRequestOut.model_validate(r) for r in res.scalars().all()]


@router.delete("/requests/{request_id}", response_model=PremiumRequestOut)
async def cancel_my_premium_request(
    request_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(PremiumRequest).where(
            PremiumRequest.id == request_id,
            PremiumRequest.user_id == current_user.id,
        )
    )
    req = res.scalar_one_or_none()
    if not req:
        raise HTTPException(status_code=404, detail="Premium talebi bulunamadı")
    if req.status != "pending":
        raise HTTPException(status_code=400, detail="Yalnızca beklemedeki talepler iptal edilebilir")

    req.status = "canceled"
    await db.commit()
    await db.refresh(req)
    return PremiumRequestOut.model_validate(req)


@router.post("/activate", response_model=PremiumStatusResponse)
async def activate_premium(
    payload: PremiumActivateRequest,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Premium üyelik doğrudan etkinleştirilemez. Lütfen Premium talep formu üzerinden başvurun.",
        )

    now = datetime.now(timezone.utc)
    days = PLAN_DAYS[payload.plan]
    was_active = is_user_premium(current_user)

    if was_active and current_user.premium_expires_at is None:
        raise HTTPException(status_code=400, detail="Süresiz Premium üyeliğiniz zaten aktif")

    max_expiry = now + timedelta(days=MAX_PREMIUM_DAYS)
    if was_active:
        base_dt = current_user.premium_expires_at
        if base_dt >= max_expiry:
            raise HTTPException(status_code=400, detail="Maksimum abonelik süresine (5 yıl) ulaşıldı")
    else:
        current_user.premium_since = now
        base_dt = now

    current_user.is_premium = True
    current_user.premium_expires_at = min(base_dt + timedelta(days=days), max_expiry)

    await db.commit()
    await db.refresh(current_user)
    await rs.invalidate_profile_cache(current_user.id)
    await _invalidate_user_post_caches(current_user.id, db)

    return PremiumStatusResponse(
        is_premium=True,
        premium_since=current_user.premium_since,
        premium_expires_at=current_user.premium_expires_at,
        benefits=PREMIUM_BENEFITS,
    )


@router.post("/cancel", response_model=PremiumStatusResponse)
async def cancel_premium(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    if not is_user_premium(current_user):
        raise HTTPException(status_code=400, detail="Aktif Premium üyeliğiniz bulunmuyor")

    current_user.is_premium = False
    current_user.premium_since = None
    current_user.premium_expires_at = None
    await db.commit()
    await db.refresh(current_user)
    await rs.invalidate_profile_cache(current_user.id)
    await _invalidate_user_post_caches(current_user.id, db)

    return PremiumStatusResponse(
        is_premium=False,
        premium_since=None,
        premium_expires_at=None,
        benefits=PREMIUM_BENEFITS,
    )


@router.get("/stats", response_model=PremiumStatsResponse)
async def get_premium_stats(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    if not (is_user_premium(current_user) or current_user.is_admin):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu istatistikler yalnızca Premium üyeler içindir",
        )

    agg_res = await db.execute(
        select(
            func.count(Post.id),
            func.coalesce(func.sum(Post.like_count), 0),
            func.coalesce(func.sum(Post.comment_count), 0),
        ).where(Post.user_id == current_user.id, Post.status == PostStatus.ready)
    )
    total_posts, total_likes_received, total_comments_received = agg_res.one()

    saves_res = await db.execute(
        select(func.count(SavedPost.id))
        .join(Post, SavedPost.post_id == Post.id)
        .where(Post.user_id == current_user.id)
    )
    total_saves_received = saves_res.scalar_one() or 0

    fc_res = await db.execute(
        select(func.count(Follow.id)).where(Follow.following_id == current_user.id)
    )
    fg_res = await db.execute(
        select(func.count(Follow.id)).where(Follow.follower_id == current_user.id)
    )
    follower_count = fc_res.scalar_one() or 0
    following_count = fg_res.scalar_one() or 0

    top_res = await db.execute(
        select(Post)
        .options(selectinload(Post.media))
        .where(Post.user_id == current_user.id, Post.status == PostStatus.ready)
        .order_by(Post.like_count.desc(), Post.comment_count.desc(), Post.id.desc())
        .limit(5)
    )
    top_posts: list[PremiumTopPost] = []
    for p in top_res.scalars().all():
        thumb = None
        if p.media:
            m = p.media[0]
            thumb = _media_url(m.thumbnail_path or m.small_path or m.medium_path or m.original_path)
        top_posts.append(
            PremiumTopPost(
                id=p.id,
                caption=p.caption,
                post_type=p.post_type.value if hasattr(p.post_type, "value") else str(p.post_type),
                like_count=p.like_count,
                comment_count=p.comment_count,
                thumbnail_url=thumb,
                created_at=p.created_at,
            )
        )

    return PremiumStatsResponse(
        total_posts=total_posts or 0,
        total_likes_received=int(total_likes_received or 0),
        total_comments_received=int(total_comments_received or 0),
        total_saves_received=int(total_saves_received),
        follower_count=follower_count,
        following_count=following_count,
        top_posts=top_posts,
    )
