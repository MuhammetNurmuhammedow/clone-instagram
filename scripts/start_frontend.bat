@echo off
title Instagram Frontend (Next.js)
cd /d "%~dp0..\frontend"
echo [*] Next.js sunucusu baslatiliyor (http://localhost:3000)...
npm run dev -- -H 0.0.0.0
if %errorlevel% neq 0 (
    echo.
    echo [HATA] Frontend calisirken bir hata olustu!
    pause
)
