@echo off
start "AIFA Kiosco" /B node "%~dp0serve.cjs" "%~dp0dist-kiosk" 4174
timeout /t 2 >nul
start "" http://localhost:4174/
 