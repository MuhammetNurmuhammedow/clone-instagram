@echo off
title Instagram Backend (FastAPI)
cd /d "%~dp0..\backend"
call .venv\Scripts\activate.bat
echo [*] Veritabani semasi kontrol ediliyor...
alembic upgrade head || echo [Bilgi] Veritabani semasi hazir.
echo [*] Uvicorn sunucusu baslatiliyor (http://localhost:8000)...
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
if %errorlevel% neq 0 (
    echo.
    echo [HATA] Backend calisirken bir hata olustu!
    pause
)
