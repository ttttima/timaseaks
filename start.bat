@echo off
rem Start TimaSeaks with real prices and open it in your browser. Close this window to stop it.
title TimaSeaks
cd /d "%~dp0"

set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY where py >nul 2>nul && set "PY=py"
if not defined PY (
  echo Python is not installed. Get it from https://www.python.org/downloads/ and run this again.
  pause
  exit /b 1
)

rem open the browser a moment after the server starts
start "" cmd /c "timeout /t 2 >nul & start http://localhost:5500"
%PY% server.py
if errorlevel 1 (
  echo.
  echo The server stopped. If port 5500 is already in use, TimaSeaks may already be running:
  echo open http://localhost:5500 in your browser.
  pause
)
