"""
Post endpoints: create, get, delete, feed
"""
import hashlib
import io
import os
import time
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload

import aiofiles

from app.api.v1.deps import CurrentUser, OptionalUser, is_user_premium
from app.core.config import settings
from app.db.database import get_db
from app.models.models import Post, PostMedia, PostStatus, PostType, User, Hashtag, PostHashtag, Follow, SavedPost, Like
from app.schemas.schemas import CreatePostRequest, UpdatePostRequest, FeedResponse, PostOut, SaveResponse
from app.services import redis_service as rs
from app.worker.tasks import enqueue_process_media

router = APIRouter(prefix="/posts", tags=["posts"])

MEDIA_ROOT = Path(settings.MEDIA_ROOT)


def _media_url(path: Optional[str]) -> Optional[str]:
    if not path:
        return None
    if path.startswith("http://") or path.startswith("https://"):
        return path
    # Normalise Windows separators that may exist in older DB rows
    clean = path.replace("\\", "/").lstrip("/")
    if clean.startswith("media/"):
        clean = clean[len("media/"):].lstrip("/")
    return f"{settings.MEDIA_URL}/{clean}"


async def _posts_to_out_batch(
    posts: list[Post],
    current_user_id: Optional[int] = None,
    db: Optional[AsyncSession] = None,
) -> list[dict]:
    """Convert a batch of Post ORM objects to PostOut dicts using single Redis MGET/Pipelines and 1 SQL query."""
    if not posts:
        return []

    post_ids = [p.id for p in posts]

    # Batch Redis lookups
    like_counts = await rs.get_like_counts_batch(post_ids)
    comment_counts = await rs.get_comment_counts_batch(post_ids)

    # Batch likes check (PostgreSQL is the source of truth; survives Redis flushes)
    liked_ids: set[int] = set()
    if current_user_id and db:
        liked_res = await db.execute(
            select(Like.post_id).where(
                Like.user_id == current_user_id,
                Like.post_id.in_(post_ids),
            )
        )
        liked_ids = set(liked_res.scalars().all())
    elif current_user_id:
        liked_ids = await rs.are_posts_liked(current_user_id, post_ids)

    # Batch saved posts check
    saved_ids: set[int] = set()
    if current_user_id and db:
        saved_res = await db.execute(
            select(SavedPost.post_id).where(
                SavedPost.user_id == current_user_id,
                SavedPost.post_id.in_(post_ids),
            )
        )
        saved_ids = set(saved_res.scalars().all())

    post_outs = []
    for post in posts:
        media_out = [
            {
                "id": m.id,
                "original_path": _media_url(m.original_path),
                "small_path": _media_url(m.small_path),
                "medium_path": _media_url(m.medium_path),
                "large_path": _media_url(m.large_path),
                "thumbnail_path": _media_url(m.thumbnail_path),
                "width": m.width,
                "height": m.height,
                "mime_type": m.mime_type,
            }
            for m in (post.media or [])
        ]

        variants_out = [
            {
                "resolution": v.resolution,
                "hls_path": _media_url(v.hls_path),
                "master_path": _media_url(v.master_path),
                "width": v.width,
                "height": v.height,
                "bitrate_kbps": v.bitrate_kbps,
            }
            for v in (post.video_variants or [])
        ]

        author = post.author
        author_data = None
        if author:
            author_data = {
                "id": author.id,
                "username": author.username,
                "full_name": author.full_name,
                "avatar_url": _media_url(author.avatar_url),
                "bio": author.bio,
                "is_private": author.is_private,
                "is_premium": is_user_premium(author),
                "is_admin": author.is_admin,
                "created_at": author.created_at.isoformat(),
            }

        hashtags = []
        if post.post_hashtags:
            for ph in post.post_hashtags:
                if ph.hashtag:
                    hashtags.append(ph.hashtag.name)

        lc = like_counts.get(post.id)
        cc = comment_counts.get(post.id)

        post_outs.append({
            "id": post.id,
            "user_id": post.user_id,
            "caption": post.caption,
            "post_type": post.post_type,
            "status": post.status,
            "like_count": lc if lc is not None else post.like_count,
            "comment_count": cc if cc is not None else post.comment_count,
            "created_at": post.created_at.isoformat(),
            "author": author_data,
            "media": media_out,
            "video_variants": variants_out,
            "is_liked": post.id in liked_ids,
            "is_saved": post.id in saved_ids,
            "hashtags": hashtags,
        })

    return post_outs


async def _post_to_out(post: Post, current_user_id: Optional[int] = None, db: Optional[AsyncSession] = None) -> dict:
    """Convert single Post ORM object to PostOut dict."""
    batch = await _posts_to_out_batch([post], current_user_id, db)
    return batch[0]


async def _extract_hashtags(caption: Optional[str]) -> list[str]:
    if not caption:
        return []
    import re
    # Hashtags are stored lower-case so #Foo and #foo map to the same tag
    return list({t.lower() for t in re.findall(r"#(\w+)", caption) if len(t) <= 100})


@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_post(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
    caption: Optional[str] = Form(None),
    file: UploadFile = File(...),
):
    # Validate file size
    content = await file.read()
    if len(content) > settings.max_upload_size_bytes:
        raise HTTPException(status_code=413, detail="File too large")

    # Validate magic bytes with fallbacks
    mime = _detect_mime(content[:64], file.content_type, file.filename)
    all_allowed = settings.ALLOWED_IMAGE_TYPES + settings.ALLOWED_VIDEO_TYPES
    if mime not in all_allowed:
        raise HTTPException(status_code=415, detail=f"Desteklenmeyen dosya türü: {mime}")

    is_video = mime in settings.ALLOWED_VIDEO_TYPES
    post_type = PostType.video if is_video else PostType.photo

    # Save raw upload
    file_hash = hashlib.sha256(content).hexdigest()[:16]
    ext = Path(file.filename).suffix.lower() if file.filename else ".bin"
    uploads_dir = MEDIA_ROOT / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)
    upload_path = uploads_dir / f"{file_hash}{ext}"

    async with aiofiles.open(upload_path, "wb") as f:
        await f.write(content)

    # Create post record
    post = Post(
        user_id=current_user.id,
        caption=caption,
        post_type=post_type,
        status=PostStatus.processing,
    )
    db.add(post)
    await db.flush()

    # Create media record
    post_media = PostMedia(
        post_id=post.id,
        file_hash=file_hash,
        original_path=upload_path.relative_to(MEDIA_ROOT).as_posix(),
        mime_type=mime,
        size_bytes=len(content),
    )
    db.add(post_media)

    # Handle hashtags
    tags = await _extract_hashtags(caption)
    for tag_name in tags:
        result = await db.execute(select(Hashtag).where(Hashtag.name == tag_name))
        hashtag = result.scalar_one_or_none()
        if not hashtag:
            hashtag = Hashtag(name=tag_name, post_count=1)
            db.add(hashtag)
            await db.flush()
        else:
            hashtag.post_count += 1
        ph = PostHashtag(post_id=post.id, hashtag_id=hashtag.id)
        db.add(ph)

    await db.commit()
    await db.refresh(post)

    # Enqueue worker
    await enqueue_process_media(post.id, str(upload_path), is_video)

    return {"id": post.id, "status": "processing"}


@router.get("/feed", response_model=FeedResponse)
async def get_feed(
    current_user: OptionalUser,
    db: AsyncSession = Depends(get_db),
    cursor: Optional[float] = None,
    limit: int = 20,
):
    limit = min(limit, 50)
    current_user_id = current_user.id if current_user else None

    if current_user_id:
        post_ids, next_cursor = await rs.get_feed_post_ids(current_user_id, cursor, limit)
    else:
        post_ids, next_cursor = [], None

    if not post_ids:
        # Fallback: load recent posts from DB for users with cold feed or guests
        query = (
            select(Post)
            .where(Post.status == PostStatus.ready)
            .options(
                selectinload(Post.author),
                selectinload(Post.media),
                selectinload(Post.video_variants),
                selectinload(Post.post_hashtags).selectinload(PostHashtag.hashtag),
            )
            .order_by(Post.created_at.desc())
        )
        if cursor is not None:
            from datetime import datetime, timezone
            try:
                dt_cursor = datetime.fromtimestamp(cursor, tz=timezone.utc)
                query = query.where(Post.created_at < dt_cursor)
            except Exception:
                pass

        query = query.limit(limit + 1)
        result = await db.execute(query)
        posts = list(result.scalars().all())

        has_more = len(posts) > limit
        if has_more:
            posts = posts[:limit]
            next_cursor = posts[-1].created_at.timestamp() if posts else None
        else:
            next_cursor = None
    else:
        result = await db.execute(
            select(Post)
            .where(Post.id.in_(post_ids), Post.status == PostStatus.ready)
            .options(
                selectinload(Post.author),
                selectinload(Post.media),
                selectinload(Post.video_variants),
                selectinload(Post.post_hashtags).selectinload(PostHashtag.hashtag),
            )
        )
        # Preserve Redis sort order
        post_map = {p.id: p for p in result.scalars().all()}
        posts = [post_map[pid] for pid in post_ids if pid in post_map]

    # Prepend user's currently processing AND failed posts (video encoding / failed states) on first page
    if current_user_id and cursor is None:
        proc_res = await db.execute(
            select(Post)
            .where(
                Post.user_id == current_user_id,
                Post.status.in_([PostStatus.processing, PostStatus.failed]),
            )
            .order_by(Post.created_at.desc())
            .options(
                selectinload(Post.author),
                selectinload(Post.media),
                selectinload(Post.video_variants),
                selectinload(Post.post_hashtags).selectinload(PostHashtag.hashtag),
            )
        )
        proc_posts = list(proc_res.scalars().all())
        existing_ids = {p.id for p in posts}
        posts = [p for p in proc_posts if p.id not in existing_ids] + posts

    post_outs = await _posts_to_out_batch(posts, current_user_id, db)

    return FeedResponse(
        posts=post_outs,
        next_cursor=next_cursor,
        has_more=next_cursor is not None,
    )


@router.get("/saved", response_model=FeedResponse)
async def get_saved_posts(
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
    cursor_id: Optional[int] = None,
    limit: int = 20,
):
    limit = min(limit, 50)
    query = (
        select(Post)
        .join(SavedPost, SavedPost.post_id == Post.id)
        .where(SavedPost.user_id == current_user.id, Post.status == PostStatus.ready)
        .options(
            selectinload(Post.author),
            selectinload(Post.media),
            selectinload(Post.video_variants),
            selectinload(Post.post_hashtags).selectinload(PostHashtag.hashtag),
        )
        .order_by(SavedPost.id.desc())
    )
    if cursor_id:
        query = query.where(SavedPost.id < cursor_id)
    query = query.limit(limit + 1)

    result = await db.execute(query)
    posts = list(result.scalars().all())

    has_more = len(posts) > limit
    if has_more:
        posts = posts[:limit]

    post_outs = await _posts_to_out_batch(posts, current_user.id, db)
    return FeedResponse(
        posts=post_outs,
        next_cursor=posts[-1].id if has_more and posts else None,
        has_more=has_more,
    )


@router.post("/{post_id}/save", response_model=SaveResponse)
async def toggle_save_post(
    post_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    post_res = await db.execute(select(Post.id).where(Post.id == post_id, Post.status == PostStatus.ready))
    if not post_res.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Post not found")

    existing = await db.execute(
        select(SavedPost).where(SavedPost.user_id == current_user.id, SavedPost.post_id == post_id)
    )
    saved = existing.scalar_one_or_none()

    if saved:
        await db.delete(saved)
        await db.commit()
        return SaveResponse(is_saved=False, post_id=post_id)
    else:
        new_saved = SavedPost(user_id=current_user.id, post_id=post_id)
        db.add(new_saved)
        await db.commit()
        return SaveResponse(is_saved=True, post_id=post_id)


@router.patch("/{post_id}")
async def update_post(
    post_id: int,
    payload: UpdatePostRequest,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Post).where(Post.id == post_id))
    post = result.scalar_one_or_none()
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")
    if post.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not your post")

    if payload.caption is not None:
        post.caption = payload.caption.strip()

    await db.commit()
    await rs.invalidate_post_cache(post_id)
    return {"id": post.id, "caption": post.caption}


@router.delete("/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_post(
    post_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Post)
        .options(selectinload(Post.media), selectinload(Post.video_variants))
        .where(Post.id == post_id)
    )
    post = result.scalar_one_or_none()
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")
    if post.user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Not your post")

    # Clean up disk files
    import shutil
    try:
        # 1. Clean up HLS directory if video exists
        hls_dir = MEDIA_ROOT / "hls" / str(post_id)
        if hls_dir.exists() and hls_dir.is_dir():
            shutil.rmtree(hls_dir, ignore_errors=True)

        # 2. Clean up photos directory if photo exists
        photos_dir = MEDIA_ROOT / "photos" / str(post_id)
        if photos_dir.exists() and photos_dir.is_dir():
            shutil.rmtree(photos_dir, ignore_errors=True)

        # 3. Clean up uploaded original files
        for m in (post.media or []):
            for path_attr in (m.original_path, m.small_path, m.medium_path, m.large_path, m.thumbnail_path):
                if path_attr:
                    full_p = MEDIA_ROOT / path_attr
                    if full_p.exists() and full_p.is_file():
                        try:
                            full_p.unlink(missing_ok=True)
                        except Exception:
                            pass
    except Exception:
        pass

    # Remove from feeds
    try:
        followers_res = await db.execute(select(Follow.follower_id).where(Follow.following_id == current_user.id))
        f_ids = [r[0] for r in followers_res.all()] + [current_user.id]
        await rs.remove_from_feeds(f_ids, post_id)
    except Exception:
        pass

    await db.delete(post)
    await db.commit()
    await rs.purge_post_keys(post_id)
    await rs.invalidate_profile_cache(current_user.id)


@router.get("/{post_id}")
async def get_post(
    post_id: int,
    current_user: OptionalUser,
    db: AsyncSession = Depends(get_db),
):
    # Try Redis cache first
    cached = await rs.get_cached_post(post_id)
    if cached:
        if current_user:
            liked_res = await db.execute(
                select(Like.id).where(Like.user_id == current_user.id, Like.post_id == post_id)
            )
            cached["is_liked"] = liked_res.scalar_one_or_none() is not None
            saved_res = await db.execute(
                select(SavedPost.id).where(SavedPost.user_id == current_user.id, SavedPost.post_id == post_id)
            )
            cached["is_saved"] = saved_res.scalar_one_or_none() is not None
        else:
            cached["is_liked"] = False
            cached["is_saved"] = False
        return cached

    result = await db.execute(
        select(Post)
        .where(Post.id == post_id)
        .options(
            selectinload(Post.author),
            selectinload(Post.media),
            selectinload(Post.video_variants),
            selectinload(Post.post_hashtags).selectinload(PostHashtag.hashtag),
        )
    )
    post = result.scalar_one_or_none()
    if not post:
        raise HTTPException(status_code=404, detail="Post not found")

    data = await _post_to_out(post, current_user.id if current_user else None, db)
    # Only cache ready posts (never cache in-flight processing or failed states)
    if post.status == PostStatus.ready:
        cache_data = {**data, "is_liked": False, "is_saved": False}
        await rs.cache_post(post_id, cache_data)
    return data


def _detect_mime(header: bytes, client_content_type: Optional[str] = None, filename: Optional[str] = None) -> str:
    """Detect MIME type from magic bytes with fallback to client content-type and file extension."""
    signatures = {
        b"\xff\xd8\xff": "image/jpeg",
        b"\x89PNG\r\n\x1a\n": "image/png",
        b"GIF87a": "image/gif",
        b"GIF89a": "image/gif",
        b"\x1aE\xdf\xa3": "video/webm",
    }
    for sig, mime in signatures.items():
        if header.startswith(sig):
            return mime

    # RIFF formats (WebP vs AVI)
    if header.startswith(b"RIFF") and len(header) >= 12:
        if header[8:12] == b"WEBP":
            return "image/webp"
        if header[8:12] == b"AVI ":
            return "video/x-msvideo"

    # MP4 / MOV / 3GP detection
    if len(header) >= 8:
        box_type = header[4:8]
        if box_type in (b"ftyp", b"moov", b"mdat", b"free"):
            return "video/mp4"
        if box_type in (b"wide", b"skip"):
            return "video/quicktime"

    # Fallback 1: Client provided content-type
    allowed = set(settings.ALLOWED_IMAGE_TYPES + settings.ALLOWED_VIDEO_TYPES)
    if client_content_type and client_content_type.lower() in allowed:
        return client_content_type.lower()

    # Fallback 2: Extension mapping
    ext = Path(filename or "").suffix.lower()
    ext_map = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
        ".gif": "image/gif",
        ".mp4": "video/mp4",
        ".m4v": "video/mp4",
        ".mov": "video/quicktime",
        ".webm": "video/webm",
        ".avi": "video/x-msvideo",
    }
    if ext in ext_map:
        return ext_map[ext]

    return "application/octet-stream"

