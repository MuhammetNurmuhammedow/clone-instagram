"""
Comment endpoints: create (with replies), list (nested tree + like status), like/unlike, delete
"""
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, delete, func
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.api.v1.deps import CurrentUser, OptionalUser, is_user_premium
from app.db.database import get_db
from app.models.models import Comment, CommentLike, Post, PostStatus, User
from app.schemas.schemas import CommentCreate, CommentLikeResponse, CommentOut, CommentsResponse, UserPublic
from app.services import redis_service as rs

router = APIRouter(prefix="/comments", tags=["comments"])


def _user_to_public(u: Optional[User]) -> Optional[UserPublic]:
    if not u:
        return None
    pub = UserPublic.model_validate(u)
    pub.is_premium = is_user_premium(u)
    return pub


@router.post("/{post_id}", response_model=CommentOut, status_code=status.HTTP_201_CREATED)
async def create_comment(
    post_id: int,
    payload: CommentCreate,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    content = payload.content.strip()
    if not content:
        raise HTTPException(status_code=422, detail="Yorum boş olamaz")

    # Rate limiting
    allowed = await rs.check_rate_limit(current_user.id, "comment", max_requests=30)
    if not allowed:
        raise HTTPException(status_code=429, detail="Too many comments")

    result = await db.execute(
        select(Post.id, Post.user_id).where(Post.id == post_id, Post.status == PostStatus.ready)
    )
    post_row = result.first()
    if not post_row:
        raise HTTPException(status_code=404, detail="Post not found")

    resolved_parent_id: Optional[int] = None
    parent_user_id: Optional[int] = None
    if payload.parent_id is not None:
        parent_res = await db.execute(
            select(Comment.id, Comment.post_id, Comment.parent_id, Comment.user_id).where(
                Comment.id == payload.parent_id
            )
        )
        parent = parent_res.first()
        if not parent or parent.post_id != post_id:
            raise HTTPException(status_code=404, detail="Yanıtlanacak yorum bulunamadı")
        # Flatten nesting to 1 level while notifying the exact replied comment author
        resolved_parent_id = parent.parent_id or parent.id
        parent_user_id = parent.user_id

    comment = Comment(
        user_id=current_user.id,
        post_id=post_id,
        parent_id=resolved_parent_id,
        content=content,
    )
    db.add(comment)
    await db.flush()

    # Atomic counter update in PostgreSQL (source of truth)
    res = await db.execute(
        update(Post)
        .where(Post.id == post_id)
        .values(comment_count=Post.comment_count + 1)
        .returning(Post.comment_count)
    )
    new_count = res.scalar_one()

    # Queue notifications before commit
    from app.services.notification_service import create_notification

    await create_notification(
        db,
        recipient_id=post_row.user_id,
        sender_id=current_user.id,
        type="comment",
        post_id=post_id,
        comment_text=content,
    )
    if (
        parent_user_id is not None
        and parent_user_id != current_user.id
        and parent_user_id != post_row.user_id
    ):
        await create_notification(
            db,
            recipient_id=parent_user_id,
            sender_id=current_user.id,
            type="comment_reply",
            post_id=post_id,
            comment_text=content,
        )

    await db.commit()
    await db.refresh(comment)

    from app.services.notification_service import push_notification_realtime
    await push_notification_realtime(post_row.user_id, "comment", current_user.id)
    if (
        parent_user_id is not None
        and parent_user_id != current_user.id
        and parent_user_id != post_row.user_id
    ):
        await push_notification_realtime(parent_user_id, "comment_reply", current_user.id)

    # Mirror counter into Redis
    try:
        await rs.set_comment_count(post_id, new_count)
    except Exception:
        pass
    await rs.invalidate_post_cache(post_id)

    return CommentOut(
        id=comment.id,
        user_id=comment.user_id,
        post_id=comment.post_id,
        parent_id=comment.parent_id,
        content=comment.content,
        like_count=0,
        is_liked=False,
        reply_count=0,
        replies=[],
        created_at=comment.created_at,
        author=_user_to_public(current_user),
    )


@router.get("/{post_id}", response_model=CommentsResponse)
async def list_comments(
    post_id: int,
    current_user: OptionalUser,
    db: AsyncSession = Depends(get_db),
    cursor_id: Optional[int] = None,
    limit: int = 20,
):
    limit = max(1, min(limit, 50))
    # Fetch top-level comments (parent_id IS NULL) ordered chronologically
    query = (
        select(Comment)
        .where(Comment.post_id == post_id, Comment.parent_id.is_(None))
        .order_by(Comment.id.asc())
    )
    if cursor_id:
        query = query.where(Comment.id > cursor_id)

    query = query.limit(limit + 1)
    result = await db.execute(query)
    top_comments = list(result.scalars().all())

    has_more = len(top_comments) > limit
    if has_more:
        top_comments = top_comments[:limit]

    top_ids = [c.id for c in top_comments]

    # Load all replies for the fetched top-level comments in 1 query
    replies_by_parent: dict[int, list[Comment]] = {}
    all_comments = list(top_comments)
    if top_ids:
        rep_res = await db.execute(
            select(Comment)
            .where(Comment.parent_id.in_(top_ids))
            .order_by(Comment.id.asc())
        )
        for rep in rep_res.scalars().all():
            replies_by_parent.setdefault(rep.parent_id, []).append(rep)
            all_comments.append(rep)

    # Load authors in bulk
    users_map: dict[int, UserPublic] = {}
    user_ids = list({c.user_id for c in all_comments})
    if user_ids:
        users_result = await db.execute(select(User).where(User.id.in_(user_ids)))
        for u in users_result.scalars().all():
            pub = _user_to_public(u)
            if pub:
                users_map[u.id] = pub

    # Load current user's comment likes in bulk
    liked_comment_ids: set[int] = set()
    all_comment_ids = [c.id for c in all_comments]
    if current_user and all_comment_ids:
        lk_res = await db.execute(
            select(CommentLike.comment_id).where(
                CommentLike.user_id == current_user.id,
                CommentLike.comment_id.in_(all_comment_ids),
            )
        )
        liked_comment_ids = set(lk_res.scalars().all())

    out: list[CommentOut] = []
    for c in top_comments:
        child_rows = replies_by_parent.get(c.id, [])
        child_outs = [
            CommentOut(
                id=r.id,
                user_id=r.user_id,
                post_id=r.post_id,
                parent_id=r.parent_id,
                content=r.content,
                like_count=r.like_count,
                is_liked=r.id in liked_comment_ids,
                reply_count=0,
                replies=[],
                created_at=r.created_at,
                author=users_map.get(r.user_id),
            )
            for r in child_rows
        ]
        out.append(
            CommentOut(
                id=c.id,
                user_id=c.user_id,
                post_id=c.post_id,
                parent_id=c.parent_id,
                content=c.content,
                like_count=c.like_count,
                is_liked=c.id in liked_comment_ids,
                reply_count=len(child_outs),
                replies=child_outs,
                created_at=c.created_at,
                author=users_map.get(c.user_id),
            )
        )

    return CommentsResponse(
        comments=out,
        next_cursor=top_comments[-1].id if has_more and top_comments else None,
        has_more=has_more,
    )


@router.post("/{comment_id}/like", response_model=CommentLikeResponse)
async def toggle_comment_like(
    comment_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    allowed = await rs.check_rate_limit(current_user.id, "comment_like", max_requests=60)
    if not allowed:
        raise HTTPException(status_code=429, detail="Too many requests")

    res = await db.execute(
        select(Comment.id, Comment.user_id, Comment.post_id, Comment.content, Comment.like_count).where(
            Comment.id == comment_id
        )
    )
    comment_row = res.first()
    if not comment_row:
        raise HTTPException(status_code=404, detail="Comment not found")

    existing = await db.execute(
        select(CommentLike.id).where(
            CommentLike.user_id == current_user.id,
            CommentLike.comment_id == comment_id,
        )
    )
    already_liked = existing.scalar_one_or_none() is not None

    if already_liked:
        await db.execute(
            delete(CommentLike).where(
                CommentLike.user_id == current_user.id,
                CommentLike.comment_id == comment_id,
            )
        )
        upd = await db.execute(
            update(Comment)
            .where(Comment.id == comment_id)
            .values(like_count=func.greatest(Comment.like_count - 1, 0))
            .returning(Comment.like_count)
        )
        new_count = upd.scalar_one()
        liked_now = False
    else:
        ins = await db.execute(
            pg_insert(CommentLike)
            .values(user_id=current_user.id, comment_id=comment_id)
            .on_conflict_do_nothing(constraint="uq_comment_likes")
            .returning(CommentLike.id)
        )
        inserted = ins.scalar_one_or_none() is not None
        if inserted:
            upd = await db.execute(
                update(Comment)
                .where(Comment.id == comment_id)
                .values(like_count=Comment.like_count + 1)
                .returning(Comment.like_count)
            )
            new_count = upd.scalar_one()
            from app.services.notification_service import create_notification

            await create_notification(
                db,
                recipient_id=comment_row.user_id,
                sender_id=current_user.id,
                type="comment_like",
                post_id=comment_row.post_id,
                comment_text=comment_row.content,
            )
        else:
            new_count = comment_row.like_count
        liked_now = True

    await db.commit()
    if liked_now:
        from app.services.notification_service import push_notification_realtime
        await push_notification_realtime(comment_row.user_id, "comment_like", current_user.id)
    return CommentLikeResponse(comment_id=comment_id, is_liked=liked_now, like_count=new_count)


@router.delete("/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_comment(
    comment_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Comment).where(Comment.id == comment_id))
    comment = result.scalar_one_or_none()
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")

    post_id = comment.post_id
    post_owner_res = await db.execute(select(Post.user_id).where(Post.id == post_id))
    post_owner_id = post_owner_res.scalar_one_or_none()

    # Comment author, post owner, or admin may delete the comment
    if (
        comment.user_id != current_user.id
        and post_owner_id != current_user.id
        and not current_user.is_admin
    ):
        raise HTTPException(status_code=403, detail="Not your comment")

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
