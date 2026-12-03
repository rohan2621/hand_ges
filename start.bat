@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Virtual environment not found. Please run install.bat first.
    pause
    exit /b 1
)

if not exist "model_weights\models_manifest.json" (
    echo [ERROR] Model manifest missing. Please run install.bat first.
    pause
    exit /b 1
)

if not exist "frontend\dist\index.html" (
    echo [INFO] Frontend production bundle not found. Building locally...
    pushd frontend
    call npm run build
    if errorlevel 1 (
        popd
        echo [ERROR] Frontend build failed.
        exit /b 1
    )
    popd
)

echo [INFO] Verifying offline models and dictionary...
".venv\Scripts\python.exe" scripts\verify_models.py
if errorlevel 1 (
    echo [ERROR] Offline verification failed. Run install.bat to repair assets.
    exit /b 1
)

echo [INFO] Starting ASL Bridge offline server on http://127.0.0.1:8000 ...
start "ASL-Bridge-Backend" /MIN ".venv\Scripts\python.exe" -m uvicorn backend.main:app --host 127.0.0.1 --port 8000

echo [INFO] Waiting for local backend readiness...
powershell -NoProfile -Command "for ($i=0; $i -lt 30; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; Start-Sleep -Milliseconds 500 }; exit 1"
if errorlevel 1 (
    echo [WARN] Backend took longer than expected to respond; opening browser anyway.
)

start "" "http://127.0.0.1:8000"
echo [OK] ASL Bridge is running offline at http://127.0.0.1:8000
echo      Run stop.bat to shut down the local server.
endlocal
