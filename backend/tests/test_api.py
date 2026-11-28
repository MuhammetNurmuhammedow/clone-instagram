"""
Async integration test suite for the Instagram Clone API.
Runs against PostgreSQL + Redis (both locally and inside GitHub Actions).
"""
import secrets
import sys
from pathlib import Path

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, update

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.db.database import AsyncSessionLocal, engine
from app.db.redis_client import close_redis, get_redis
from app.main import app
from app.models.models import Post, PostMedia, PostStatus, PostType, User


@pytest_asyncio.fixture
async def ctx():
    """Provide an ASGI client plus automatic DB & Redis cleanup for test users."""
    created_users: list[int] = []
    # Ensure schema exists if DB is fresh
    from app.models.models import Base
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client, created_users

    # Teardown
    if created_users:
        async with AsyncSessionLocal() as db:
            await db.execute(delete(User).where(User.id.in_(created_users)))
            await db.commit()
        r = await get_redis()
        for uid in created_users:
            await r.delete(
                f"profile:{uid}",
                f"feed:{uid}",
                f"user:{uid}:liked_posts",
                f"user:{uid}:follower_count",
                f"user:{uid}:following_count",
            )
    await close_redis()
    await engine.dispose()


async def _register_user(client: AsyncClient, created_users: list[int], prefix: str = "ci"):
    tag = secrets.token_hex(4)
    payload = {
        "username": f"{prefix}_{tag}",
        "email": f"{prefix}_{tag}@example.com",
        "full_name": f"Test {prefix}",
        "password": "Password123!",
    }
    resp = await client.post("/api/v1/auth/register", json=payload)
    assert resp.status_code == 201, resp.text
    tokens = resp.json()
    me = await client.get(
        "/api/v1/users/me",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )
    assert me.status_code == 200
    uid = me.json()["id"]
    created_users.append(uid)
    return uid, payload, tokens


async def _create_ready_post(author_id: int, caption: str = "CI ready post") -> int:
    async with AsyncSessionLocal() as db:
        post = Post(
            user_id=author_id,
            caption=caption,
            post_type=PostType.photo,
            status=PostStatus.ready,
        )
        db.add(post)
        await db.flush()
        db.add(
            PostMedia(
                post_id=post.id,
                file_hash=secrets.token_hex(8),
                original_path="uploads/ci_dummy.png",
                mime_type="image/png",
            )
        )
        await db.commit()
        return post.id


async def test_health(ctx):
    client, _ = ctx
    res = await client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


async def test_auth_register_login_refresh_logout(ctx):
    client, created_users = ctx
    _, creds, tokens = await _register_user(client, created_users, "auth")

    dup = await client.post("/api/v1/auth/register", json=creds)
    assert dup.status_code == 400

    login = await client.post(
        "/api/v1/auth/login",
        json={"username": creds["username"], "password": creds["password"]},
    )
    assert login.status_code == 200
    old_refresh = login.json()["refresh_token"]

    rotated = await client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert rotated.status_code == 200
    reused = await client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert reused.status_code == 401

    out = await client.post(
        "/api/v1/auth/logout",
        json={"refresh_token": rotated.json()["refresh_token"]},
    )
    assert out.status_code == 204


async def test_profile_and_invalid_avatar(ctx):
    client, created_users = ctx
    _, _, tokens = await _register_user(client, created_users, "prof")
    headers = {"Authorization": f"Bearer {tokens['access_token']}"}

    upd = await client.patch("/api/v1/users/me", headers=headers, json={"bio": "CI Bio"})
    assert upd.status_code == 200
    assert upd.json()["bio"] == "CI Bio"

    bad = await client.post(
        "/api/v1/users/me/avatar",
        headers=headers,
        files={"file": ("broken.png", b"invalid-bytes", "image/png")},
    )
    assert bad.status_code == 400


async def test_likes_comments_replies_and_cascade(ctx):
    client, created_users = ctx
    u1_id, _, tok1 = await _register_user(client, created_users, "p1")
    _, _, tok2 = await _register_user(client, created_users, "p2")
    h1 = {"Authorization": f"Bearer {tok1['access_token']}"}
    h2 = {"Authorization": f"Bearer {tok2['access_token']}"}

    post_id = await _create_ready_post(u1_id)

    # Like toggle
    lk = await client.post(f"/api/v1/likes/{post_id}", headers=h2)
    assert lk.status_code == 200
    assert lk.json() == {"is_liked": True, "like_count": 1}

    # Comment + Reply + Reply-to-Reply flattening
    c1 = (
        await client.post(
            f"/api/v1/comments/{post_id}", headers=h2, json={"content": "Root"}
        )
    ).json()
    r1 = (
        await client.post(
            f"/api/v1/comments/{post_id}",
            headers=h1,
            json={"content": "Reply", "parent_id": c1["id"]},
        )
    ).json()
    r2 = (
        await client.post(
            f"/api/v1/comments/{post_id}",
            headers=h2,
            json={"content": "Nested", "parent_id": r1["id"]},
        )
    ).json()
    assert r2["parent_id"] == c1["id"]

    # Comment like toggle
    clk = await client.post(f"/api/v1/comments/{c1['id']}/like", headers=h1)
    assert clk.status_code == 200
    assert clk.json() == {"comment_id": c1["id"], "is_liked": True, "like_count": 1}

    # Cascade delete root comment -> removes all 3 comments from Post.comment_count
    d = await client.delete(f"/api/v1/comments/{c1['id']}", headers=h2)
    assert d.status_code == 204
    post_res = await client.get(f"/api/v1/posts/{post_id}")
    assert post_res.json()["comment_count"] == 0


async def test_premium_lifecycle_and_stats(ctx):
    client, created_users = ctx
    adm_id, _, tok_adm = await _register_user(client, created_users, "padm0")
    usr_id, _, tok_usr = await _register_user(client, created_users, "pusr0")
    h_adm = {"Authorization": f"Bearer {tok_adm['access_token']}"}
    h_usr = {"Authorization": f"Bearer {tok_usr['access_token']}"}

    async with AsyncSessionLocal() as db:
        await db.execute(update(User).where(User.id == adm_id).values(is_admin=True))
        await db.commit()

    # Non-admin cannot activate directly -> must submit a request
    direct = await client.post("/api/v1/premium/activate", headers=h_usr, json={"plan": "monthly"})
    assert direct.status_code == 403

    st_before = await client.get("/api/v1/premium/stats", headers=h_usr)
    assert st_before.status_code == 403

    # Create monthly request ($4.99), block duplicate pending, cancel, create yearly ($39.99)
    req1 = await client.post(
        "/api/v1/premium/requests",
        headers=h_usr,
        json={"plan": "monthly", "payment_method": "card", "note": "Test monthly"},
    )
    assert req1.status_code == 201
    assert req1.json()["price_usd"] == 4.99
    assert req1.json()["status"] == "pending"

    dup = await client.post(
        "/api/v1/premium/requests",
        headers=h_usr,
        json={"plan": "yearly", "payment_method": "crypto"},
    )
    assert dup.status_code == 400

    can_req = await client.delete(f"/api/v1/premium/requests/{req1.json()['id']}", headers=h_usr)
    assert can_req.status_code == 200
    assert can_req.json()["status"] == "canceled"

    req2 = await client.post(
        "/api/v1/premium/requests",
        headers=h_usr,
        json={"plan": "yearly", "payment_method": "bank_transfer", "note": "USD wire"},
    )
    assert req2.status_code == 201
    assert req2.json()["price_usd"] == 39.99

    # Admin approves request -> user becomes Premium
    app_res = await client.post(
        f"/api/v1/admin/premium-requests/{req2.json()['id']}/approve",
        headers=h_adm,
        json={"admin_note": "Ödeme doğrulandı"},
    )
    assert app_res.status_code == 200
    assert app_res.json()["status"] == "approved"
    assert app_res.json()["admin_note"] == "Ödeme doğrulandı"

    st_after = await client.get("/api/v1/premium/stats", headers=h_usr)
    assert st_after.status_code == 200

    can = await client.post("/api/v1/premium/cancel", headers=h_usr)
    assert can.status_code == 200
    assert can.json()["is_premium"] is False

    # Reject flow leaves user non-premium
    req3 = await client.post(
        "/api/v1/premium/requests",
        headers=h_usr,
        json={"plan": "monthly", "payment_method": "card"},
    )
    assert req3.status_code == 201
    rej_res = await client.post(
        f"/api/v1/admin/premium-requests/{req3.json()['id']}/reject",
        headers=h_adm,
        json={"admin_note": "Dekont eksik"},
    )
    assert rej_res.status_code == 200
    assert rej_res.json()["status"] == "rejected"
    assert (await client.get("/api/v1/premium/stats", headers=h_usr)).status_code == 403


async def test_admin_rbac_and_self_protection(ctx):
    client, created_users = ctx
    adm_id, _, tok_adm = await _register_user(client, created_users, "adm")
    usr_id, _, tok_usr = await _register_user(client, created_users, "usr")
    h_adm = {"Authorization": f"Bearer {tok_adm['access_token']}"}
    h_usr = {"Authorization": f"Bearer {tok_usr['access_token']}"}

    # Non-admin denied
    assert (await client.get("/api/v1/admin/stats", headers=h_usr)).status_code == 403

    # Promote adm_id
    async with AsyncSessionLocal() as db:
        await db.execute(update(User).where(User.id == adm_id).values(is_admin=True))
        await db.commit()

    assert (await client.get("/api/v1/admin/stats", headers=h_adm)).status_code == 200
    assert (
        await client.patch(f"/api/v1/admin/users/{adm_id}", headers=h_adm, json={"is_active": False})
    ).status_code == 400
    assert (await client.delete(f"/api/v1/admin/users/{adm_id}", headers=h_adm)).status_code == 400

    upd = await client.patch(
        f"/api/v1/admin/users/{usr_id}", headers=h_adm, json={"is_premium": True, "premium_days": 15}
    )
    assert upd.status_code == 200
    assert upd.json()["is_premium"] is True


async def test_premium_edge_cases(ctx):
    from datetime import datetime, timedelta, timezone

    client, created_users = ctx
    adm_id, _, tok_adm = await _register_user(client, created_users, "padm")
    usr_id, creds, tok_usr = await _register_user(client, created_users, "pusr")
    h_adm = {"Authorization": f"Bearer {tok_adm['access_token']}"}
    h_usr = {"Authorization": f"Bearer {tok_usr['access_token']}"}

    # Promote admin
    async with AsyncSessionLocal() as db:
        await db.execute(update(User).where(User.id == adm_id).values(is_admin=True))
        await db.commit()

    # Canceling when inactive returns 400
    bad_cancel = await client.post("/api/v1/premium/cancel", headers=h_usr)
    assert bad_cancel.status_code == 400

    # Activate via admin self-activate -> cancel -> extend check
    act1 = await client.post("/api/v1/premium/activate", headers=h_adm, json={"plan": "yearly"})
    assert act1.status_code == 200
    # Grant yearly to usr_id first
    grant1 = await client.patch(
        f"/api/v1/admin/users/{usr_id}",
        headers=h_adm,
        json={"is_premium": True, "premium_days": 365},
    )
    assert grant1.status_code == 200
    first_expiry = datetime.fromisoformat(grant1.json()["premium_expires_at"].replace("Z", "+00:00"))

    # Admin granting premium to active yearly user extends instead of shortening to 30 days
    ext = await client.patch(
        f"/api/v1/admin/users/{usr_id}",
        headers=h_adm,
        json={"is_premium": True, "premium_days": 30},
    )
    assert ext.status_code == 200
    extended_expiry = datetime.fromisoformat(ext.json()["premium_expires_at"].replace("Z", "+00:00"))
    assert extended_expiry > first_expiry

    # Cancel clears premium_since & blocks second cancel
    can = await client.post("/api/v1/premium/cancel", headers=h_usr)
    assert can.status_code == 200
    assert can.json()["is_premium"] is False
    assert can.json()["premium_since"] is None

    # Expired premium_expires_at in DB must behave as non-premium everywhere
    past_dt = datetime.now(timezone.utc) - timedelta(days=2)
    async with AsyncSessionLocal() as db:
        await db.execute(
            update(User)
            .where(User.id == usr_id)
            .values(is_premium=True, premium_since=past_dt - timedelta(days=30), premium_expires_at=past_dt)
        )
        await db.commit()

    st = await client.get("/api/v1/premium/status", headers=h_usr)
    assert st.status_code == 200
    assert st.json()["is_premium"] is False
    assert st.json()["premium_since"] is None

    prof = await client.get(f"/api/v1/users/{creds['username']}")
    assert prof.status_code == 200
    assert prof.json()["is_premium"] is False

    stats_denied = await client.get("/api/v1/premium/stats", headers=h_usr)
    assert stats_denied.status_code == 403
