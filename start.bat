@echo off
:: Always run from this file's own folder, wherever it was started from.
cd /d "%~dp0"
echo.
echo  FormCheck - AI Fitness Coach
echo  ============================
echo.
echo  [1] Laptop only   (this computer - http://localhost:8080)
echo  [2] Laptop + Phone (your Wi-Fi  - https, port 8443)
echo.
set /p choice="  Choose mode (1 or 2): "

set "MODE=--local"
if "%choice%"=="2" set "MODE="

:: Both modes run server.py, which serves only the app's own files.
:: (Do not swap this for "python -m http.server": that shares the whole folder.)

:: Try the Windows Python Launcher first (most reliable on Windows)
where py >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    py server.py %MODE%
    goto :end
)

where python >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    python server.py %MODE%
    goto :end
)

where python3 >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    python3 server.py %MODE%
    goto :end
)

echo.
echo  ERROR: Python is not installed or not on your PATH.
echo.
echo  To fix this, either:
echo    1. Install Python from https://www.python.org/downloads/
echo       (check "Add Python to PATH" during install)
echo    2. Or open a terminal and type: winget install Python.Python.3.12
echo.
echo  Press any key to close...
pause >nul

:end
