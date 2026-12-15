@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Tajny Santa
where node >nul 2>nul
if errorlevel 1 (
  echo Najpierw zainstaluj Node.js ze strony https://nodejs.org  ^(przycisk LTS^), potem kliknij ten plik jeszcze raz.
  pause
  exit /b 1
)
if not exist node_modules\nodemailer (
  echo Pierwsze uruchomienie: przygotowuje program, chwile to potrwa...
  call npm install --no-audit --no-fund
)
node serwer\start.js
pause
