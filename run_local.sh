#!/usr/bin/env bash
# ============================================================
# Instagram Clone - Linux/macOS Startup Script
# ============================================================

set -e

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND_DIR="$PROJECT_DIR/backend"
FRONTEND_DIR="$PROJECT_DIR/frontend"

echo "[*] Starting Instagram Clone services..."

# 1. Backend
(
  cd "$BACKEND_DIR"
  source .venv/bin/activate
  uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
) &
BACKEND_PID=$!
echo "[*] Backend PID: $BACKEND_PID"

# 2. Worker
(
  cd "$BACKEND_DIR"
  source .venv/bin/activate
  arq app.worker.tasks.WorkerSettings
) &
WORKER_PID=$!
echo "[*] Worker PID: $WORKER_PID"

# 3. Frontend
(
  cd "$FRONTEND_DIR"
  npm run dev
) &
FRONTEND_PID=$!
echo "[*] Frontend PID: $FRONTEND_PID"

echo ""
echo "Services running:"
echo "  Backend  -> http://localhost:8000"
echo "  API Docs -> http://localhost:8000/docs"
echo "  Frontend -> http://localhost:3000"
echo ""
echo "Press Ctrl+C to stop all services"

# Trap Ctrl+C
trap "echo '[*] Stopping...'; kill $BACKEND_PID $WORKER_PID $FRONTEND_PID 2>/dev/null; exit 0" INT

wait

