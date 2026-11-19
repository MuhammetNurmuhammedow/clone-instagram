"""
Auth endpoints: register, login, refresh, logout
"""
from datetime import timedelta, timezone, datetime
from fastapi import APIRouter, HTTPException, status, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.core.security import (
    get_password_hash, verify_password,
    create_access_token, create_refresh_token, decode_token,
)
from app.core.config import settings
from app.db.database import get_db
from app.models.models import User
from app.schemas.schemas import RegisterRequest, LoginRequest, TokenResponse, RefreshRequest
from app.services.redis_service import store_refresh_token, validate_refresh_token, revoke_refresh_token

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest, db: AsyncSession = Depends(get_db)):
    # Check uniqueness
    clean_username = payload.username.strip()
    clean_email = payload.email.strip().lower()

    existing = await db.execute(
        select(User).where(
            (User.username == clean_username) | (User.email == clean_email)
        )
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Username or email already taken")

    user = User(
        username=clean_username,
        email=clean_email,
        full_name=payload.full_name.strip(),
        hashed_password=get_password_hash(payload.password),
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    access_token = create_access_token(user.id, user.username)
    refresh_token = create_refresh_token(user.id)
    rf_payload = decode_token(refresh_token)
    jti = rf_payload["jti"]
    ttl = int(timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS).total_seconds())
    await store_refresh_token(user.id, jti, ttl)

    return TokenResponse(access_token=access_token, refresh_token=refresh_token)


@router.post("/login", response_model=TokenResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)):
    clean_identifier = payload.username.strip()
    result = await db.execute(
        select(User).where(
            (User.username == clean_identifier) | (User.email == clean_identifier.lower()),
            User.is_active == True,
        )
    )
    user = result.scalar_one_or_none()

    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Invalid credentials")

    access_token = create_access_token(user.id, user.username)
    refresh_token = create_refresh_token(user.id)
    rf_payload = decode_token(refresh_token)
    jti = rf_payload["jti"]
    ttl = int(timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS).total_seconds())
    await store_refresh_token(user.id, jti, ttl)

    return TokenResponse(access_token=access_token, refresh_token=refresh_token)


@router.post("/refresh", response_model=TokenResponse)
async def refresh(payload: RefreshRequest, db: AsyncSession = Depends(get_db)):
    rf_payload = decode_token(payload.refresh_token)
    if not rf_payload or rf_payload.get("type") != "refresh":
        raise HTTPException(status_code=401, detail="Invalid refresh token")

    user_id = int(rf_payload["sub"])
    jti = rf_payload["jti"]

    is_valid = await validate_refresh_token(user_id, jti)
    if not is_valid:
        raise HTTPException(status_code=401, detail="Refresh token revoked or expired")

    result = await db.execute(select(User).where(User.id == user_id, User.is_active == True))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")

    # Rotate tokens
    await revoke_refresh_token(user_id, jti)
    new_access = create_access_token(user.id, user.username)
    new_refresh = create_refresh_token(user.id)
    new_rf_payload = decode_token(new_refresh)
    new_jti = new_rf_payload["jti"]
    ttl = int(timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS).total_seconds())
    await store_refresh_token(user.id, new_jti, ttl)

    return TokenResponse(access_token=new_access, refresh_token=new_refresh)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(payload: RefreshRequest):
    rf_payload = decode_token(payload.refresh_token)
    if rf_payload and rf_payload.get("type") == "refresh":
        user_id = int(rf_payload["sub"])
        jti = rf_payload["jti"]
        await revoke_refresh_token(user_id, jti)

