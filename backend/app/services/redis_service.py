"""
Redis Service Layer - Counters, Feed, Cache, Rate Limiting
"""
import json
import time
from typing import Optional
import redis.asyncio as aioredis

from app.db.redis_client import get_redis

# ─────────────────────────── TTL Constants ──────────────────────────────
POST_CACHE_TTL = 300        # 5 min
PROFILE_CACHE_TTL = 120     # 2 min
SEARCH_CACHE_TTL = 60       # 1 min
FEED_MAX_SIZE = 500         # max post IDs per feed
FEED_TTL = 7 * 24 * 3600   # 7 days — feed sorted sets expire if not refreshed
RATE_LIMIT_WINDOW = 60      # seconds

# ─────────────────────────── KEY BUILDERS ───────────────────────────────

def key_post(post_id: int) -> str:
    return f"post:{post_id}"

def key_profile(user_id: int) -> str:
    return f"profile:{user_id}"

def key_feed(user_id: int) -> str:
    return f"feed:{user_id}"

def key_like_set(user_id: int) -> str:
    return f"user:{user_id}:liked_posts"

def key_like_count(post_id: int) -> str:
    return f"post:{post_id}:like_count"

def key_comment_count(post_id: int) -> str:
    return f"post:{post_id}:comment_count"

def key_follower_count(user_id: int) -> str:
    return f"user:{user_id}:follower_count"

def key_following_count(user_id: int) -> str:
    return f"user:{user_id}:following_count"

def key_search(query: str, search_type: str) -> str:
    return f"search:{search_type}:{query.lower()}"

def key_refresh_token(user_id: int, jti: str) -> str:
    return f"refresh:{user_id}:{jti}"

def key_rate_limit(user_id: int, action: str) -> str:
    return f"ratelimit:{user_id}:{action}"


# ─────────────────────────── LIKE OPERATIONS ────────────────────────────

LUA_TOGGLE_LIKE = """
local is_liked = redis.call('SISMEMBER', KEYS[1], ARGV[1])
local new_count
local liked_now
if is_liked == 1 then
    redis.call('SREM', KEYS[1], ARGV[1])
    new_count = redis.call('DECR', KEYS[2])
    if new_count < 0 then
        redis.call('SET', KEYS[2], 0)
        new_count = 0
    end
    liked_now = 0
else
    redis.call('SADD', KEYS[1], ARGV[1])
    new_count = redis.call('INCR', KEYS[2])
    liked_now = 1
end
return {liked_now, new_count}
"""


async def toggle_like(user_id: int, post_id: int) -> tuple[bool, int]:
    """
    Atomic like/unlike using Redis Lua script (SADD/SREM + INCR/DECR).
    Returns (is_liked_now, new_count).
    Completely eliminates race conditions, WatchError loops, and pipeline buffer bugs.
    """
    r = await get_redis()
    like_set_key = key_like_set(user_id)
    count_key = key_like_count(post_id)
    post_id_str = str(post_id)

    res = await r.eval(LUA_TOGGLE_LIKE, 2, like_set_key, count_key, post_id_str)
    liked_now = bool(res[0])
    new_count = max(0, int(res[1]))
    return liked_now, new_count


async def is_post_liked(user_id: int, post_id: int) -> bool:
    r = await get_redis()
    return bool(await r.sismember(key_like_set(user_id), str(post_id)))


async def are_posts_liked(user_id: int, post_ids: list[int]) -> set[int]:
    """Check like status for multiple posts in a single Redis pipeline."""
    if not post_ids:
        return set()
    r = await get_redis()
    like_set_key = key_like_set(user_id)
    async with r.pipeline(transaction=False) as pipe:
        for pid in post_ids:
            pipe.sismember(like_set_key, str(pid))
        results = await pipe.execute()
    return {pid for pid, is_liked in zip(post_ids, results) if is_liked}


async def get_like_count(post_id: int) -> Optional[int]:
    r = await get_redis()
    val = await r.get(key_like_count(post_id))
    return int(val) if val is not None else None


async def get_like_counts_batch(post_ids: list[int]) -> dict[int, Optional[int]]:
    """Fetch like counts for multiple posts in a single MGET call."""
    if not post_ids:
        return {}
    r = await get_redis()
    keys = [key_like_count(pid) for pid in post_ids]
    values = await r.mget(*keys)
    return {pid: int(v) if v is not None else None for pid, v in zip(post_ids, values)}


async def set_like_count(post_id: int, count: int) -> None:
    r = await get_redis()
    await r.set(key_like_count(post_id), count)


async def sync_like_state(user_id: int, post_id: int, liked: bool, count: int) -> None:
    """Mirror the authoritative (PostgreSQL) like state into Redis."""
    r = await get_redis()
    async with r.pipeline(transaction=True) as pipe:
        if liked:
            pipe.sadd(key_like_set(user_id), str(post_id))
        else:
            pipe.srem(key_like_set(user_id), str(post_id))
        pipe.set(key_like_count(post_id), max(0, count))
        await pipe.execute()


# ─────────────────────────── COMMENT COUNTER ────────────────────────────

async def incr_comment_count(post_id: int, delta: int = 1) -> int:
    r = await get_redis()
    return await r.incrby(key_comment_count(post_id), delta)


async def get_comment_count(post_id: int) -> Optional[int]:
    r = await get_redis()
    val = await r.get(key_comment_count(post_id))
    return int(val) if val is not None else None


async def get_comment_counts_batch(post_ids: list[int]) -> dict[int, Optional[int]]:
    """Fetch comment counts for multiple posts in a single MGET call."""
    if not post_ids:
        return {}
    r = await get_redis()
    keys = [key_comment_count(pid) for pid in post_ids]
    values = await r.mget(*keys)
    return {pid: int(v) if v is not None else None for pid, v in zip(post_ids, values)}


async def set_comment_count(post_id: int, count: int) -> None:
    r = await get_redis()
    await r.set(key_comment_count(post_id), count)


# ─────────────────────────── FOLLOWER COUNTERS ──────────────────────────

async def incr_follower_count(user_id: int, delta: int = 1) -> None:
    r = await get_redis()
    await r.incrby(key_follower_count(user_id), delta)


async def incr_following_count(user_id: int, delta: int = 1) -> None:
    r = await get_redis()
    await r.incrby(key_following_count(user_id), delta)


async def set_follower_count(user_id: int, count: int) -> None:
    r = await get_redis()
    await r.set(key_follower_count(user_id), count)


async def set_following_count(user_id: int, count: int) -> None:
    r = await get_redis()
    await r.set(key_following_count(user_id), count)


async def seed_follow_counts_if_missing(user_id: int, follower_count: int, following_count: int) -> None:
    """Seed Redis counters only if they don't already exist (NX = set if not exists)."""
    r = await get_redis()
    async with r.pipeline(transaction=False) as pipe:
        pipe.set(key_follower_count(user_id), follower_count, nx=True)
        pipe.set(key_following_count(user_id), following_count, nx=True)
        await pipe.execute()


async def get_follow_counts(user_id: int) -> dict:
    r = await get_redis()
    fc = await r.get(key_follower_count(user_id))
    fg = await r.get(key_following_count(user_id))
    return {
        "follower_count": int(fc) if fc else 0,
        "following_count": int(fg) if fg else 0,
    }


# ─────────────────────────── FEED (Sorted Set) ──────────────────────────

async def add_to_feeds(follower_ids: list[int], post_id: int, timestamp: float) -> None:
    """Fan-out: add post_id to each follower's feed sorted set, then trim and refresh TTL."""
    r = await get_redis()
    async with r.pipeline(transaction=False) as pipe:
        for fid in follower_ids:
            feed_key = key_feed(fid)
            pipe.zadd(feed_key, {str(post_id): timestamp})
            pipe.zremrangebyrank(feed_key, 0, -(FEED_MAX_SIZE + 1))
            pipe.expire(feed_key, FEED_TTL)   # reset 7-day TTL on every write
        await pipe.execute()


async def remove_from_feeds(follower_ids: list[int], post_id: int) -> None:
    r = await get_redis()
    async with r.pipeline(transaction=False) as pipe:
        for fid in follower_ids:
            pipe.zrem(key_feed(fid), str(post_id))
        await pipe.execute()


async def remove_posts_from_feed(user_id: int, post_ids: list[int]) -> None:
    """Remove many posts from a single user's feed in one round-trip."""
    if not post_ids:
        return
    r = await get_redis()
    await r.zrem(key_feed(user_id), *[str(pid) for pid in post_ids])


async def get_feed_post_ids(
    user_id: int,
    cursor_score: Optional[float] = None,
    limit: int = 20,
) -> tuple[list[int], Optional[float]]:
    """
    Returns (post_ids, next_cursor_score).
    Uses ZREVRANGEBYSCORE for keyset pagination.
    """
    r = await get_redis()
    max_score = cursor_score if cursor_score is not None else "+inf"
    if cursor_score is not None:
        max_score = f"({cursor_score}"   # exclusive

    items = await r.zrevrangebyscore(
        key_feed(user_id), max=max_score, min="-inf",
        withscores=True, start=0, num=limit,
    )
    if not items:
        return [], None

    post_ids = [int(item[0]) for item in items]
    next_cursor = items[-1][1] if len(items) == limit else None
    return post_ids, next_cursor


async def add_post_to_own_feed(user_id: int, post_id: int, timestamp: float) -> None:
    r = await get_redis()
    feed_key = key_feed(user_id)
    async with r.pipeline(transaction=False) as pipe:
        pipe.zadd(feed_key, {str(post_id): timestamp})
        pipe.zremrangebyrank(feed_key, 0, -(FEED_MAX_SIZE + 1))
        pipe.expire(feed_key, FEED_TTL)
        await pipe.execute()


def _json_default(obj):
    if hasattr(obj, "isoformat"):
        return obj.isoformat()
    return str(obj)


# ─────────────────────────── POST / PROFILE CACHE ───────────────────────

async def cache_post(post_id: int, data: dict) -> None:
    try:
        r = await get_redis()
        await r.setex(key_post(post_id), POST_CACHE_TTL, json.dumps(data, default=_json_default))
    except Exception:
        pass


async def get_cached_post(post_id: int) -> Optional[dict]:
    try:
        r = await get_redis()
        raw = await r.get(key_post(post_id))
        return json.loads(raw) if raw else None
    except Exception:
        return None


async def invalidate_post_cache(post_id: int) -> None:
    """Drop only the cached post JSON. Counters are kept (they are the live source for counts)."""
    try:
        r = await get_redis()
        await r.delete(key_post(post_id))
    except Exception:
        pass


async def purge_post_keys(post_id: int) -> None:
    """Remove every Redis key belonging to a post (used when the post is deleted)."""
    try:
        r = await get_redis()
        await r.delete(key_post(post_id), key_like_count(post_id), key_comment_count(post_id))
    except Exception:
        pass


async def cache_profile(user_id: int, data: dict) -> None:
    try:
        r = await get_redis()
        await r.setex(key_profile(user_id), PROFILE_CACHE_TTL, json.dumps(data, default=_json_default))
    except Exception:
        pass


async def get_cached_profile(user_id: int) -> Optional[dict]:
    try:
        r = await get_redis()
        raw = await r.get(key_profile(user_id))
        return json.loads(raw) if raw else None
    except Exception:
        return None


async def invalidate_profile_cache(user_id: int) -> None:
    try:
        r = await get_redis()
        await r.delete(key_profile(user_id))
    except Exception:
        pass


# ─────────────────────────── SEARCH CACHE ───────────────────────────────

async def cache_search(query: str, search_type: str, results: list | dict) -> None:
    try:
        r = await get_redis()
        await r.setex(key_search(query, search_type), SEARCH_CACHE_TTL, json.dumps(results, default=_json_default))
    except Exception:
        pass


async def get_cached_search(query: str, search_type: str) -> Optional[list | dict]:
    try:
        r = await get_redis()
        raw = await r.get(key_search(query, search_type))
        return json.loads(raw) if raw else None
    except Exception:
        return None


# ─────────────────────────── RATE LIMITING ──────────────────────────────

async def check_rate_limit(user_id: int, action: str, max_requests: int) -> bool:
    """Returns True if request is allowed, False if rate limited."""
    r = await get_redis()
    rk = key_rate_limit(user_id, action)
    count = await r.incr(rk)
    if count == 1:
        await r.expire(rk, RATE_LIMIT_WINDOW)
    return count <= max_requests


# ─────────────────────────── REFRESH TOKENS ─────────────────────────────

async def store_refresh_token(user_id: int, jti: str, ttl_seconds: int) -> None:
    r = await get_redis()
    await r.setex(key_refresh_token(user_id, jti), ttl_seconds, "1")


async def validate_refresh_token(user_id: int, jti: str) -> bool:
    r = await get_redis()
    return bool(await r.exists(key_refresh_token(user_id, jti)))


async def revoke_refresh_token(user_id: int, jti: str) -> None:
    r = await get_redis()
    await r.delete(key_refresh_token(user_id, jti))

