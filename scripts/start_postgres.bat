@echo off
title Instagram PostgreSQL
cd /d "C:\Program Files\PostgreSQL\18\bin"
echo [*] PostgreSQL 18 baslatiliyor (Port 5432)...
postgres.exe -D "..\data"
if %errorlevel% neq 0 (
    echo.
    echo [HATA] PostgreSQL kapandi veya baslatilamadi!
    pause
)
