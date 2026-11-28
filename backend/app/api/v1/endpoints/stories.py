"""
Story endpoints: create, feed, delete
24-hour ephemeral content
"""
from datetime import datetime, timezone, timedelta
import asyncio
import hashlib
import io
import shutil
from pathlib import Path
from typing import Optional, List

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_
from sqlalchemy.orm import selectinload
from PIL import Image, ImageOps
import aiofiles

from app.api.v1.deps import CurrentUser, OptionalUser, is_user_premium
from app.core.config import settings
from app.db.database import get_db
from app.models.models import Story, User, Follow
from app.schemas.schemas import StoryOut, StoryUserGroup, UserPublic

router = APIRouter(prefix="/stories", tags=["stories"])

MEDIA_ROOT = Path(settings.MEDIA_ROOT)


def _media_url(path: str) -> str:
    if path.startswith("http://") or path.startswith("https://"):
        return path
    return f"{settings.MEDIA_URL}/{path.replace(chr(92), '/').lstrip('/')}"


@router.post("", response_model=StoryOut, status_code=status.HTTP_201_CREATED)
async def create_story(
    current_user: CurrentUser,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    content = await file.read()
    is_prem = is_user_premium(current_user)
    max_story_bytes = 100 * 1024 * 1024 if is_prem else 50 * 1024 * 1024
    if len(content) > max_story_bytes:
        limit_mb = 100 if is_prem else 50
        raise HTTPException(status_code=413, detail=f"Story media too large (max {limit_mb}MB)")

    file_hash = hashlib.sha256(content).hexdigest()[:16]
    stories_dir = MEDIA_ROOT / "stories"
    stories_dir.mkdir(parents=True, exist_ok=True)

    content_type = file.content_type or ""
    is_video = "video" in content_type.lower() or Path(file.filename or "").suffix.lower() in (".mp4", ".mov", ".webm")

    if is_video:
        raw_temp = stories_dir / f"raw_{file_hash}.bin"
        async with aiofiles.open(raw_temp, "wb") as f:
            await f.write(content)

        out_path = stories_dir / f"{file_hash}.mp4"

        # Compress to 720x1280 (9:16 mobile story standard) H.264 + AAC + faststart
        cmd = [
            settings.FFMPEG_PATH, "-hide_banner", "-y",
            "-i", str(raw_temp),
            "-vf", "scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "26",
            "-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "2",
            "-movflags", "+faststart",
            str(out_path),
        ]
        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            await proc.communicate()
            if not out_path.exists() or out_path.stat().st_size == 0:
                shutil.copy(raw_temp, out_path)
        except Exception:
            shutil.copy(raw_temp, out_path)
        finally:
            if raw_temp.exists():
                try:
                    raw_temp.unlink()
                except Exception:
                    pass

        media_type = "video"
        rel_path = str(out_path.relative_to(MEDIA_ROOT)).replace("\\", "/")
    else:
        # Optimize image with PIL
        try:
            img = Image.open(io.BytesIO(content))
            img = ImageOps.exif_transpose(img)
            img = img.convert("RGB")
            img.thumbnail((1080, 1920))
            out_path = stories_dir / f"{file_hash}.webp"
            img.save(out_path, format="WEBP", quality=85)
            media_type = "photo"
            rel_path = str(out_path.relative_to(MEDIA_ROOT)).replace("\\", "/")
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid image file")

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=48 if is_prem else 24)

    story = Story(
        user_id=current_user.id,
        media_path=rel_path,
        media_type=media_type,
        created_at=now,
        expires_at=expires_at,
    )
    db.add(story)
    await db.commit()
    await db.refresh(story)

    return StoryOut(
        id=story.id,
        user_id=story.user_id,
        author=UserPublic.model_validate(current_user),
        media_path=story.media_path,
        media_url=_media_url(story.media_path),
        media_type=story.media_type,
        created_at=story.created_at,
        expires_at=story.expires_at,
    )


@router.get("/feed", response_model=List[StoryUserGroup])
async def get_stories_feed(
    current_user: OptionalUser,
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)

    if current_user:
        # Get followings
        followings_res = await db.execute(
            select(Follow.following_id).where(Follow.follower_id == current_user.id)
        )
        relevant_uids = [r[0] for r in followings_res.all()]
        if current_user.id not in relevant_uids:
            relevant_uids.insert(0, current_user.id)

        # Fetch active stories for user and followed accounts
        result = await db.execute(
            select(Story)
            .options(selectinload(Story.author))
            .where(
                Story.user_id.in_(relevant_uids),
                Story.expires_at > now,
            )
            .order_by(Story.created_at.asc())
        )
    else:
        # For guests: fetch recent public active stories
        result = await db.execute(
            select(Story)
            .options(selectinload(Story.author))
            .where(Story.expires_at > now)
            .order_by(Story.created_at.desc())
            .limit(30)
        )

    stories = result.scalars().all()

    # Group by user
    grouped: dict[int, list[StoryOut]] = {}
    user_map: dict[int, User] = {}

    for s in stories:
        if s.author:
            user_map[s.user_id] = s.author
        if s.user_id not in grouped:
            grouped[s.user_id] = []
        grouped[s.user_id].append(
            StoryOut(
                id=s.id,
                user_id=s.user_id,
                author=UserPublic.model_validate(s.author) if s.author else None,
                media_path=s.media_path,
                media_url=_media_url(s.media_path),
                media_type=s.media_type,
                created_at=s.created_at,
                expires_at=s.expires_at,
            )
        )

    # Sort groups so current_user is first if logged in
    groups: List[StoryUserGroup] = []
    if current_user and current_user.id in grouped:
        groups.append(
            StoryUserGroup(
                user=UserPublic.model_validate(current_user),
                stories=grouped[current_user.id],
            )
        )

    for uid, u_stories in grouped.items():
        if (not current_user or uid != current_user.id) and uid in user_map:
            groups.append(
                StoryUserGroup(
                    user=UserPublic.model_validate(user_map[uid]),
                    stories=u_stories,
                )
            )

    return groups


@router.delete("/{story_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_story(
    story_id: int,
    current_user: CurrentUser,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Story).where(Story.id == story_id))
    story = result.scalar_one_or_none()
    if not story:
        raise HTTPException(status_code=404, detail="Story not found")
    if story.user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Not your story")

    try:
        p = MEDIA_ROOT / story.media_path
        if p.exists():
            p.unlink(missing_ok=True)
    except Exception:
        pass

    await db.delete(story)
    await db.commit()

