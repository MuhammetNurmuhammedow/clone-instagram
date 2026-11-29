"""
API v1 Router
"""
from fastapi import APIRouter
from app.api.v1.endpoints import (
    auth,
    posts,
    likes,
    comments,
    follows,
    users,
    search,
    notifications,
    stories,
    messages,
    premium,
    admin,
    ws,
)

api_router = APIRouter(prefix="/api/v1")

api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(posts.router)
api_router.include_router(likes.router)
api_router.include_router(comments.router)
api_router.include_router(follows.router)
api_router.include_router(search.router)
api_router.include_router(notifications.router)
api_router.include_router(stories.router)
api_router.include_router(messages.router)
api_router.include_router(premium.router)
api_router.include_router(admin.router)
api_router.include_router(ws.router)
