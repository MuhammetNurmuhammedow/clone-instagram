#!/bin/sh
set -e

mkdir -p /media/uploads /media/hls /media/photos /media/photos/avatars /media/stories

if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
  echo "[entrypoint] Running Alembic migrations..."
  alembic upgrade head
fi

exec "$@"
