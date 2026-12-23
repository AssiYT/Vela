@echo off
setlocal
cd /d "%~dp0"
title Vela
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Vela needs Node.js 24 or newer. Install it from https://nodejs.org and try again.
  pause
  exit /b 1
)
if not exist "node_modules\esbuild\package.json" (
  call npm.cmd ci --no-fund --no-audit
  if errorlevel 1 goto failed
)
if not exist "public\main.js" (
  call npm.cmd run build
  if errorlevel 1 goto failed
)
call npm.cmd run desktop
if errorlevel 1 goto failed
exit /b
:failed
echo Vela could not start. Check the message above.
pause
exit /b 1

