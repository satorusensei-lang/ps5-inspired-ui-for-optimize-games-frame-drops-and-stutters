@echo off
title MYRAA Update Popup Preview
cd /d "%~dp0"

echo ========================================================
echo   MYRAA - UPDATE POPUP PREVIEW (Simulating v1.0.0)
echo ========================================================
echo.

echo [1/4] Stopping any running MYRAA / Electron / Vite on port 5173...
taskkill /F /IM electron.exe /T >nul 2>&1
taskkill /F /IM MYRAA.exe /T >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":5173" ^| findstr "LISTENING"') do (
  taskkill /F /PID %%a /T >nul 2>&1
)

echo [2/4] Resetting lastSeenUpdateVersion in ps5_settings.json...
node -e "const fs=require('fs'),p=require('path').join(process.env.APPDATA||'','myraa','ps5_settings.json');if(fs.existsSync(p)){const d=JSON.parse(fs.readFileSync(p,'utf8'));delete d.lastSeenUpdateVersion;delete d.lastSeenUpdateAt;fs.writeFileSync(p,JSON.stringify(d,null,2));}"

echo [3/4] Rebuilding renderer bundle...
call npm.cmd run build
if errorlevel 1 (
  echo Build failed!
  pause
  exit /b 1
)

echo [4/4] Launching MYRAA Desktop (MYRAA_UPDATE_CURRENT_VERSION=1.0.0)...
set "MYRAA_UPDATE_CURRENT_VERSION=1.0.0"
call npm.cmd run desktop
if errorlevel 1 pause
