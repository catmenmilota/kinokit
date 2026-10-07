@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20.19+ or 22.12+ is required. Install Node.js LTS and retry.
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo npm is not available in PATH.
  exit /b 1
)
echo [1/2] Installing locked dependencies...
if exist package-lock.json (
  call npm ci
) else (
  call npm install
)
if errorlevel 1 goto :failed
echo [2/2] Building KinoKIT web application...
call npm run build
if errorlevel 1 goto :failed
echo Build complete: %CD%\dist
exit /b 0
:failed
echo Build failed. See the error above.
exit /b 1
