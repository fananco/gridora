@echo off
title Gridora Local Server
cd /d "%~dp0"

echo Starting Gridora on http://localhost:8000 ...
echo Keep this window open while testing. Close it to stop the server.
echo.

start "" cmd /c "timeout /t 1 /nobreak >nul & start http://localhost:8000"

where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server 8000
  goto :eof
)

where py >nul 2>nul
if %errorlevel%==0 (
  py -3 -m http.server 8000
  goto :eof
)

where npx >nul 2>nul
if %errorlevel%==0 (
  npx --yes serve -l 8000 .
  goto :eof
)

echo ERROR: Could not find Python or Node.js (npx) to start the local server.
pause
