@echo off
title MYRAA - Automated Checks & Desktop Test Launcher
cd /d "%~dp0"

echo ========================================================
echo   MYRAA - TEST & LAUNCHER
echo ========================================================
echo.

echo [1/5] Stopping any running MYRAA / Electron / Vite on port 5173...
taskkill /F /IM electron.exe /T >nul 2>&1
taskkill /F /IM MYRAA.exe /T >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":5173" ^| findstr "LISTENING"') do (
  taskkill /F /PID %%a /T >nul 2>&1
)

echo [2/5] Running agent grounding verification...
call npm.cmd run verify:agent
if errorlevel 1 (
  echo.
  echo [FAIL] verify:agent failed!
  pause
  exit /b 1
)

echo [3/5] Running IPC, certificate, and store-stats tests...
call npm.cmd test
if errorlevel 1 (
  echo.
  echo [FAIL] npm test failed!
  pause
  exit /b 1
)

echo [4/5] Running hardware profile tests and Vite build...
call npm.cmd run verify:hardware
if errorlevel 1 (
  echo.
  echo [FAIL] verify:hardware failed!
  pause
  exit /b 1
)

call npm.cmd run build
if errorlevel 1 (
  echo.
  echo [FAIL] Vite build failed!
  pause
  exit /b 1
)

echo [5/5] All checks passed! Launching MYRAA Desktop...
call npm.cmd run desktop
if errorlevel 1 pause
