"""
Real-time WebSocket Connection Manager with Redis Pub/Sub fan-out.
Delivers events immediately to local sockets and broadcasts across workers via Redis.
"""
import asyncio
import json
import secrets
from typing import Any, Optional

from fastapi import WebSocket

from app.core.logging import logger
from app.db.redis_client import get_redis


class ConnectionManager:
    """Tracks local WebSocket connections per user and fans out events via Redis Pub/Sub."""

    def __init__(self) -> None:
        self._connections: dict[int, set[WebSocket]] = {}
        self._worker_id: str = secrets.token_hex(8)
        self._pubsub_task: Optional[asyncio.Task] = None
        self._redis_channel: str = "ws:events"
        self._online_key: str = "ws:online_users"

    async def start(self) -> None:
        """Start the background Redis Pub/Sub listener task."""
        if self._pubsub_task and not self._pubsub_task.done():
            return
        self._pubsub_task = asyncio.create_task(self._pubsub_loop(), name="ws-pubsub-loop")

    async def stop(self) -> None:
        """Cancel and await the Redis Pub/Sub listener task."""
        if self._pubsub_task and not self._pubsub_task.done():
            self._pubsub_task.cancel()
            try:
                await self._pubsub_task
            except asyncio.CancelledError:
                pass
        self._pubsub_task = None

    async def _pubsub_loop(self) -> None:
        """Subscribe to Redis channel and deliver remote-origin events to local sockets."""
        while True:
            pubsub = None
            try:
                redis = await get_redis()
                pubsub = redis.pubsub()
                await pubsub.subscribe(self._redis_channel)
                async for msg in pubsub.listen():
                    if msg.get("type") != "message":
                        continue
                    raw = msg.get("data")
                    if not raw:
                        continue
                    try:
                        envelope = json.loads(raw)
                    except Exception:
                        continue
                    if envelope.get("origin") == self._worker_id:
                        continue
                    payload = envelope.get("payload")
                    target_ids = envelope.get("target_user_ids") or []
                    if not isinstance(payload, dict) or not target_ids:
                        continue
                    for uid in target_ids:
                        try:
                            await self._deliver_local(int(uid), payload)
                        except Exception:
                            pass
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning(f"WS Redis pubsub reconnecting after error: {exc}")
                await asyncio.sleep(2.0)
            finally:
                if pubsub is not None:
                    try:
                        await pubsub.unsubscribe(self._redis_channel)
                        await pubsub.aclose()
                    except Exception:
                        pass

    async def connect(self, user_id: int, ws: WebSocket) -> bool:
        """Accept a WebSocket and register it for user_id. Returns True if user just came online."""
        await ws.accept()
        conns = self._connections.setdefault(user_id, set())
        was_empty = len(conns) == 0
        conns.add(ws)
        if was_empty:
            try:
                redis = await get_redis()
                await asyncio.wait_for(redis.sadd(self._online_key, str(user_id)), timeout=0.5)
            except Exception:
                pass
        return was_empty

    async def disconnect(self, user_id: int, ws: WebSocket) -> bool:
        """Unregister a WebSocket. Returns True if user has no remaining local connections."""
        conns = self._connections.get(user_id)
        if not conns:
            return False
        conns.discard(ws)
        if len(conns) == 0:
            self._connections.pop(user_id, None)
            try:
                redis = await get_redis()
                await asyncio.wait_for(redis.srem(self._online_key, str(user_id)), timeout=0.5)
            except Exception:
                pass
            return True
        return False

    def is_online_local(self, user_id: int) -> bool:
        return bool(self._connections.get(user_id))

    async def get_online_users(self, user_ids: list[int]) -> list[int]:
        """Return subset of user_ids currently connected locally or in Redis."""
        if not user_ids:
            return []
        unique_ids = list({int(uid) for uid in user_ids})
        online: set[int] = {uid for uid in unique_ids if self.is_online_local(uid)}
        missing = [uid for uid in unique_ids if uid not in online]
        if missing:
            try:
                redis = await get_redis()
                flags = await asyncio.wait_for(
                    redis.smismember(self._online_key, [str(uid) for uid in missing]),
                    timeout=0.5,
                )
                for uid, present in zip(missing, flags):
                    if present:
                        online.add(uid)
            except Exception:
                pass
        return sorted(online)

    async def _deliver_local(self, user_id: int, payload: dict[str, Any]) -> None:
        conns = self._connections.get(user_id)
        if not conns:
            return
        dead: list[WebSocket] = []
        for ws in list(conns):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            conns.discard(ws)
        if not conns:
            self._connections.pop(user_id, None)

    async def send_to_user(self, user_id: int, payload: dict[str, Any]) -> None:
        await self.send_to_users([user_id], payload)

    async def send_to_users(self, user_ids: list[int], payload: dict[str, Any]) -> None:
        unique_ids = list({int(uid) for uid in user_ids if uid is not None})
        if not unique_ids:
            return
        for uid in unique_ids:
            await self._deliver_local(uid, payload)
        try:
            redis = await get_redis()
            envelope = json.dumps(
                {
                    "origin": self._worker_id,
                    "target_user_ids": unique_ids,
                    "payload": payload,
                },
                default=str,
            )
            await asyncio.wait_for(redis.publish(self._redis_channel, envelope), timeout=0.5)
        except Exception:
            pass


ws_manager = ConnectionManager()
