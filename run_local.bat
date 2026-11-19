@echo off
title Instagram Clone Launcher
echo ============================================================
echo   Instagram Clone - Tum Servisler Baslatiliyor...
echo ============================================================

:: 1. PostgreSQL 18
echo [*] PostgreSQL baslatiliyor...
start "Instagram PostgreSQL" "%~dp0scripts\start_postgres.bat"

:: 2. Redis 8
echo [*] Redis baslatiliyor...
start "Instagram Redis" "%~dp0scripts\start_redis.bat"

:: Veritabani ve Redis baslama beklemesi (guvenli ping beklemesi)
echo [*] Veritabani ve Redis hazir olana kadar bekleniyor...
ping -n 5 127.0.0.1 >nul

:: 3. Backend (FastAPI)
echo [*] FastAPI Backend baslatiliyor...
start "Instagram Backend" "%~dp0scripts\start_backend.bat"

:: 4. Worker (ARQ)
echo [*] ARQ Media Worker baslatiliyor...
start "Instagram Worker" "%~dp0scripts\start_worker.bat"

:: 5. Frontend (Next.js)
echo [*] Next.js Frontend baslatiliyor...
start "Instagram Frontend" "%~dp0scripts\start_frontend.bat"

echo.
echo ============================================================
echo   Tum servisler ayri pencerelerde calisiyor:
echo     Frontend    -^> http://localhost:3000
echo     Backend API -^> http://localhost:8000
echo     API Docs    -^> http://localhost:8000/docs
echo     PostgreSQL  -^> localhost:5432
echo     Redis       -^> localhost:6379
echo ============================================================
echo.
pause
