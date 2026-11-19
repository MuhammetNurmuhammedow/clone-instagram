"""
Notification endpoints
"""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, update
from sqlalchemy.orm import selectinload

from app.api.v1.deps import CurrentUser
from app.db.database import get_db
from app.models.models import Notification, User
from app.schemas.schemas import NotificationsResponse, NotificationOut, UserPublic

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("", response_model=NotificationsResponse)
async def get_notifications(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
    limit: int = Query(default=30, le=50),
):
    # Fetch notifications
    result = await db.execute(
        select(Notification)
        .options(selectinload(Notification.sender))
        .where(Notification.recipient_id == current_user.id)
        .order_by(Notification.created_at.desc())
        .limit(limit)
    )
    notifs = result.scalars().all()

    # Unread count
    count_res = await db.execute(
        select(func.count(Notification.id)).where(
            Notification.recipient_id == current_user.id,
            Notification.is_read == False,
        )
    )
    unread_count = count_res.scalar_one() or 0

    out_list = []
    for n in notifs:
        if n.sender:
            out_list.append(
                NotificationOut(
                    id=n.id,
                    recipient_id=n.recipient_id,
                    sender=UserPublic.model_validate(n.sender),
                    type=n.type,
                    post_id=n.post_id,
                    comment_text=n.comment_text,
                    is_read=n.is_read,
                    created_at=n.created_at,
                )
            )

    return NotificationsResponse(
        notifications=out_list,
        unread_count=unread_count,
    )


@router.get("/unread-count")
async def get_unread_count(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    count_res = await db.execute(
        select(func.count(Notification.id)).where(
            Notification.recipient_id == current_user.id,
            Notification.is_read == False,
        )
    )
    unread_count = count_res.scalar_one() or 0
    return {"unread_count": unread_count}


@router.patch("/read-all")
async def mark_all_as_read(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    await db.execute(
        update(Notification)
        .where(
            Notification.recipient_id == current_user.id,
            Notification.is_read == False,
        )
        .values(is_read=True)
    )
    await db.commit()
    return {"success": True}

