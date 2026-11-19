"""
Comment endpoints: create, list, delete
"""
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.api.v1.deps import CurrentUser
from app.db.database import get_db
from app.models.models import Comment, Post, PostStatus, User
from app.schemas.schemas import CommentCreate, CommentOut, CommentsResponse
from app.services import redis_service as rs

router = APIRouter(prefix="/comments", tags=["comments"])


@router.post("/{post_id}", response_model=CommentOut, status_code=status.HTTP_201_CREATED)
async def create_comment(
    post_id: int,
    payload: CommentCreate,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    # Rate limiting
    allowed = await rs.check_rate_limit(current_user.id, "comment", max_requests=30)
    if not allowed:
        raise HTTPException(status_code=429, detail="Too many comments")

    result = await db.execute(select(Post).where(Post.id == post_id, Post.status == PostStatus.ready))
    post = result.scalar_one_or_none()
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")

    comment = Comment(user_id=current_user.id, post_id=post_id, content=payload.content)
    db.add(comment)
    await db.flush()

    new_count = await rs.incr_comment_count(post_id)
    post.comment_count = new_count

    # Queue notification before commit
    from app.services.notification_service import create_notification
    await create_notification(
        db,
        recipient_id=post.user_id,
        sender_id=current_user.id,
        type="comment",
        post_id=post_id,
        comment_text=payload.content,
    )

    await db.commit()
    await db.refresh(comment)
    await rs.invalidate_post_cache(post_id)

    return CommentOut(
        id=comment.id,
        user_id=comment.user_id,
        post_id=comment.post_id,
        content=comment.content,
        created_at=comment.created_at,
        author=current_user,
    )


@router.get("/{post_id}", response_model=CommentsResponse)
async def list_comments(
    post_id: int,
    db: AsyncSession = Depends(get_db),
    cursor_id: Optional[int] = None,
    limit: int = 20,
):
    limit = min(limit, 50)
    query = (
        select(Comment)
        .where(Comment.post_id == post_id)
        .options(selectinload(Comment.post))
        .order_by(Comment.created_at.asc(), Comment.id.asc())
    )
    # Keyset pagination on (created_at, id)
    if cursor_id:
        sub = select(Comment.created_at).where(Comment.id == cursor_id).scalar_subquery()
        query = query.where(Comment.id > cursor_id)

    query = query.limit(limit + 1)
    result = await db.execute(query)
    comments = result.scalars().all()

    has_more = len(comments) > limit
    if has_more:
        comments = comments[:limit]

    # Load authors in bulk
    user_ids = list({c.user_id for c in comments})
    users_result = await db.execute(select(User).where(User.id.in_(user_ids)))
    users_map = {u.id: u for u in users_result.scalars().all()}

    out = []
    for c in comments:
        out.append(CommentOut(
            id=c.id,
            user_id=c.user_id,
            post_id=c.post_id,
            content=c.content,
            created_at=c.created_at,
            author=users_map.get(c.user_id),
        ))

    return CommentsResponse(
        comments=out,
        next_cursor=comments[-1].id if has_more else None,
        has_more=has_more,
    )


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
    if comment.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not your comment")

    await db.delete(comment)
    count = await rs.incr_comment_count(comment.post_id, -1)

    # Sync to post
    post_result = await db.execute(select(Post).where(Post.id == comment.post_id))
    post = post_result.scalar_one_or_none()
    if post:
        post.comment_count = max(0, count)

    await db.commit()
    await rs.invalidate_post_cache(comment.post_id)

