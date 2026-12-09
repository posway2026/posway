@echo off
rem Posway printer - ornatish. Shu faylni ikki marta bosing.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0PoswayPrinter.ps1" -Install
pause
