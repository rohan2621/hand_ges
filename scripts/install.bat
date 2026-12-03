@echo off
setlocal enabledelayedexpansion

set "SCRIPT_DIR=%~dp0"
for %%I in ("%SCRIPT_DIR%..") do set "ROOT_DIR=%%~fI"
cd /d "%ROOT_DIR%"

echo ============================================================
echo   ASL Bridge - Offline Installation & Model Setup
echo ============================================================
echo.

where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python is not installed or not on PATH. Install Python 3.10+ first.
    exit /b 1
)

where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not on PATH. Install Node.js 18+ first.
    exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
    echo [1/5] Creating Python virtual environment (.venv)...
    python -m venv .venv
    if errorlevel 1 exit /b 1
) else (
    echo [1/5] Reusing existing Python virtual environment (.venv).
)

echo [2/5] Installing Python backend dependencies...
".venv\Scripts\python.exe" -m pip install --upgrade pip
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
    echo [ERROR] Failed installing Python dependencies.
    exit /b 1
)

echo [3/5] Installing and building React frontend bundle...
pushd frontend
call npm install
if errorlevel 1 (
    popd
    echo [ERROR] npm install failed.
    exit /b 1
)
call npm run build
if errorlevel 1 (
    popd
    echo [ERROR] Frontend build failed.
    exit /b 1
)
popd

echo [4/5] Downloading MediaPipe, ONNX ASL models, and verified dictionary assets...
".venv\Scripts\python.exe" -u scripts\download_models.py
if errorlevel 1 (
    echo [ERROR] Asset download failed.
    exit /b 1
)

echo [5/5] Verifying all local models and dictionary files...
".venv\Scripts\python.exe" scripts\verify_models.py
if errorlevel 1 (
    echo [ERROR] Verification failed.
    exit /b 1
)

echo.
echo ============================================================
echo   Installation complete! Run start.bat to launch offline.
echo ============================================================
endlocal
