"""
WebSocket ConnectionManager unit tests.
"""
import asyncio
import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.ws_manager import ConnectionManager


@pytest.mark.asyncio
async def test_ws_manager_connect_deliver_disconnect():
    fake_redis = AsyncMock()
    fake_redis.sadd = AsyncMock(return_value=1)
    fake_redis.srem = AsyncMock(return_value=1)
    fake_redis.smismember = AsyncMock(return_value=[])
    fake_redis.publish = AsyncMock(return_value=1)

    with patch("app.services.ws_manager.get_redis", AsyncMock(return_value=fake_redis)):
        mgr = ConnectionManager()
        ws1 = AsyncMock()
        ws2 = AsyncMock()
        dead_ws = AsyncMock()
        dead_ws.send_json.side_effect = RuntimeError("closed")

        assert await mgr.connect(101, ws1) is True
        assert await mgr.connect(101, ws2) is False
        assert await mgr.connect(202, dead_ws) is True

        ws1.accept.assert_awaited_once()
        ws2.accept.assert_awaited_once()
        assert mgr.is_online_local(101) is True
        assert await mgr.get_online_users([101, 202, 303]) == [101, 202]

        await mgr.send_to_user(101, {"type": "message:new", "content": "merhaba"})
        ws1.send_json.assert_awaited_once_with({"type": "message:new", "content": "merhaba"})
        ws2.send_json.assert_awaited_once_with({"type": "message:new", "content": "merhaba"})
        fake_redis.publish.assert_awaited_once()

        # Dead socket is pruned cleanly on delivery failure
        await mgr._deliver_local(202, {"type": "ping"})
        assert mgr.is_online_local(202) is False

        assert await mgr.disconnect(101, ws1) is False
        assert mgr.is_online_local(101) is True
        assert await mgr.disconnect(101, ws2) is True
        assert mgr.is_online_local(101) is False


@pytest.mark.asyncio
async def test_ws_manager_start_stop_cancels_cleanly():
    with patch("app.services.ws_manager.get_redis", AsyncMock(side_effect=RuntimeError("no redis"))):
        mgr = ConnectionManager()
        await mgr.start()
        assert mgr._pubsub_task is not None
        await asyncio.sleep(0.05)
        await mgr.stop()
        assert mgr._pubsub_task is None
