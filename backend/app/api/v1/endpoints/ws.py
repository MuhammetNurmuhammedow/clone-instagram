"""
Real-time WebSocket endpoint for Direct Messaging, typing indicators, presence, and read receipts.
"""
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.core.security import decode_token
from app.db.database import AsyncSessionLocal
from app.models.models import User
from app.services.message_service import (
    get_conversation_partner_ids,
    is_blocked,
    mark_conversation_read,
    send_direct_message,
)
from app.services.ws_manager import ws_manager

router = APIRouter(tags=["ws"])


@router.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    token = ws.query_params.get("token")
    payload = decode_token(token) if token else None
    if not payload or payload.get("type") != "access":
        await ws.close(code=4001, reason="Unauthorized")
        return

    try:
        user_id = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        await ws.close(code=4001, reason="Unauthorized")
        return

    async with AsyncSessionLocal() as db:
        user_res = await db.execute(
            select(User).where(User.id == user_id, User.is_active == True)
        )
        user = user_res.scalar_one_or_none()
        if not user:
            await ws.close(code=4001, reason="Unauthorized")
            return
        partner_ids = await get_conversation_partner_ids(user_id, db)

    went_online = await ws_manager.connect(user_id, ws)
    try:
        online_partners = await ws_manager.get_online_users(partner_ids)
        await ws.send_json(
            {
                "type": "connected",
                "user_id": user_id,
                "online_user_ids": online_partners,
            }
        )

        if went_online and partner_ids:
            await ws_manager.send_to_users(
                partner_ids,
                {"type": "presence", "user_id": user_id, "is_online": True},
            )

        while True:
            data = await ws.receive_json()
            if not isinstance(data, dict):
                continue
            event_type = data.get("type")

            if event_type == "ping":
                await ws.send_json({"type": "pong"})

            elif event_type == "message:send":
                target_raw = data.get("target_user_id")
                content = data.get("content", "")
                reply_raw = data.get("reply_to_id")
                client_temp_id = data.get("client_temp_id")

                try:
                    target_user_id = int(target_raw)
                except (TypeError, ValueError):
                    await ws.send_json(
                        {
                            "type": "message:error",
                            "client_temp_id": client_temp_id,
                            "detail": "Geçersiz alıcı",
                            "status_code": 400,
                        }
                    )
                    continue

                reply_to_id = None
                if reply_raw is not None:
                    try:
                        reply_to_id = int(reply_raw)
                    except (TypeError, ValueError):
                        reply_to_id = None

                try:
                    async with AsyncSessionLocal() as db:
                        u_res = await db.execute(
                            select(User).where(User.id == user_id, User.is_active == True)
                        )
                        fresh_user = u_res.scalar_one_or_none()
                        if not fresh_user:
                            await ws.close(code=4001, reason="Unauthorized")
                            return
                        await send_direct_message(
                            db=db,
                            current_user=fresh_user,
                            target_user_id=target_user_id,
                            content=str(content),
                            reply_to_id=reply_to_id,
                            client_temp_id=str(client_temp_id) if client_temp_id else None,
                        )
                except HTTPException as exc:
                    await ws.send_json(
                        {
                            "type": "message:error",
                            "client_temp_id": client_temp_id,
                            "detail": exc.detail,
                            "status_code": exc.status_code,
                        }
                    )
                except Exception:
                    await ws.send_json(
                        {
                            "type": "message:error",
                            "client_temp_id": client_temp_id,
                            "detail": "Mesaj gönderilemedi. Lütfen tekrar deneyin.",
                            "status_code": 500,
                        }
                    )

            elif event_type == "message:read":
                try:
                    conversation_id = int(data.get("conversation_id"))
                except (TypeError, ValueError):
                    continue
                async with AsyncSessionLocal() as db:
                    await mark_conversation_read(db, user_id, conversation_id)

            elif event_type in ("typing:start", "typing:stop"):
                try:
                    target_user_id = int(data.get("target_user_id"))
                except (TypeError, ValueError):
                    continue
                if target_user_id == user_id:
                    continue
                async with AsyncSessionLocal() as db:
                    if await is_blocked(user_id, target_user_id, db) or await is_blocked(
                        target_user_id, user_id, db
                    ):
                        continue
                await ws_manager.send_to_user(
                    target_user_id,
                    {"type": event_type, "user_id": user_id},
                )

            elif event_type == "presence:query":
                raw_ids = data.get("user_ids") or []
                if isinstance(raw_ids, list):
                    valid_ids: list[int] = []
                    for item in raw_ids[:100]:
                        try:
                            valid_ids.append(int(item))
                        except (TypeError, ValueError):
                            pass
                    online_ids = await ws_manager.get_online_users(valid_ids)
                    await ws.send_json(
                        {"type": "presence:state", "online_user_ids": online_ids}
                    )

    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        went_offline = await ws_manager.disconnect(user_id, ws)
        if went_offline:
            try:
                async with AsyncSessionLocal() as db:
                    current_partners = await get_conversation_partner_ids(user_id, db)
                if current_partners:
                    await ws_manager.send_to_users(
                        current_partners,
                        {"type": "presence", "user_id": user_id, "is_online": False},
                    )
            except Exception:
                pass
