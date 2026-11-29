"""
Notification helper service
"""
from typing import Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.models.models import Notification


async def create_notification(
    db: AsyncSession,
    recipient_id: int,
    sender_id: int,
    type: str,  # 'like', 'comment', 'follow'
    post_id: Optional[int] = None,
    comment_text: Optional[str] = None,
) -> Optional[Notification]:
    """Add a notification row. Does NOT commit — caller must commit."""
    # Don't notify self
    if recipient_id == sender_id:
        return None

    # Deduplicate: skip if identical like/follow/comment_like notification already exists
    if type in ("like", "follow", "comment_like"):
        query = select(Notification).where(
            Notification.recipient_id == recipient_id,
            Notification.sender_id == sender_id,
            Notification.type == type,
        )
        if post_id:
            query = query.where(Notification.post_id == post_id)
        if type == "comment_like" and comment_text:
            query = query.where(Notification.comment_text == comment_text[:250])
        existing = await db.execute(query)
        if existing.scalar_one_or_none():
            return None

    notif = Notification(
        recipient_id=recipient_id,
        sender_id=sender_id,
        type=type,
        post_id=post_id,
        comment_text=comment_text[:250] if comment_text else None,
        is_read=False,
    )
    db.add(notif)
    # Flush to assign an ID but don't commit — caller owns the transaction
    try:
        await db.flush()
    except Exception:
        pass
    return notif


async def push_notification_realtime(
    recipient_id: int,
    notif_type: str,
    sender_id: int,
) -> None:
    """Best-effort WebSocket notification ping after DB commit."""
    if recipient_id == sender_id:
        return
    try:
        from app.services.ws_manager import ws_manager
        await ws_manager.send_to_user(
            recipient_id,
            {
                "type": "notification:new",
                "notification_type": notif_type,
                "sender_id": sender_id,
            },
        )
    except Exception:
        pass
