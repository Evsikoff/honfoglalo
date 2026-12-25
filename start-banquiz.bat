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

echo Starting iTeam Lead...
"%GO_CMD%" run ./banquiz -web banquiz/web -open
set "RESULT=%ERRORLEVEL%"

echo.
if not "%RESULT%"=="0" echo iTeam Lead exited with code %RESULT%. See the error above.
pause
exit /b %RESULT%
