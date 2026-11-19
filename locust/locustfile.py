"""
Locust load tests for Instagram Clone API
Usage:
  locust -f locustfile.py --host=http://localhost:8000 --users 50 --spawn-rate 5
  or open http://localhost:8089 for web UI
"""
import random
import string
from locust import HttpUser, task, between, events

# ─── Shared state ────────────────────────────────────────────────────────────
_tokens: list[str] = []
_post_ids: list[int] = []


def _rand_str(n=8) -> str:
    return "".join(random.choices(string.ascii_lowercase, k=n))


# ─── Setup: create test users & posts ───────────────────────────────────────

@events.test_start.add_listener
def on_test_start(environment, **kwargs):
    """Seed 5 test users and their tokens before tests run."""
    base = environment.host
    import requests

    for i in range(5):
        uname = f"loadtest_{_rand_str()}"
        r = requests.post(f"{base}/api/v1/auth/register", json={
            "username": uname,
            "email": f"{uname}@test.com",
            "full_name": f"Load User {i}",
            "password": "testpass123",
        })
        if r.status_code == 201:
            token = r.json()["access_token"]
            _tokens.append(token)
            # Create a test post
            with open(__file__, "rb") as f:
                dummy = f.read(1024)
            # Minimal JPEG bytes for test
            jpeg_magic = bytes([0xFF, 0xD8, 0xFF, 0xE0] + [0x00] * 1020)
            pr = requests.post(
                f"{base}/api/v1/posts/",
                headers={"Authorization": f"Bearer {token}"},
                files={"file": ("test.jpg", jpeg_magic, "image/jpeg")},
                data={"caption": "load test post #loadtest"},
            )
            if pr.status_code == 201:
                _post_ids.append(pr.json()["id"])

    print(f"[Locust] Seeded {len(_tokens)} users, {len(_post_ids)} posts")


# ─── User Scenarios ───────────────────────────────────────────────────────────

class FeedUser(HttpUser):
    """Simulates a typical feed-browsing user."""
    wait_time = between(1, 3)

    def on_start(self):
        if _tokens:
            self.token = random.choice(_tokens)
        else:
            self.token = None

    def _headers(self):
        return {"Authorization": f"Bearer {self.token}"} if self.token else {}

    @task(5)
    def view_feed(self):
        self.client.get("/api/v1/posts/feed?limit=10", headers=self._headers(), name="/feed")

    @task(2)
    def view_feed_paginated(self):
        # Second page
        self.client.get("/api/v1/posts/feed?limit=10&cursor=1700000000.0", headers=self._headers(), name="/feed?cursor")

    @task(3)
    def like_post(self):
        if not _post_ids:
            return
        pid = random.choice(_post_ids)
        self.client.post(f"/api/v1/likes/{pid}", headers=self._headers(), name="/likes/{id}")

    @task(2)
    def view_post(self):
        if not _post_ids:
            return
        pid = random.choice(_post_ids)
        self.client.get(f"/api/v1/posts/{pid}", headers=self._headers(), name="/posts/{id}")

    @task(1)
    def add_comment(self):
        if not _post_ids:
            return
        pid = random.choice(_post_ids)
        self.client.post(
            f"/api/v1/comments/{pid}",
            json={"content": f"test comment {_rand_str()}"},
            headers=self._headers(),
            name="/comments/{id}",
        )


class SearchUser(HttpUser):
    """Simulates search-heavy usage."""
    wait_time = between(0.5, 2)

    QUERIES = ["load", "test", "user", "photo", "video", "instagram", "lo", "te"]

    @task(5)
    def search_all(self):
        q = random.choice(self.QUERIES)
        self.client.get(f"/api/v1/search/?q={q}&limit=10", name="/search")

    @task(2)
    def view_profile(self):
        self.client.get("/api/v1/users/me", name="/users/me")

    @task(1)
    def health(self):
        self.client.get("/health", name="/health")


class WriteUser(HttpUser):
    """Simulates create + follow operations."""
    wait_time = between(2, 5)

    def on_start(self):
        # Register a new user
        uname = f"wuser_{_rand_str()}"
        r = self.client.post("/api/v1/auth/register", json={
            "username": uname,
            "email": f"{uname}@wtest.com",
            "full_name": "Write User",
            "password": "testpass123",
        }, name="/auth/register")
        if r and r.status_code == 201:
            self.token = r.json()["access_token"]
        else:
            self.token = None

    def _headers(self):
        return {"Authorization": f"Bearer {self.token}"} if self.token else {}

    @task(3)
    def like_random(self):
        if not _post_ids:
            return
        pid = random.choice(_post_ids)
        self.client.post(f"/api/v1/likes/{pid}", headers=self._headers(), name="/likes/{id}")

    @task(1)
    def follow_random(self):
        # Follow a random user (by id 1-10)
        uid = random.randint(1, 10)
        self.client.post(f"/api/v1/follows/{uid}", headers=self._headers(), name="/follows/{id}")

