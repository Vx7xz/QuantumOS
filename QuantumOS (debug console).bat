@echo off
title QuantumOS kernel (debug)
cd /d "%~dp0"
echo Starting QuantumOS kernel with a visible log. Close this window or press Ctrl+C to stop.
".venv\Scripts\python.exe" -m server.main --open
pause
