@echo off
start "AIFA Admin" /B node "%~dp0serve.cjs" "%~dp0dist-admin" 4173
timeout /t 2 >nul
start "" http://localhost:4173/
