@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Dang cai thu vien...
  call npm install --omit=dev
)
start "" http://localhost:3950
node src\server.js
