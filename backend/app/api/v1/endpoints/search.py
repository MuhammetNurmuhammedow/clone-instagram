"""
Search endpoints: users, posts, hashtags using pg_trgm and hashtag relationships
"""
from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_
from sqlalchemy.orm import selectinload

from app.api.v1.deps import OptionalUser
from app.db.database import get_db
from app.models.models import User, Post, Hashtag, PostStatus, PostHashtag
from app.schemas.schemas import SearchResponse, UserPublic
from app.services import redis_service as rs
from app.api.v1.endpoints.posts import _posts_to_out_batch

router = APIRouter(prefix="/search", tags=["search"])


@router.get("/", response_model=SearchResponse)
async def search(
    current_user: OptionalUser,
    q: str = Query(..., min_length=1, max_length=100),
    db: AsyncSession = Depends(get_db),
    limit: int = 10,
):
    q = q.strip()
    clean_tag = q.lstrip("#").strip().lower()
    limit = min(limit, 30)

    # Check cache
    cached = await rs.get_cached_search(q, "all")
    if cached and isinstance(cached, dict):
        # Dynamically inject current user's liked status for cached posts
        if current_user and cached.get("posts"):
            post_ids = [p["id"] for p in cached["posts"] if "id" in p]
            liked_ids = await rs.are_posts_liked(current_user.id, post_ids)
            for p in cached["posts"]:
                p["is_liked"] = p.get("id") in liked_ids
        return cached

    # 1. Search users (pg_trgm similarity + ilike fallback)
    users_result = await db.execute(
        select(User)
        .where(
            User.is_active == True,
            (
                (func.similarity(User.username, q) > 0.1)
                | (func.similarity(func.coalesce(User.full_name, ""), q) > 0.1)
                | User.username.ilike(f"%{q}%")
                | User.full_name.ilike(f"%{q}%")
            )
        )
        .order_by(func.similarity(User.username, q).desc())
        .limit(limit)
    )
    users = users_result.scalars().all()

    # 2. Search posts by caption and associated hashtags
    hashtag_post_ids_subq = (
        select(PostHashtag.post_id)
        .join(Hashtag, Hashtag.id == PostHashtag.hashtag_id)
        .where(
            (Hashtag.name.ilike(f"{clean_tag}%"))
            | (func.similarity(Hashtag.name, clean_tag) > 0.2)
        )
        .scalar_subquery()
    )

    posts_result = await db.execute(
        select(Post)
        .where(
            Post.status == PostStatus.ready,
            or_(
                Post.caption.ilike(f"%{q}%"),
                Post.caption.ilike(f"%#{clean_tag}%"),
                (func.similarity(func.coalesce(Post.caption, ""), q) > 0.1),
                Post.id.in_(hashtag_post_ids_subq),
            )
        )
        .options(
            selectinload(Post.author),
            selectinload(Post.media),
            selectinload(Post.video_variants),
            selectinload(Post.post_hashtags).selectinload(PostHashtag.hashtag),
        )
        .order_by(Post.created_at.desc())
        .limit(limit)
    )
    posts = posts_result.scalars().all()

    # 3. Search hashtags
    hashtags_result = await db.execute(
        select(Hashtag.name)
        .where(
            (Hashtag.name.ilike(f"{clean_tag}%"))
            | (func.similarity(Hashtag.name, clean_tag) > 0.2)
        )
        .order_by(Hashtag.post_count.desc())
        .limit(limit)
    )
    hashtag_names = [row[0] for row in hashtags_result.all()]

    # Format posts using high-performance batch converter
    post_outs = await _posts_to_out_batch(posts, current_user.id if current_user else None, db)

    # Prepare cached payload with neutral is_liked=False
    cache_post_outs = [{**p, "is_liked": False} for p in post_outs]
    cached_payload = {
        "query": q,
        "users": [UserPublic.model_validate(u).model_dump(mode="json") for u in users],
        "posts": cache_post_outs,
        "hashtags": hashtag_names,
    }
    await rs.cache_search(q, "all", cached_payload)

    return SearchResponse(
        query=q,
        users=[UserPublic.model_validate(u) for u in users],
        posts=post_outs,
        hashtags=hashtag_names,
    )
