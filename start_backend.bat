@echo off
cd /d "%~dp0"
venv\Scripts\python.exe -m uvicorn app.main:app --port 8001 --host 127.0.0.1
