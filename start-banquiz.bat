@echo off
setlocal
cd /d "%~dp0"
title iTeam Lead

set "GO_CMD=go"
where go >nul 2>&1
if errorlevel 1 (
    if exist "%ProgramFiles%\Go\bin\go.exe" (
        set "GO_CMD=%ProgramFiles%\Go\bin\go.exe"
    ) else (
        echo Error: Go was not found. Install Go and run this file again.
        pause
        exit /b 1
    )
)

if not exist "%~dp0.env" (
    echo Error: .env was not found next to this BAT file.
    pause
    exit /b 1
)

echo Starting iTeam Lead at http://localhost:8790/
start "" /min powershell.exe -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 3; Start-Process 'http://localhost:8790/'"

"%GO_CMD%" run ./banquiz

echo.
echo iTeam Lead server stopped.
pause
