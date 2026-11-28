"""
Direct Messaging (DM) endpoints
Features:
- 1-on-1 private messaging
- Unlimited chat for mutual followers (friends) OR if recipient has replied
- Strict 3-message quota for non-mutual connections until mutual follow or recipient reply
- Block & unblock support:
  - Blocked users cannot message blocker
  - Blocker cannot read blocked user's messages until unblocking
  - Blocked status indicators returned to clients
- Message reply support (reply_to_id with preview snippet)
- Read receipts, unread badge counter, and notifications
"""
from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, and_, or_, update
from sqlalchemy.orm import selectinload

from app.api.v1.deps import CurrentUser, is_user_premium
from app.db.database import get_db
from app.models.models import Conversation, Message, User, Follow, Block
from app.schemas.schemas import (
    MessageCreate,
    MessageOut,
    ConversationOut,
    ConversationDetailResponse,
    SendMessageResponse,
    UserPublic,
    MessageReplySnippet,
)
from app.services.notification_service import create_notification

router = APIRouter(prefix="/messages", tags=["messages"])

NON_MUTUAL_MESSAGE_LIMIT = 3


async def _is_following(follower_id: int, following_id: int, db: AsyncSession) -> bool:
    res = await db.execute(
        select(Follow.id).where(
            Follow.follower_id == follower_id,
            Follow.following_id == following_id,
        )
    )
    return res.scalar_one_or_none() is not None


async def _check_mutual(user_a_id: int, user_b_id: int, db: AsyncSession) -> bool:
    a_follows_b = await _is_following(user_a_id, user_b_id, db)
    if not a_follows_b:
        return False
    b_follows_a = await _is_following(user_b_id, user_a_id, db)
    return b_follows_a


async def _is_blocked(blocker_id: int, blocked_id: int, db: AsyncSession) -> bool:
    res = await db.execute(
        select(Block.id).where(
            Block.blocker_id == blocker_id,
            Block.blocked_id == blocked_id,
        )
    )
    return res.scalar_one_or_none() is not None


async def _has_replied(conversation_id: int, user_id: int, db: AsyncSession) -> bool:
    """True if user_id has sent at least one message in this conversation."""
    res = await db.execute(
        select(Message.id).where(
            Message.conversation_id == conversation_id,
            Message.sender_id == user_id,
        ).limit(1)
    )
    return res.scalar_one_or_none() is not None


@router.get("/unread-count")
async def get_unread_messages_count(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    """Total unread incoming direct messages across all non-blocked conversations."""
    blocked_subq = select(Block.blocked_id).where(Block.blocker_id == current_user.id)

    res = await db.execute(
        select(func.count(Message.id)).where(
            Message.recipient_id == current_user.id,
            Message.is_read == False,
            ~Message.sender_id.in_(blocked_subq),
        )
    )
    count = res.scalar_one() or 0
    return {"unread_count": count}


@router.get("/conversations", response_model=List[ConversationOut])
async def list_conversations(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
    limit: int = Query(default=30, le=50),
):
    """List all active conversations for current user, ordered by latest message."""
    query = (
        select(Conversation)
        .where(
            or_(
                Conversation.user1_id == current_user.id,
                Conversation.user2_id == current_user.id,
            )
        )
        .options(
            selectinload(Conversation.user1),
            selectinload(Conversation.user2),
        )
        .order_by(Conversation.last_message_at.desc())
        .limit(limit)
    )
    result = await db.execute(query)
    conversations = result.scalars().all()

    out: List[ConversationOut] = []
    for conv in conversations:
        other_user = conv.user2 if conv.user1_id == current_user.id else conv.user1
        if not other_user:
            continue

        is_mutual = await _check_mutual(current_user.id, other_user.id, db)
        is_blocked_by_me = await _is_blocked(current_user.id, other_user.id, db)
        is_blocked_by_other = await _is_blocked(other_user.id, current_user.id, db)
        has_replied = await _has_replied(conv.id, other_user.id, db)
        is_unlimited = is_mutual or has_replied or is_user_premium(current_user)

        # Count unread messages
        unread_res = await db.execute(
            select(func.count(Message.id)).where(
                Message.conversation_id == conv.id,
                Message.recipient_id == current_user.id,
                Message.is_read == False,
            )
        )
        unread_count = unread_res.scalar_one() or 0

        messages_left: Optional[int] = None
        if not is_unlimited:
            sent_res = await db.execute(
                select(func.count(Message.id)).where(
                    Message.conversation_id == conv.id,
                    Message.sender_id == current_user.id,
                )
            )
            sent_count = sent_res.scalar_one() or 0
            messages_left = max(0, NON_MUTUAL_MESSAGE_LIMIT - sent_count)

        last_text = conv.last_message_text
        if is_blocked_by_me:
            last_text = "Engellenen kullanıcı"

        out.append(
            ConversationOut(
                id=conv.id,
                other_user=UserPublic.model_validate(other_user),
                last_message_text=last_text,
                last_message_at=conv.last_message_at,
                unread_count=unread_count if not is_blocked_by_me else 0,
                is_mutual=is_mutual,
                has_replied=has_replied,
                is_unlimited=is_unlimited,
                messages_left=messages_left,
                is_blocked_by_me=is_blocked_by_me,
                is_blocked_by_other=is_blocked_by_other,
            )
        )

    return out


@router.get("/user/{target_user_id}", response_model=ConversationDetailResponse)
async def get_or_start_user_conversation(
    target_user_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    """
    Get full conversation details and messages with a specific user.
    If current_user has blocked target_user, messages are hidden until unblocked.
    """
    if target_user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Kendinizle sohbet başlatamazsınız")

    target_res = await db.execute(
        select(User).where(User.id == target_user_id, User.is_active == True)
    )
    target_user = target_res.scalar_one_or_none()
    if not target_user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")

    target_user_public = UserPublic.model_validate(target_user)
    current_user_public = UserPublic.model_validate(current_user)

    is_mutual = await _check_mutual(current_user.id, target_user_id, db)
    is_blocked_by_me = await _is_blocked(current_user.id, target_user_id, db)
    is_blocked_by_other = await _is_blocked(target_user_id, current_user.id, db)

    u1, u2 = min(current_user.id, target_user_id), max(current_user.id, target_user_id)
    conv_res = await db.execute(
        select(Conversation).where(
            Conversation.user1_id == u1,
            Conversation.user2_id == u2,
        )
    )
    conv = conv_res.scalar_one_or_none()

    messages_out: List[MessageOut] = []
    messages_left: Optional[int] = None
    has_replied = False

    if conv:
        has_replied = await _has_replied(conv.id, target_user_id, db)
        is_unlimited = is_mutual or has_replied or is_user_premium(current_user)

        # Mark incoming unread messages as read (only if not blocked by me)
        if not is_blocked_by_me:
            await db.execute(
                update(Message)
                .where(
                    Message.conversation_id == conv.id,
                    Message.recipient_id == current_user.id,
                    Message.is_read == False,
                )
                .values(is_read=True)
            )
            await db.commit()

            # Fetch the LATEST 100 messages (then show them oldest → newest)
            msg_res = await db.execute(
                select(Message)
                .where(Message.conversation_id == conv.id)
                .order_by(Message.created_at.desc(), Message.id.desc())
                .limit(100)
            )
            raw_msgs = list(reversed(msg_res.scalars().all()))

            # Map raw messages by ID for fast reply snippet resolution
            msg_map = {m.id: m for m in raw_msgs}

            for m in raw_msgs:
                sender_obj = current_user_public if m.sender_id == current_user.id else target_user_public
                reply_snippet: Optional[MessageReplySnippet] = None
                if m.reply_to_id:
                    parent = msg_map.get(m.reply_to_id)
                    if not parent:
                        # Fetch from DB if outside the slice
                        p_res = await db.execute(select(Message).where(Message.id == m.reply_to_id))
                        parent = p_res.scalar_one_or_none()
                    if parent:
                        reply_snippet = MessageReplySnippet(
                            id=parent.id,
                            sender_id=parent.sender_id,
                            content=parent.content[:200],
                        )

                messages_out.append(
                    MessageOut(
                        id=m.id,
                        conversation_id=m.conversation_id,
                        sender_id=m.sender_id,
                        recipient_id=m.recipient_id,
                        content=m.content,
                        is_read=m.is_read,
                        created_at=m.created_at,
                        sender=sender_obj,
                        reply_to_id=m.reply_to_id,
                        reply_to=reply_snippet,
                    )
                )

        if not is_unlimited:
            sent_res = await db.execute(
                select(func.count(Message.id)).where(
                    Message.conversation_id == conv.id,
                    Message.sender_id == current_user.id,
                )
            )
            sent_count = sent_res.scalar_one() or 0
            messages_left = max(0, NON_MUTUAL_MESSAGE_LIMIT - sent_count)
    else:
        is_unlimited = is_mutual or is_user_premium(current_user)
        if not is_unlimited:
            messages_left = NON_MUTUAL_MESSAGE_LIMIT

    return ConversationDetailResponse(
        conversation_id=conv.id if conv else None,
        other_user=target_user_public,
        is_mutual=is_mutual,
        has_replied=has_replied,
        is_unlimited=is_mutual or has_replied or is_user_premium(current_user),
        messages_left=messages_left,
        is_blocked_by_me=is_blocked_by_me,
        is_blocked_by_other=is_blocked_by_other,
        messages=messages_out,
    )


@router.post("/user/{target_user_id}", response_model=SendMessageResponse)
async def send_message(
    target_user_id: int,
    payload: MessageCreate,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    """
    Send a direct message to a user.
    Enforces rules:
    - Block check: blocker or blocked users cannot send messages
    - Mutual followers OR replied chat: Unlimited messaging
    - Non-mutual & no reply: Sender is capped at 3 messages until recipient replies or follows back
    """
    if target_user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Kendinize mesaj gönderemezsiniz")

    target_res = await db.execute(
        select(User).where(User.id == target_user_id, User.is_active == True)
    )
    target_user = target_res.scalar_one_or_none()
    if not target_user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")

    # 1. Block checks
    is_blocked_by_me = await _is_blocked(current_user.id, target_user_id, db)
    if is_blocked_by_me:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu kullanıcıyı engellediniz. Mesaj gönderebilmek için önce kullanıcının engelini kaldırmalısınız.",
        )

    is_blocked_by_other = await _is_blocked(target_user_id, current_user.id, db)
    if is_blocked_by_other:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bu kullanıcı tarafından engellendiğiniz için mesaj gönderemezsiniz.",
        )

    # 2. Relationship and reply status
    is_mutual = await _check_mutual(current_user.id, target_user_id, db)

    u1, u2 = min(current_user.id, target_user_id), max(current_user.id, target_user_id)
    conv_res = await db.execute(
        select(Conversation).where(
            Conversation.user1_id == u1,
            Conversation.user2_id == u2,
        )
    )
    conv = conv_res.scalar_one_or_none()

    sent_count = 0
    has_replied = False

    if conv:
        has_replied = await _has_replied(conv.id, target_user_id, db)
        is_unlimited = is_mutual or has_replied or is_user_premium(current_user)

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
        # Create conversation container
        conv = Conversation(
            user1_id=u1,
            user2_id=u2,
            last_message_text=payload.content[:100],
            last_message_at=datetime.now(timezone.utc),
        )
        db.add(conv)
        await db.flush()

    sender_public = UserPublic.model_validate(current_user)

    # Verify reply_to_id if provided
    reply_snippet: Optional[MessageReplySnippet] = None
    if payload.reply_to_id:
        p_res = await db.execute(
            select(Message).where(
                Message.id == payload.reply_to_id,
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

    now = datetime.now(timezone.utc)
    new_message = Message(
        conversation_id=conv.id,
        sender_id=current_user.id,
        recipient_id=target_user_id,
        content=payload.content,
        reply_to_id=payload.reply_to_id if reply_snippet else None,
        is_read=False,
        created_at=now,
    )
    db.add(new_message)

    # Update conversation last activity
    conv.last_message_text = payload.content[:100]
    conv.last_message_at = now

    # Notification for recipient
    try:
        await create_notification(
            db,
            recipient_id=target_user_id,
            sender_id=current_user.id,
            type="message",
            comment_text=payload.content[:100],
        )
    except Exception:
        pass

    await db.commit()
    await db.refresh(new_message)

    is_unlimited = is_mutual or has_replied or is_user_premium(current_user)
    messages_left = None
    if not is_unlimited:
        messages_left = max(0, NON_MUTUAL_MESSAGE_LIMIT - (sent_count + 1))

    return SendMessageResponse(
        message=MessageOut(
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
        ),
        is_mutual=is_mutual,
        has_replied=has_replied,
        is_unlimited=is_unlimited,
        messages_left=messages_left,
        is_blocked_by_me=False,
        is_blocked_by_other=False,
    )


@router.patch("/{conversation_id}/read")
async def mark_conversation_as_read(
    conversation_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    """Mark all incoming messages in a conversation as read."""
    await db.execute(
        update(Message)
        .where(
            Message.conversation_id == conversation_id,
            Message.recipient_id == current_user.id,
            Message.is_read == False,
        )
        .values(is_read=True)
    )
    await db.commit()
    return {"success": True}
