"""
CLI helper to grant or revoke admin role for a user.
Usage:
  python scripts/set_admin.py <username>
  python scripts/set_admin.py <username> --revoke
"""
import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import select
from app.db.database import AsyncSessionLocal
from app.models.models import User


async def main() -> int:
    parser = argparse.ArgumentParser(description="Grant or revoke admin role")
    parser.add_argument("username", help="Target username")
    parser.add_argument("--revoke", action="store_true", help="Revoke admin instead of granting")
    args = parser.parse_args()

    async with AsyncSessionLocal() as db:
        res = await db.execute(select(User).where(User.username == args.username))
        user = res.scalar_one_or_none()
        if not user:
            print(f"User not found: {args.username}")
            return 1
        user.is_admin = not args.revoke
        await db.commit()
        state = "REVOKED" if args.revoke else "GRANTED"
        print(f"Admin {state} for user '{user.username}' (id={user.id})")
        return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
