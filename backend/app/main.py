"""
FastAPI Application Entry Point
"""
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import ORJSONResponse
from fastapi.staticfiles import StaticFiles

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.logging import setup_logging, logger
from app.db.database import engine
from app.db.redis_client import get_redis, close_redis
from app.services.ws_manager import ws_manager

# Windows: use asyncio event loop policy (uvloop not available)
if sys.platform == "win32":
    import asyncio
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging()
    logger.info("Starting Instagram Clone API", env=settings.APP_ENV)

    # Ensure media dirs exist
    for sub in ["uploads", "hls", "photos", "photos/avatars"]:
        Path(settings.MEDIA_ROOT, sub).mkdir(parents=True, exist_ok=True)

    # Warm Redis connection
    r = await get_redis()
    await r.ping()
    logger.info("Redis connected")

    await ws_manager.start()

    # Auto-create missing database tables (conversations, messages, etc.)
    try:
        from app.models.models import Base
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        logger.info("Database schema verified")
    except Exception as e:
        logger.warning(f"Database schema auto-create skipped: {e}")

    yield

    await ws_manager.stop()
    await close_redis()
    await engine.dispose()
    logger.info("Shutdown complete")


app = FastAPI(
    title="Instagram Clone API",
    version="1.0.0",
    default_response_class=ORJSONResponse,
    lifespan=lifespan,
    docs_url="/docs" if settings.DEBUG else None,
    redoc_url="/redoc" if settings.DEBUG else None,
)

# ─────────────────────────── Middleware ─────────────────────────────────

app.add_middleware(GZipMiddleware, minimum_size=1000)

cors_kwargs = {
    "allow_credentials": True,
    "allow_methods": ["*"],
    "allow_headers": ["*"],
}

if settings.CORS_ALLOW_ALL and settings.CORS_ORIGIN_REGEX:
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=settings.CORS_ORIGIN_REGEX,
        **cors_kwargs,
    )
else:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        **cors_kwargs,
    )


# Media files with Range support and cache headers
media_root = Path(settings.MEDIA_ROOT)
media_root.mkdir(parents=True, exist_ok=True)

app.mount(
    "/media",
    StaticFiles(directory=str(media_root)),
    name="media",
)

# ─────────────────────────── Routes ─────────────────────────────────────

app.include_router(api_router)


@app.get("/health")
async def health():
    return {"status": "ok"}


# ─────────────────────────── Custom cache headers for media ─────────────

@app.middleware("http")
async def add_cache_headers(request: Request, call_next):
    response: Response = await call_next(request)
    if request.url.path.startswith("/media/"):
        # HLS fMP4 segments (.m4s, init.mp4, .ts) and playlists (.m3u8)
        if (
            request.url.path.endswith(".ts")
            or request.url.path.endswith(".m4s")
            or request.url.path.endswith(".mp4")
            or request.url.path.endswith(".webp")
        ):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif request.url.path.endswith(".m3u8"):
            response.headers["Cache-Control"] = "public, max-age=5, must-revalidate"
        else:
            response.headers["Cache-Control"] = "public, max-age=86400, immutable"
    return response

