"""
Cache Warm-up / Reconcile Script
Rebuilds Redis counters and feeds from PostgreSQL — run when Redis is cold.
Usage: python scripts/warm_cache.py
"""
import asyncio
import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from sqlalchemy import select, func, text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession

from app.core.config import settings
from app.db.redis_client import get_redis
from app.models.models import User, Post, Like, Comment, Follow, PostStatus
from app.services.redis_service import (
    set_like_count, set_comment_count,
    set_follower_count, set_following_count,
    add_to_feeds, add_post_to_own_feed,
)

engine = create_async_engine(settings.DATABASE_URL, echo=False)
Session = async_sessionmaker(engine, expire_on_commit=False)

BATCH = 500


async def warm_like_counts(db: AsyncSession):
    print("→ Warming like counts...")
    offset = 0
    while True:
        result = await db.execute(
            select(Like.post_id, func.count().label("cnt"))
            .group_by(Like.post_id)
            .offset(offset)
            .limit(BATCH)
        )
        rows = result.all()
        if not rows:
            break
        r = await get_redis()
        async with r.pipeline(transaction=False) as pipe:
            for post_id, cnt in rows:
                pipe.set(f"post:{post_id}:like_count", cnt)
            await pipe.execute()
        print(f"  like counts: {offset + len(rows)}")
        offset += BATCH
        if len(rows) < BATCH:
            break
    print("  ✓ Like counts done")


async def warm_comment_counts(db: AsyncSession):
    print("→ Warming comment counts...")
    offset = 0
    while True:
        result = await db.execute(
            select(Comment.post_id, func.count().label("cnt"))
            .group_by(Comment.post_id)
            .offset(offset)
            .limit(BATCH)
        )
        rows = result.all()
        if not rows:
            break
        r = await get_redis()
        async with r.pipeline(transaction=False) as pipe:
            for post_id, cnt in rows:
                pipe.set(f"post:{post_id}:comment_count", cnt)
            await pipe.execute()
        offset += BATCH
        if len(rows) < BATCH:
            break
    print("  ✓ Comment counts done")


async def warm_follow_counts(db: AsyncSession):
    print("→ Warming follow counts...")
    # Follower counts
    fc_result = await db.execute(
        select(Follow.following_id, func.count().label("cnt")).group_by(Follow.following_id)
    )
    r = await get_redis()
    async with r.pipeline(transaction=False) as pipe:
        for user_id, cnt in fc_result.all():
            pipe.set(f"user:{user_id}:follower_count", cnt)
        await pipe.execute()

    # Following counts
    fg_result = await db.execute(
        select(Follow.follower_id, func.count().label("cnt")).group_by(Follow.follower_id)
    )
    async with r.pipeline(transaction=False) as pipe:
        for user_id, cnt in fg_result.all():
            pipe.set(f"user:{user_id}:following_count", cnt)
        await pipe.execute()
    print("  ✓ Follow counts done")


async def warm_liked_sets(db: AsyncSession):
    """
    Rebuild user:{id}:liked_posts sets.
    For large datasets, only load recent 1000 likes per user.
    """
    print("→ Warming liked-posts sets (last 1000 per user)...")
    # Get distinct users
    user_result = await db.execute(select(User.id).where(User.is_active == True).limit(10000))
    user_ids = [row[0] for row in user_result.all()]

    r = await get_redis()
    for uid in user_ids:
        likes_result = await db.execute(
            select(Like.post_id)
            .where(Like.user_id == uid)
            .order_by(Like.created_at.desc())
            .limit(1000)
        )
        post_ids = [str(row[0]) for row in likes_result.all()]
        if post_ids:
            key = f"user:{uid}:liked_posts"
            await r.delete(key)
            await r.sadd(key, *post_ids)

    print(f"  ✓ Liked sets done for {len(user_ids)} users")


async def warm_feeds(db: AsyncSession):
    """
    Rebuild feed sorted sets for all active users (last 500 posts from followed users).
    """
    print("→ Warming feeds...")
    user_result = await db.execute(select(User.id).where(User.is_active == True).limit(10000))
    user_ids = [row[0] for row in user_result.all()]

    r = await get_redis()
    for uid in user_ids:
        # Get following IDs
        following_result = await db.execute(
            select(Follow.following_id).where(Follow.follower_id == uid)
        )
        following_ids = [row[0] for row in following_result.all()] + [uid]

        # Get last 500 posts
        posts_result = await db.execute(
            select(Post.id, Post.created_at)
            .where(Post.user_id.in_(following_ids), Post.status == PostStatus.ready)
            .order_by(Post.created_at.desc())
            .limit(500)
        )
        posts = posts_result.all()

        if posts:
            feed_key = f"feed:{uid}"
            await r.delete(feed_key)
            mapping = {str(pid): ts.timestamp() for pid, ts in posts}
            await r.zadd(feed_key, mapping)

    print(f"  ✓ Feeds done for {len(user_ids)} users")


async def main():
    print("=" * 50)
    print("Redis Cache Warm-up / Reconcile")
    print("=" * 50)
    async with Session() as db:
        await warm_like_counts(db)
        await warm_comment_counts(db)
        await warm_follow_counts(db)
        await warm_liked_sets(db)
        await warm_feeds(db)
    await engine.dispose()
    print("\n✅ Cache warm-up complete!")


if __name__ == "__main__":
    asyncio.run(main())

