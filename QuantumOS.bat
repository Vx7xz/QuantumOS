@echo off
setlocal
title QuantumOS
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo [QuantumOS] First start: creating the Python environment. This takes a few minutes...
  where python >nul 2>nul || (
    echo Python 3.11 or newer is required: https://www.python.org/downloads/
    pause
    exit /b 1
  )
  python -m venv .venv || (pause & exit /b 1)
  ".venv\Scripts\python.exe" -m pip install --upgrade pip
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt || (pause & exit /b 1)
)

rem Starts the kernel in the background (no console) and opens the desktop window.
rem If QuantumOS is already running, this only opens a new window.
start "" ".venv\Scripts\pythonw.exe" -m server.main --open
exit /b 0
