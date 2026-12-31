@echo off
rem Double-click to connect the Claude desktop app to the holiday planner (specs/0007, AI-14).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0connect\connect-claude.ps1"
echo.
pause
