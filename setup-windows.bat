@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title Cai dat Quote Manager
cd /d "%~dp0"
echo ================================================
echo   CAI DAT QUOTE MANAGER (Windows)
echo   Thu muc: %CD%
echo ================================================
echo.

rem ---- 1. Node.js >= 22.13 ----
set NEED_NODE=0
where node >nul 2>nul || set NEED_NODE=1
if "%NEED_NODE%"=="0" (
  node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" || set NEED_NODE=1
)
if "%NEED_NODE%"=="1" (
  echo [1/4] Chua co Node.js 22.13+ - dang cai bang winget...
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  if errorlevel 1 (
    echo.
    echo  ! Khong cai duoc tu dong. Tai Node.js LTS tai https://nodejs.org roi chay lai file nay.
    pause & exit /b 1
  )
  set "PATH=%ProgramFiles%\nodejs;%PATH%"
) else (
  for /f %%v in ('node -v') do echo [1/4] Node.js %%v - OK
)

rem ---- 2. Thu vien ----
echo [2/4] Cai thu vien (npm install)...
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 ( echo  ! npm install loi & pause & exit /b 1 )

rem ---- 3. Cau hinh ----
if not exist .env (
  copy /y .env.example .env >nul
  echo [3/4] Da tao .env tu .env.example (mac dinh SQLite, cong 3950)
) else (
  echo [3/4] Giu nguyen .env hien co
)

rem ---- 4. Dang ky MCP cho Claude Desktop ----
echo [4/4] Dang ky MCP "quote-manager" vao Claude Desktop...
node src\install-claude.js

rem ---- Loi tat ----
set "SC=%USERPROFILE%\Desktop\Quote Manager.lnk"
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('%SC%');$s.TargetPath='%CD%\start.bat';$s.WorkingDirectory='%CD%';$s.Save()" >nul 2>nul
if exist "%SC%" echo     Da tao loi tat "Quote Manager" tren Desktop

echo.
set /p AUTO="Chay web cung Windows (an, khong mo cua so)? [y/N]: "
if /i "!AUTO!"=="y" (
  set "ST=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Quote Manager.lnk"
  powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('!ST!');$s.TargetPath='wscript.exe';$s.Arguments='\"%CD%\run-hidden.vbs\"';$s.WorkingDirectory='%CD%';$s.Save()" >nul
  echo     Da them vao Startup.
)

echo.
echo ================================================
echo  XONG.
echo  - Web:  bam "Quote Manager" tren Desktop  ^(http://localhost:3950^)
echo  - Claude Desktop: THOAT HAN ^(ca icon o khay he thong^) roi mo lai,
echo    sau do hoi: "liet ke cac bao gia" de kiem tra.
echo ================================================
pause
