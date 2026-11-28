@echo off
rem Stops a QuantumOS kernel that was started in the background.
rem (Normally use Start > Power > Shut down inside QuantumOS instead.)
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*-m server.main*' -and $_.Name -like 'python*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host ('Stopped QuantumOS kernel (PID ' + $_.ProcessId + ')') }"
timeout /t 2 >nul
