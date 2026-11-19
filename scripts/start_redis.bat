@echo off
title Instagram Redis
cd /d "%LOCALAPPDATA%\Microsoft\WinGet\Packages\taizod1024.redis-windows-fork_Microsoft.Winget.Source_8wekyb3d8bbwe"
echo [*] Redis 8 baslatiliyor (Port 6379)...
redis-server.exe --port 6379
if %errorlevel% neq 0 (
    echo.
    echo [HATA] Redis kapandi veya baslatilamadi!
    pause
)
