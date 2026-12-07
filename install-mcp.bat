@echo off
rem Dang ky Quote Manager vao Claude Desktop (MCP local, ket noi truc tiep)
cd /d "%~dp0"
if not exist node_modules call npm install --omit=dev
node src\install-claude.js %*
pause
