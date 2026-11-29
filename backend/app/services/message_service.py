"""
Shared Direct Messaging (DM) domain service used by both REST and WebSocket handlers.
"""
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import is_user_premium
from app.models.models import Block, Conversation, Follow, Message, User
from app.schemas.schemas import (
    MessageOut,
    MessageReplySnippet,
    SendMessageResponse,
    UserPublic,
)
from app.services.ws_manager import ws_manager

NON_MUTUAL_MESSAGE_LIMIT = 3


async def is_following(follower_id: int, following_id: int, db: AsyncSession) -> bool:
    res = await db.execute(
        select(Follow.id).where(
            Follow.follower_id == follower_id,
            Follow.following_id == following_id,
        )
    )
    return res.scalar_one_or_none() is not None


async def check_mutual(user_a_id: int, user_b_id: int, db: AsyncSession) -> bool:
    if not await is_following(user_a_id, user_b_id, db):
        return False
    return await is_following(user_b_id, user_a_id, db)


async def is_blocked(blocker_id: int, blocked_id: int, db: AsyncSession) -> bool:
    res = await db.execute(
        select(Block.id).where(
            Block.blocker_id == blocker_id,
            Block.blocked_id == blocked_id,
        )
    )
    return res.scalar_one_or_none() is not None


async def has_replied(conversation_id: int, user_id: int, db: AsyncSession) -> bool:
    """Return True if user_id has sent at least one message in this conversation."""
    res = await db.execute(
        select(Message.id)
        .where(
            Message.conversation_id == conversation_id,
            Message.sender_id == user_id,
        )
        .limit(1)
    )
    return res.scalar_one_or_none() is not None


async def get_conversation_partner_ids(user_id: int, db: AsyncSession) -> list[int]:
    """Return all user IDs that share an existing DM conversation with user_id."""
    res = await db.execute(
        select(Conversation.user1_id, Conversation.user2_id).where(
            or_(
                Conversation.user1_id == user_id,
                Conversation.user2_id == user_id,
            )
        )
    )
    partners: list[int] = []
    for u1, u2 in res.all():
        partners.append(u2 if u1 == user_id else u1)
    return partners


async def send_direct_message(
    db: AsyncSession,
    current_user: User,
    target_user_id: int,
    content: str,
    reply_to_id: Optional[int] = None,
    client_temp_id: Optional[str] = None,
) -> SendMessageResponse:
    """Validate, persist, and broadcast a 1-on-1 direct message."""
    clean_content = (content or "").strip()
    if not clean_content or len(clean_content) > 2000:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Mesaj 1 ile 2000 karakter arasında olmalıdır",
        )

    if target_user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Kendinize mesaj gönderemezsiniz")

    target_res = await db.execute(
        select(User).where(User.id == target_user_id, User.is_active == True)
    )
    target_user = target_res.scalar_one_or_none()
    if not target_user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")

    if await is_blocked(current_user.id, target_user_id, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu kullanıcıyı engellediniz. Mesaj gönderebilmek için önce kullanıcının engelini kaldırmalısınız.",
        )

    if await is_blocked(target_user_id, current_user.id, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu kullanıcı tarafından engellendiğiniz için mesaj gönderemezsiniz.",
        )

    is_mutual = await check_mutual(current_user.id, target_user_id, db)

    u1, u2 = min(current_user.id, target_user_id), max(current_user.id, target_user_id)
    conv_res = await db.execute(
        select(Conversation).where(
            Conversation.user1_id == u1,
            Conversation.user2_id == u2,
        )
    )
    conv = conv_res.scalar_one_or_none()

    sent_count = 0
    replied = False
    now = datetime.now(timezone.utc)

    if conv:
        replied = await has_replied(conv.id, target_user_id, db)
        is_unlimited = is_mutual or replied or is_user_premium(current_user)

        if not is_unlimited:
            cnt_res = await db.execute(
                select(func.count(Message.id)).where(
                    Message.conversation_id == conv.id,
                    Message.sender_id == current_user.id,
                )
            )
            sent_count = cnt_res.scalar_one() or 0
            if sent_count >= NON_MUTUAL_MESSAGE_LIMIT:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Bu kullanıcıya en fazla 3 mesaj gönderebilirsiniz. Karşı taraf yanıt verdiğinde veya karşılıklı takipleştiğinizde sohbet süresiz olarak açılacaktır.",
                )
    else:
        try:
            async with db.begin_nested():
                conv = Conversation(
                    user1_id=u1,
                    user2_id=u2,
                    last_message_text=clean_content[:100],
                    last_message_at=now,
                )
                db.add(conv)
                await db.flush()
        except IntegrityError:
            conv_res = await db.execute(
                select(Conversation).where(
                    Conversation.user1_id == u1,
                    Conversation.user2_id == u2,
                )
            )
            conv = conv_res.scalar_one()

    sender_public = UserPublic.model_validate(current_user)

    reply_snippet: Optional[MessageReplySnippet] = None
    if reply_to_id:
        p_res = await db.execute(
            select(Message).where(
                Message.id == reply_to_id,
                Message.conversation_id == conv.id,
            )
        )
        parent_msg = p_res.scalar_one_or_none()
        if parent_msg:
            reply_snippet = MessageReplySnippet(
                id=parent_msg.id,
                sender_id=parent_msg.sender_id,
                content=parent_msg.content[:200],
            )

    new_message = Message(
        conversation_id=conv.id,
        sender_id=current_user.id,
        recipient_id=target_user_id,
        content=clean_content,
        reply_to_id=reply_to_id if reply_snippet else None,
        is_read=False,
        created_at=now,
    )
    db.add(new_message)

    conv.last_message_text = clean_content[:100]
    conv.last_message_at = now

    await db.commit()
    await db.refresh(new_message)

    is_unlimited = is_mutual or replied or is_user_premium(current_user)
    messages_left = None
    if not is_unlimited:
        messages_left = max(0, NON_MUTUAL_MESSAGE_LIMIT - (sent_count + 1))

    msg_out = MessageOut(
        id=new_message.id,
        conversation_id=new_message.conversation_id,
        sender_id=new_message.sender_id,
        recipient_id=new_message.recipient_id,
        content=new_message.content,
        is_read=new_message.is_read,
        created_at=new_message.created_at,
        sender=sender_public,
        reply_to_id=new_message.reply_to_id,
        reply_to=reply_snippet,
    )
    msg_dict = msg_out.model_dump(mode="json")

    await ws_manager.send_to_user(
        target_user_id,
        {
            "type": "message:new",
            "conversation_id": conv.id,
            "other_user_id": current_user.id,
            "message": msg_dict,
            "sender_is_mutual": is_mutual,
        },
    )
    await ws_manager.send_to_user(
        current_user.id,
        {
            "type": "message:new",
            "conversation_id": conv.id,
            "other_user_id": target_user_id,
            "client_temp_id": client_temp_id,
            "message": msg_dict,
            "is_mutual": is_mutual,
            "has_replied": replied,
            "is_unlimited": is_unlimited,
            "messages_left": messages_left,
        },
    )

    return SendMessageResponse(
        message=msg_out,
        is_mutual=is_mutual,
        has_replied=replied,
        is_unlimited=is_unlimited,
        messages_left=messages_left,
        is_blocked_by_me=False,
        is_blocked_by_other=False,
    )


async def mark_conversation_read(
    db: AsyncSession,
    reader_id: int,
    conversation_id: int,
) -> int:
    """Mark incoming unread messages in a conversation as read and broadcast receipt."""
    conv_res = await db.execute(
        select(Conversation).where(
            Conversation.id == conversation_id,
            or_(
                Conversation.user1_id == reader_id,
                Conversation.user2_id == reader_id,
            ),
        )
    )
    conv = conv_res.scalar_one_or_none()
    if not conv:
        return 0

    other_user_id = conv.user2_id if conv.user1_id == reader_id else conv.user1_id

    if await is_blocked(reader_id, other_user_id, db):
        return 0

    res = await db.execute(
        update(Message)
        .where(
            Message.conversation_id == conversation_id,
            Message.recipient_id == reader_id,
            Message.is_read == False,
        )
        .values(is_read=True)
    )
    await db.commit()
    updated = res.rowcount or 0

    if updated > 0:
        payload = {
            "type": "message:read",
            "conversation_id": conversation_id,
            "reader_id": reader_id,
            "other_user_id": other_user_id,
        }
        await ws_manager.send_to_users([other_user_id, reader_id], payload)

    return updated
