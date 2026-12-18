@echo off
setlocal EnableExtensions
title MYRAA - Automated Checks ^& Desktop Test Launcher
cd /d "%~dp0"

set "LAUNCH_MODE=desktop"
set "FAIL_STEP=Unknown step"

if not "%~1"=="" (
  if /I "%~1"=="--checks-only" (
    set "LAUNCH_MODE=checks"
  ) else if /I "%~1"=="--no-launch" (
    set "LAUNCH_MODE=checks"
  ) else if /I "%~1"=="checks" (
    set "LAUNCH_MODE=checks"
  ) else if /I "%~1"=="--desktop" (
    set "LAUNCH_MODE=desktop"
  ) else if /I "%~1"=="desktop" (
    set "LAUNCH_MODE=desktop"
  ) else if /I "%~1"=="--help" (
    goto :usage
  ) else if /I "%~1"=="-h" (
    goto :usage
  ) else if /I "%~1"=="/?" (
    goto :usage
  ) else (
    echo [ERROR] Unknown option: %~1
    goto :usage_error
  )
)

echo ========================================================
echo   MYRAA - AUTOMATED TEST ^& DESKTOP LAUNCHER
echo ========================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  set "FAIL_STEP=Node.js was not found in PATH"
  goto :fail
)

where npm.cmd >nul 2>&1
if errorlevel 1 (
  set "FAIL_STEP=npm.cmd was not found in PATH"
  goto :fail
)

if not exist "node_modules\" (
  echo [SETUP] node_modules not found. Running npm install...
  call npm.cmd install
  if errorlevel 1 (
    set "FAIL_STEP=npm install failed"
    goto :fail
  )
)

if /I "%LAUNCH_MODE%"=="checks" (
  echo [1/6] Checks-only mode: leaving running MYRAA/Electron windows untouched...
) else (
  echo [1/6] Stopping any running MYRAA / Electron / Vite on port 5173...
  taskkill /F /IM electron.exe /T >nul 2>&1
  taskkill /F /IM MYRAA.exe /T >nul 2>&1
  for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":5173 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" taskkill /F /PID %%a /T >nul 2>&1
  )
  ping -n 2 127.0.0.1 >nul
)

echo [2/6] Checking Node syntax across electron\*.cjs and scripts\*.mjs...
for %%f in ("electron\*.cjs") do (
  node --check "%%~f"
  if errorlevel 1 (
    set "FAIL_STEP=Syntax check failed: %%~f"
    goto :fail
  )
)
for %%f in ("scripts\*.mjs") do (
  node --check "%%~f"
  if errorlevel 1 (
    set "FAIL_STEP=Syntax check failed: %%~f"
    goto :fail
  )
)
echo       Syntax checks passed.

echo [3/6] Running agent grounding verification...
call npm.cmd run verify:agent
if errorlevel 1 (
  set "FAIL_STEP=verify:agent failed"
  goto :fail
)

echo [4/6] Running IPC, certificate, store-stats, and Steam snapshot tests...
call npm.cmd test
if errorlevel 1 (
  set "FAIL_STEP=npm test failed"
  goto :fail
)
call node "scripts\verify-steam-download-snapshot.mjs"
if errorlevel 1 (
  set "FAIL_STEP=verify-steam-download-snapshot.mjs failed"
  goto :fail
)

echo [5/6] Running hardware profile tests and Vite production build...
call npm.cmd run verify:hardware
if errorlevel 1 (
  set "FAIL_STEP=verify:hardware failed"
  goto :fail
)
call npm.cmd run build
if errorlevel 1 (
  set "FAIL_STEP=Vite build failed"
  goto :fail
)

if /I "%LAUNCH_MODE%"=="checks" (
  echo.
  echo [6/6] All checks passed in checks-only mode!
  exit /b 0
)

echo.
echo [6/6] All checks passed! Launching MYRAA Desktop...
echo       Tip: Run "Test_MYRAA.bat --checks-only" to run tests without launching UI.
echo       Close MYRAA when done testing to stop the dev server cleanly.
echo.
call npm.cmd run desktop
if errorlevel 1 (
  set "FAIL_STEP=MYRAA Desktop exited with an error"
  goto :fail
)
exit /b 0

:usage
echo Usage: %~nx0 [--desktop ^| --checks-only]
echo   --desktop      Run all checks, stop old instances, and launch MYRAA Desktop ^(default^)
echo   --checks-only  Run syntax, grounding, unit, hardware, and build checks without launching UI
exit /b 0

:usage_error
echo Usage: %~nx0 [--desktop ^| --checks-only]
exit /b 2

:fail
set "EXIT_CODE=%ERRORLEVEL%"
if "%EXIT_CODE%"=="0" set "EXIT_CODE=1"
echo.
echo [FAIL] %FAIL_STEP% ^(exit code %EXIT_CODE%^).
if /I not "%LAUNCH_MODE%"=="checks" pause
exit /b %EXIT_CODE%
