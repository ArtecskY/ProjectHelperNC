@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Night Camp Helper - auto update
where git >nul 2>nul || (echo ไม่พบ Git ติดตั้งจาก https://git-scm.com ก่อน & pause & exit /b 1)
:loop
git pull --ff-only
timeout /t 300 /nobreak >nul 2>nul || ping -n 301 127.0.0.1 >nul
goto loop
