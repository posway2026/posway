@echo off
rem Posway printer - ochirish (avtomatik ishga tushmaydi).
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0PoswayPrinter.ps1" -Uninstall
pause
