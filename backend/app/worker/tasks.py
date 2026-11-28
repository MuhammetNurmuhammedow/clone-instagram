"""
Worker tasks: media processing via FFmpeg (fMP4 HLS) and Pillow (photos)
ARQ-based async worker — works on Windows (unlike Celery with fork)

Video encoding strategy (industry-standard, same approach as Netflix/YouTube/Instagram):
  - Format:    fMP4 HLS (fragmented MP4 segments = .m4s files + init.mp4)
  - Version:   HLS v7 (required for fMP4)
  - Codec:     H.264 High profile (avc1.640020)
  - Encoder:   h264_mf (Windows MediaFoundation HW) → libx264 (CPU fallback)
  - GOP:       Fixed 2-second keyframe interval (consistent ABR switching)
  - Segments:  2-second duration (lower latency than 4s)
  - Audio:     AAC-LC, 48kHz (broadcast standard)
  - Quality:   CRF mode for libx264, bitrate-capped for h264_mf (MF has no CRF)
"""
import asyncio
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Optional

import aiofiles
from arq import ArqRedis
from PIL import Image, ExifTags

from app.core.config import settings
from app.core.logging import logger
from app.db.database import AsyncSessionLocal
from app.models.models import Post, PostMedia, PostStatus, PostType, VideoVariant, VideoResolution
from sqlalchemy import select
from sqlalchemy.orm import selectinload

MEDIA_ROOT = Path(settings.MEDIA_ROOT)
FFMPEG = settings.FFMPEG_PATH
FFPROBE = settings.FFPROBE_PATH

# ─────────────────────────── Video Profiles ──────────────────────────────
# (name, width, height, crf_libx264, maxrate_kbps, audio_bitrate)
# CRF gives better quality/size than pure CBR — industry best practice.
# maxrate caps worst-case bitrate so network buffers don't fill up.
# "2k" name kept for DB enum compatibility (VideoResolution.r2k maps to this).

VIDEO_PROFILES = [
    # name    W     H    CRF  maxrate  audio
    ("360p",  640,  360,  28,  800,   "96k"),
    ("720p", 1280,  720,  24, 2500,  "128k"),
    ("2k",   1920, 1080,  22, 5000,  "192k"),   # 1080p dims, name kept for DB compat
]

# H.264 High Profile level for codec string in master playlist
# Level 3.2 → up to 1080p30 — covers all three profiles
H264_CODEC_STRING = "avc1.640020"   # High profile (64), level 3.2 (0x20)
AAC_CODEC_STRING  = "mp4a.40.2"    # AAC-LC

# ─────────────────────────── GPU / Encoder Detection ─────────────────────

def _detect_best_encoder() -> str:
    """
    Encoder priority (fastest → slowest on Windows without NVIDIA):
      1. h264_mf  — Windows MediaFoundation HW encoder (fastest on Windows)
      2. libx264  — CPU software (universal fallback)

    NVENC excluded: requires nvcuda.dll (NVIDIA CUDA driver).
    hevc_mf excluded: unreliable on many Windows configs (error 0x80004005).
    """
    try:
        test = subprocess.run(
            [FFMPEG, "-hide_banner",
             "-f", "lavfi", "-i", "nullsrc=s=320x240:d=0.5",
             "-c:v", "h264_mf", "-f", "null", "-"],
            capture_output=True, timeout=15,
        )
        if test.returncode == 0:
            logger.info("encoder_selected", encoder="h264_mf", reason="Windows MediaFoundation HW")
            return "h264_mf"
    except Exception as exc:
        logger.warning("h264_mf_probe_failed", error=str(exc))
    logger.info("encoder_selected", encoder="libx264", reason="CPU software fallback")
    return "libx264"


_ENCODER_CACHE: Optional[str] = None


def get_encoder() -> str:
    """
    Lazily detect the encoder the first time a video is processed.
    (Previously this ran at import time, which made the *API server* spawn an
    FFmpeg probe on startup because posts.py imports this module.)
    """
    global _ENCODER_CACHE
    if _ENCODER_CACHE is None:
        _ENCODER_CACHE = _detect_best_encoder()
    return _ENCODER_CACHE


# ─────────────────────────── Video Probing ───────────────────────────────

async def _probe_video(path: str) -> dict:
    """Get video width / height / duration and audio track presence via ffprobe."""
    cmd = [
        FFPROBE,
        "-v", "quiet",
        "-print_format", "json",
        "-show_streams",
        path,
    ]
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, _ = await proc.communicate()
    try:
        info = json.loads(stdout)
    except Exception:
        return {"width": 0, "height": 0, "duration": 0, "has_audio": False}

    width = 0
    height = 0
    duration = 0.0
    has_audio = False

    for stream in info.get("streams", []):
        codec_type = stream.get("codec_type")
        if codec_type == "video" and width == 0:
            width = int(stream.get("width", 0) or 0)
            height = int(stream.get("height", 0) or 0)
            duration = float(stream.get("duration", 0) or 0)
        elif codec_type == "audio":
            has_audio = True

    return {
        "width": width,
        "height": height,
        "duration": duration,
        "has_audio": has_audio,
    }


# ─────────────────────────── fMP4 HLS Encoding ───────────────────────────

async def _encode_hls_variant(
    input_path: str,
    output_dir: Path,
    name: str,
    width: int,
    height: int,
    crf: int,
    maxrate_kbps: int,
    audio_bitrate: str,
    encoder: str,
    has_audio: bool = True,
) -> Optional[Path]:
    """
    Encode one HLS ABR variant using fMP4 segments (.m4s + init.mp4).

    Output layout:
        {output_dir}/{name}/
            init.mp4          ← fMP4 init segment (moov box)
            seg_0000.m4s      ← 2-second media segments
            seg_0001.m4s
            ...
            index.m3u8        ← variant playlist (HLS v7)
    """
    variant_dir = output_dir / name
    variant_dir.mkdir(parents=True, exist_ok=True)
    playlist = variant_dir / "index.m3u8"
    init_file = variant_dir / "init.mp4"

    # ── RESUME CHECK: If variant already completed previously, skip re-encoding ──
    if playlist.exists() and init_file.exists():
        try:
            async with aiofiles.open(playlist, "r", encoding="utf-8") as pf:
                content = await pf.read()
            # A valid completed VOD HLS variant must have #EXT-X-ENDLIST and at least one segment
            if "#EXT-X-ENDLIST" in content and any(variant_dir.glob("*.m4s")):
                logger.info("hls_variant_resumed_from_disk", variant=name, path=str(playlist))
                return playlist
        except Exception:
            pass

    # Scale to target, letterbox/pillarbox to exact dimensions, no upscaling
    vf = (
        f"scale={width}:{height}:"
        f"force_original_aspect_ratio=decrease,"
        f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black,"
        f"setsar=1"
    )

    # Fixed GOP = 2 seconds at 30fps → 60 frames.
    # This is *mandatory* for clean HLS segment boundaries.
    gop = 60    # keyframe every 60 frames
    fps_filter = "fps=fps=30"   # normalise to 30fps

    # ── Encoder-specific args ────────────────────────────────────────────
    if encoder == "h264_mf":
        # MediaFoundation HW: fast bitrate mode on Windows
        enc_args = [
            "-c:v", "h264_mf",
            "-b:v", f"{maxrate_kbps}k",
            "-maxrate", f"{maxrate_kbps}k",
            "-bufsize", f"{maxrate_kbps * 2}k",
        ]
    else:
        # libx264 CRF mode: best quality-per-bit, capped by maxrate
        enc_args = [
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-crf", str(crf),
            "-maxrate", f"{maxrate_kbps}k",
            "-bufsize", f"{maxrate_kbps * 2}k",
            "-profile:v", "high",
            "-level:v", "4.0",
            "-x264-params", "nal-hrd=cbr:force-cfr=1",
        ]

    cmd = [
        FFMPEG, "-hide_banner", "-y",
        "-i", str(Path(input_path).resolve()),
    ]
    if not has_audio:
        # Generate silent stereo track so stream always has valid AAC audio for HLS ABR
        cmd.extend(["-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000"])

    cmd.extend([
        # Video filters: scale + fps normalise
        "-vf", f"{fps_filter},{vf}",
        *enc_args,
        # Fixed GOP (critical for HLS)
        "-g", str(gop),
        "-keyint_min", str(gop),
        "-sc_threshold", "0",   # disable scene-cut detection → consistent keyframes
        # Audio: AAC-LC @ 48kHz (broadcast standard)
        "-c:a", "aac",
        "-b:a", audio_bitrate,
        "-ar", "48000",
        "-ac", "2",
    ])
    if not has_audio:
        cmd.append("-shortest")

    cmd.extend([
        # ── fMP4 HLS muxer settings ──────────────────────────────────────
        "-f", "hls",
        "-hls_time", "2",                   # 2-second segments (lower latency)
        "-hls_list_size", "0",              # keep all segments in playlist (VOD)
        "-hls_playlist_type", "vod",        # mark playlist as VOD
        "-hls_segment_type", "fmp4",        # KEY: fragmented MP4 instead of MPEG-TS
        "-hls_fmp4_init_filename", "init.mp4",
        "-hls_segment_filename", "seg_%04d.m4s",
        "-hls_flags", "independent_segments+split_by_time",
        # movflags faststart on init segment for immediate playback
        "-movflags", "+faststart",
        "index.m3u8",
    ])

    proc = await asyncio.create_subprocess_exec(
        *cmd,
        cwd=str(variant_dir),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    _, stderr = await proc.communicate()

    if proc.returncode != 0:
        err_tail = stderr.decode(errors="replace")[-800:]
        logger.error("ffmpeg_variant_failed", variant=name, encoder=encoder, error=err_tail)
        # Fallback: retry with libx264 if h264_mf failed
        if encoder == "h264_mf":
            logger.warning("h264_mf_failed_fallback_libx264", variant=name)
            return await _encode_hls_variant(
                input_path, output_dir, name, width, height,
                crf, maxrate_kbps, audio_bitrate, "libx264", has_audio=has_audio
            )
        return None

    logger.info("hls_variant_encoded", variant=name, encoder=encoder, format="fmp4")
    return playlist


# ─────────────────────────── Master Playlist ─────────────────────────────

async def _write_master_playlist(output_dir: Path, encoded: list[dict]) -> Path:
    """
    Write HLS master.m3u8 referencing all variant playlists.
    Uses HLS version 7 (required for fMP4 segments).
    Codec string: avc1.640020 (H.264 High profile level 3.2) + mp4a.40.2 (AAC-LC).
    """
    lines = [
        "#EXTM3U",
        "#EXT-X-VERSION:7",          # v7 required for fMP4
        "#EXT-X-INDEPENDENT-SEGMENTS",
        "",
    ]
    # Sort by bandwidth ascending (hls.js prefers this order for ABR)
    encoded_sorted = sorted(encoded, key=lambda v: v["maxrate_kbps"])

    for v in encoded_sorted:
        bw   = v["maxrate_kbps"] * 1000
        res  = f"{v['width']}x{v['height']}"
        name = v["name"]
        lines.append(
            f'#EXT-X-STREAM-INF:BANDWIDTH={bw},'
            f'RESOLUTION={res},'
            f'FRAME-RATE=30.000,'
            f'CODECS="{H264_CODEC_STRING},{AAC_CODEC_STRING}"'
        )
        lines.append(f"{name}/index.m3u8")
        lines.append("")

    master_path = output_dir / "master.m3u8"
    async with aiofiles.open(master_path, "w", newline="\n") as f:
        await f.write("\n".join(lines))

    logger.info("master_playlist_written", path=str(master_path), variants=len(encoded))
    return master_path


# ─────────────────────────── Thumbnail ───────────────────────────────────

async def _generate_thumbnail(input_path: str, output_dir: Path) -> Optional[Path]:
    """Extract a good thumbnail frame and downscale to 640x360."""
    thumb_path = output_dir / "thumbnail.jpg"
    if thumb_path.exists() and thumb_path.stat().st_size > 0:
        return thumb_path
    cmd = [
        FFMPEG, "-hide_banner", "-y",
        "-i", input_path,
        "-vf", "thumbnail=300,scale=640:360:force_original_aspect_ratio=decrease",
        "-frames:v", "1",
        "-q:v", "3",
        str(thumb_path),
    ]
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    await proc.communicate()
    return thumb_path if thumb_path.exists() else None


# ─────────────────────────── Video Pipeline ──────────────────────────────

async def process_video(post_id: int, upload_path: str) -> bool:
    """Full fMP4 HLS encoding pipeline."""
    async with AsyncSessionLocal() as db:
        post_result = await db.execute(select(Post).where(Post.id == post_id))
        post = post_result.scalar_one_or_none()
        if not post:
            logger.error("process_video_no_post", post_id=post_id)
            return False

        media_result = await db.execute(select(PostMedia).where(PostMedia.post_id == post_id))
        media = media_result.scalar_one_or_none()

        try:
            probe = await _probe_video(upload_path)
            src_width, src_height = probe["width"], probe["height"]
            if src_width == 0:
                raise ValueError(f"Cannot read video dimensions from: {upload_path}")

            logger.info("video_probe", post_id=post_id,
                        w=src_width, h=src_height, duration=probe["duration"])

            hls_root = MEDIA_ROOT / "hls" / str(post_id)
            hls_root.mkdir(parents=True, exist_ok=True)

            # Only encode profiles that don't exceed source resolution
            applicable = [
                (name, w, h, crf, bw, ab)
                for name, w, h, crf, bw, ab in VIDEO_PROFILES
                if h <= src_height
            ]
            if not applicable:
                # Source smaller than 360p — use source dims, lowest profile settings
                applicable = [("360p", src_width, src_height, 28, 800, "96k")]

            logger.info("encoding_profiles", post_id=post_id,
                        profiles=[a[0] for a in applicable])

            # Encode all variants concurrently (they don't share GPU memory anyway)
            has_audio = probe.get("has_audio", True)
            encoder = await asyncio.to_thread(get_encoder)
            coros = [
                _encode_hls_variant(
                    upload_path, hls_root, name, w, h, crf, bw, ab, encoder, has_audio=has_audio
                )
                for name, w, h, crf, bw, ab in applicable
            ]
            results = await asyncio.gather(*coros, return_exceptions=True)

            encoded_variants = []
            for i, playlist_path in enumerate(results):
                if isinstance(playlist_path, Exception) or playlist_path is None:
                    logger.warning("variant_skipped", profile=applicable[i][0])
                    continue
                name, w, h, crf, bw, ab = applicable[i]
                rel_path = playlist_path.relative_to(MEDIA_ROOT).as_posix()
                encoded_variants.append({
                    "name": name,
                    "width": w,
                    "height": h,
                    "crf": crf,
                    "maxrate_kbps": bw,
                    "playlist_rel": rel_path,
                })

            if not encoded_variants:
                raise ValueError("All encoding variants failed — check FFmpeg logs above")

            # Check if post was deleted while encoding was in progress
            check_res = await db.execute(select(Post.id).where(Post.id == post_id))
            if not check_res.scalar_one_or_none():
                logger.info("post_deleted_during_encoding_aborting", post_id=post_id)
                shutil.rmtree(hls_root, ignore_errors=True)
                return False

            # Write master playlist
            master_path = await _write_master_playlist(hls_root, encoded_variants)
            master_rel = master_path.relative_to(MEDIA_ROOT).as_posix()

            # Generate thumbnail
            thumb_path = await _generate_thumbnail(upload_path, hls_root)
            thumb_rel = thumb_path.relative_to(MEDIA_ROOT).as_posix() if thumb_path else None

            # Persist to DB
            resolution_map = {
                "360p": VideoResolution.r360p,
                "720p": VideoResolution.r720p,
                "2k":   VideoResolution.r2k,
            }
            for ev in encoded_variants:
                variant = VideoVariant(
                    post_id=post_id,
                    resolution=resolution_map[ev["name"]],
                    hls_path=ev["playlist_rel"],
                    master_path=master_rel,
                    width=ev["width"],
                    height=ev["height"],
                    bitrate_kbps=ev["maxrate_kbps"],
                )
                db.add(variant)

            if media and thumb_rel:
                media.thumbnail_path = thumb_rel

            post.status = PostStatus.ready
            await db.commit()

            # Invalidate Redis caches so clients get the ready video immediately
            from app.services import redis_service as rs
            await rs.invalidate_post_cache(post_id)
            await rs.invalidate_profile_cache(post.user_id)

            logger.info("video_processing_complete", post_id=post_id,
                        variants=len(encoded_variants), master=master_rel)

            # Fan-out to followers' Redis feeds
            await _fan_out_post(post_id, post.user_id, post.created_at.timestamp())
            return True

        except Exception as exc:
            logger.error("video_processing_failed", post_id=post_id, error=str(exc))
            try:
                await db.rollback()
                post_res = await db.execute(select(Post).where(Post.id == post_id))
                p = post_res.scalar_one_or_none()
                if p:
                    p.status = PostStatus.failed
                    await db.commit()
            except Exception:
                pass
            return False


# ─────────────────────────── Photo Processing ───────────────────────────

PHOTO_SIZES = [
    ("small",  320,  320),
    ("medium", 640,  640),
    ("large", 1080, 1080),
]


async def process_photo(post_id: int, upload_path: str) -> bool:
    async with AsyncSessionLocal() as db:
        post_result = await db.execute(select(Post).where(Post.id == post_id))
        post = post_result.scalar_one_or_none()
        if not post:
            return False

        media_result = await db.execute(select(PostMedia).where(PostMedia.post_id == post_id))
        media = media_result.scalar_one_or_none()

        try:
            photos_dir = MEDIA_ROOT / "photos" / str(post_id)
            photos_dir.mkdir(parents=True, exist_ok=True)

            img = Image.open(upload_path)
            img = _strip_exif(img)
            if img.mode != "RGB":
                img = img.convert("RGB")

            if media:
                media.width, media.height = img.size

            paths = {}
            for size_name, max_w, max_h in PHOTO_SIZES:
                resized = img.copy()
                resized.thumbnail((max_w, max_h), Image.LANCZOS)
                file_name = f"{size_name}.webp"
                out_path = photos_dir / file_name
                await asyncio.to_thread(_save_webp, resized, str(out_path))
                paths[size_name] = out_path.relative_to(MEDIA_ROOT).as_posix()

            if media:
                media.small_path  = paths.get("small")
                media.medium_path = paths.get("medium")
                media.large_path  = paths.get("large")

            post.status = PostStatus.ready
            await db.commit()

            # Invalidate Redis caches so clients get the ready photo immediately
            from app.services import redis_service as rs
            await rs.invalidate_post_cache(post_id)
            await rs.invalidate_profile_cache(post.user_id)

            await _fan_out_post(post_id, post.user_id, post.created_at.timestamp())
            return True

        except Exception as exc:
            logger.error("photo_processing_failed", post_id=post_id, error=str(exc))
            try:
                await db.rollback()
                post_res = await db.execute(select(Post).where(Post.id == post_id))
                p = post_res.scalar_one_or_none()
                if p:
                    p.status = PostStatus.failed
                    await db.commit()
            except Exception:
                pass
            return False


def _strip_exif(img: Image.Image) -> Image.Image:
    """Return a clean copy of the image without EXIF metadata, respecting EXIF orientation."""
    from PIL import ImageOps
    try:
        # Correct rotation based on EXIF orientation tag (e.g. smartphone camera orientation)
        img = ImageOps.exif_transpose(img)
    except Exception:
        pass

    clean = Image.new(img.mode, img.size)
    clean.paste(img)
    return clean


def _save_webp(img: Image.Image, path: str) -> None:
    img.save(path, format="WEBP", quality=85, method=6)


# ─────────────────────────── Fan-out ────────────────────────────────────

async def _fan_out_post(post_id: int, user_id: int, timestamp: float) -> None:
    """Add post to all followers' Redis feeds and to the author's own feed."""
    from app.db.redis_client import get_redis
    from app.services.redis_service import add_to_feeds, add_post_to_own_feed
    from app.models.models import Follow

    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(Follow.follower_id).where(Follow.following_id == user_id)
        )
        follower_ids = [row[0] for row in result.all()]

    if follower_ids:
        await add_to_feeds(follower_ids, post_id, timestamp)

    await add_post_to_own_feed(user_id, post_id, timestamp)


# ─────────────────────────── ARQ Task Wrapper ────────────────────────────

async def task_process_media(ctx, post_id: int, upload_path: str, is_video: bool):
    logger.info("task_started", post_id=post_id, is_video=is_video)
    if is_video:
        success = await process_video(post_id, upload_path)
    else:
        success = await process_photo(post_id, upload_path)
    logger.info("task_done", post_id=post_id, success=success)
    return success


async def task_cleanup_expired_stories(ctx):
    """Clean up stories that have expired (>24 hours). Deletes DB records and physical media files."""
    from datetime import datetime, timezone
    from app.models.models import Story
    now = datetime.now(timezone.utc)
    deleted_count = 0
    try:
        async with AsyncSessionLocal() as db:
            res = await db.execute(select(Story).where(Story.expires_at < now))
            expired = res.scalars().all()
            for s in expired:
                try:
                    p = Path(settings.MEDIA_ROOT) / s.media_path
                    if p.exists():
                        p.unlink(missing_ok=True)
                except Exception:
                    pass
                await db.delete(s)
                deleted_count += 1
            if deleted_count > 0:
                await db.commit()
        logger.info("expired_stories_cleaned", count=deleted_count)
    except Exception as exc:
        logger.warning("story_cleanup_error", error=str(exc))
    return deleted_count


from arq import cron
from arq.connections import RedisSettings

# ─────────────────────────── Worker Startup (Resume Unfinished) ──────────

async def worker_startup(ctx):
    """Resume any unfinished posts and clean up any expired stories on startup."""
    logger.info("worker_startup_resume_check")
    try:
        await task_cleanup_expired_stories(ctx)
    except Exception:
        pass

    try:
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(Post)
                .options(selectinload(Post.media))
                .where(Post.status == PostStatus.processing)
            )
            unfinished = result.scalars().all()
            for p in unfinished:
                if p.media:
                    m = p.media[0]
                    orig = Path(settings.MEDIA_ROOT) / m.original_path
                    if orig.exists():
                        is_vid = (p.post_type == PostType.video)
                        logger.info("resuming_interrupted_media_task", post_id=p.id, is_video=is_vid)
                        asyncio.create_task(task_process_media(ctx, p.id, str(orig), is_vid))
    except Exception as exc:
        logger.warning("worker_resume_scan_error", error=str(exc))


# ─────────────────────────── Worker Settings ─────────────────────────────

class WorkerSettings:
    functions      = [task_process_media, task_cleanup_expired_stories]
    cron_jobs      = [cron(task_cleanup_expired_stories, minute=0)]
    redis_settings = RedisSettings.from_dsn(settings.ARQ_REDIS_URL)
    max_jobs       = settings.WORKER_CONCURRENCY
    job_timeout    = 3600       # 1 hour max per job
    queue_name     = "arq:queue"
    on_startup     = worker_startup
    on_shutdown    = None


# ─────────────────────────── Enqueue Helper ──────────────────────────────

_arq_pool = None


async def enqueue_process_media(post_id: int, upload_path: str, is_video: bool) -> None:
    """Enqueue a media job, reusing one ARQ Redis pool instead of opening one per upload."""
    global _arq_pool
    import arq
    if _arq_pool is None:
        _arq_pool = await arq.create_pool(
            arq.connections.RedisSettings.from_dsn(settings.ARQ_REDIS_URL)
        )
    await _arq_pool.enqueue_job("task_process_media", post_id, upload_path, is_video)
