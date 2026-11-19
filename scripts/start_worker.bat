@echo off
title Instagram ARQ Media Worker
cd /d "%~dp0..\backend"
call .venv\Scripts\activate.bat
echo [*] ARQ Media Worker baslatiliyor...
arq app.worker.tasks.WorkerSettings
if %errorlevel% neq 0 (
    echo.
    echo [HATA] Worker calisirken bir hata olustu!
    pause
)
