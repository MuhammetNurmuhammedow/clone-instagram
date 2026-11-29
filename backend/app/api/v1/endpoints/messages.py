"""
Direct Messaging (DM) endpoints
Features:
- 1-on-1 private messaging (REST + real-time WebSocket fan-out via message_service)
- Unlimited chat for mutual followers (friends), replied chats, or active Premium users
- Strict 3-message quota for non-mutual connections until mutual follow or recipient reply
- Block & unblock support
- Message reply support (reply_to_id with preview snippet)
- Read receipts & unread badge counter
"""
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.v1.deps import CurrentUser, is_user_premium
from app.db.database import get_db
from app.models.models import Block, Conversation, Follow, Message, User
from app.schemas.schemas import (
    ConversationDetailResponse,
    ConversationOut,
    MessageCreate,
    MessageOut,
    MessageReplySnippet,
    SendMessageResponse,
    UserPublic,
)
from app.services.message_service import (
    NON_MUTUAL_MESSAGE_LIMIT,
    check_mutual,
    has_replied,
    is_blocked,
    mark_conversation_read,
    send_direct_message,
)

router = APIRouter(prefix="/messages", tags=["messages"])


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
    """List all active conversations for current user, ordered by latest message (bulk queried)."""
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
    if not conversations:
        return []

    conv_pairs: list[tuple[Conversation, User]] = []
    for conv in conversations:
        other_user = conv.user2 if conv.user1_id == current_user.id else conv.user1
        if other_user:
            conv_pairs.append((conv, other_user))
    if not conv_pairs:
        return []

    conv_ids = [c.id for c, _ in conv_pairs]
    other_ids = [u.id for _, u in conv_pairs]

    # 1. Bulk follow links (both directions)
    follow_res = await db.execute(
        select(Follow.follower_id, Follow.following_id).where(
            or_(
                and_(Follow.follower_id == current_user.id, Follow.following_id.in_(other_ids)),
                and_(Follow.follower_id.in_(other_ids), Follow.following_id == current_user.id),
            )
        )
    )
    i_follow: set[int] = set()
    follows_me: set[int] = set()
    for fid, fwing in follow_res.all():
        if fid == current_user.id:
            i_follow.add(fwing)
        else:
            follows_me.add(fid)

    # 2. Bulk block links (both directions)
    block_res = await db.execute(
        select(Block.blocker_id, Block.blocked_id).where(
            or_(
                and_(Block.blocker_id == current_user.id, Block.blocked_id.in_(other_ids)),
                and_(Block.blocker_id.in_(other_ids), Block.blocked_id == current_user.id),
            )
        )
    )
    blocked_by_me: set[int] = set()
    blocked_by_other: set[int] = set()
    for blocker_id, blocked_id in block_res.all():
        if blocker_id == current_user.id:
            blocked_by_me.add(blocked_id)
        else:
            blocked_by_other.add(blocker_id)

    # 3. Bulk unread incoming counts per conversation
    unread_res = await db.execute(
        select(Message.conversation_id, func.count(Message.id))
        .where(
            Message.conversation_id.in_(conv_ids),
            Message.recipient_id == current_user.id,
            Message.is_read == False,
        )
        .group_by(Message.conversation_id)
    )
    unread_map = {cid: cnt for cid, cnt in unread_res.all()}

    # 4. Bulk sent message counts & other-party reply existence per conversation
    sent_res = await db.execute(
        select(Message.conversation_id, func.count(Message.id))
        .where(
            Message.conversation_id.in_(conv_ids),
            Message.sender_id == current_user.id,
        )
        .group_by(Message.conversation_id)
    )
    sent_map = {cid: cnt for cid, cnt in sent_res.all()}

    replied_res = await db.execute(
        select(Message.conversation_id)
        .where(
            Message.conversation_id.in_(conv_ids),
            Message.sender_id != current_user.id,
        )
        .distinct()
    )
    replied_convs = set(replied_res.scalars().all())

    me_premium = is_user_premium(current_user)
    out: List[ConversationOut] = []

    for conv, other_user in conv_pairs:
        oid = other_user.id
        is_mutual = oid in i_follow and oid in follows_me
        is_blocked_by_me = oid in blocked_by_me
        is_blocked_by_other = oid in blocked_by_other
        replied = conv.id in replied_convs
        is_unlimited = is_mutual or replied or me_premium

        unread_count = 0 if is_blocked_by_me else (unread_map.get(conv.id, 0) or 0)
        messages_left: Optional[int] = None
        if not is_unlimited:
            sent_count = sent_map.get(conv.id, 0) or 0
            messages_left = max(0, NON_MUTUAL_MESSAGE_LIMIT - sent_count)

        last_text = "Engellenen kullanıcı" if is_blocked_by_me else conv.last_message_text

        out.append(
            ConversationOut(
                id=conv.id,
                other_user=UserPublic.model_validate(other_user),
                last_message_text=last_text,
                last_message_at=conv.last_message_at,
                unread_count=unread_count,
                is_mutual=is_mutual,
                has_replied=replied,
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

    is_mutual = await check_mutual(current_user.id, target_user_id, db)
    is_blocked_by_me = await is_blocked(current_user.id, target_user_id, db)
    is_blocked_by_other = await is_blocked(target_user_id, current_user.id, db)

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
    replied = False

    if conv:
        replied = await has_replied(conv.id, target_user_id, db)
        is_unlimited = is_mutual or replied or is_user_premium(current_user)

        if not is_blocked_by_me:
            await mark_conversation_read(db, current_user.id, conv.id)

            msg_res = await db.execute(
                select(Message)
                .where(Message.conversation_id == conv.id)
                .order_by(Message.created_at.desc(), Message.id.desc())
                .limit(100)
            )
            raw_msgs = list(reversed(msg_res.scalars().all()))
            msg_map = {m.id: m for m in raw_msgs}

            missing_reply_ids = {
                m.reply_to_id for m in raw_msgs if m.reply_to_id and m.reply_to_id not in msg_map
            }
            if missing_reply_ids:
                p_res = await db.execute(
                    select(Message).where(Message.id.in_(missing_reply_ids))
                )
                for p in p_res.scalars().all():
                    msg_map[p.id] = p

            for m in raw_msgs:
                sender_obj = (
                    current_user_public if m.sender_id == current_user.id else target_user_public
                )
                reply_snippet: Optional[MessageReplySnippet] = None
                if m.reply_to_id and m.reply_to_id in msg_map:
                    parent = msg_map[m.reply_to_id]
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
        has_replied=replied,
        is_unlimited=is_mutual or replied or is_user_premium(current_user),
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
    """Send a direct message via REST (persists and emits real-time WebSocket events)."""
    return await send_direct_message(
        db=db,
        current_user=current_user,
        target_user_id=target_user_id,
        content=payload.content,
        reply_to_id=payload.reply_to_id,
    )


@router.patch("/{conversation_id}/read")
async def mark_conversation_as_read(
    conversation_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    """Mark all incoming messages in a conversation as read."""
    await mark_conversation_read(db, current_user.id, conversation_id)
    return {"success": True}
