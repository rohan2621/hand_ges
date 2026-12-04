@echo off
setlocal
cd /d "%~dp0.."

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] .venv not found. Run install.bat first.
    exit /b 1
)

if not exist "frontend\dist\index.html" (
    echo [INFO] Building frontend production bundle...
    pushd frontend
    call npm run build
    if errorlevel 1 (
        popd
        exit /b 1
    )
    popd
)

echo [INFO] Building Windows executable (dist\ASLBridge\ASLBridge.exe)...
".venv\Scripts\python.exe" -m PyInstaller --noconfirm --clean ASLBridge.spec
if errorlevel 1 (
    echo [ERROR] PyInstaller build failed.
    exit /b 1
)

echo.
echo [OK] Built Windows software at: dist\ASLBridge\ASLBridge.exe
endlocal
