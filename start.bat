@echo off
chcp 65001 >nul
title Woepke Catering Portal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js wurde nicht gefunden. Bitte Node.js 22.13 oder neuer installieren: https://nodejs.org
  pause
  exit /b 1
)
node -e "const[a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Diese Node.js-Version ist zu alt. Benoetigt wird 22.13 oder neuer.
  node -v
  pause
  exit /b 1
)
if "%PORT%"=="" set PORT=8080
:run
node server.js
echo.
echo Der Server wurde beendet. Neustart in 5 Sekunden (Fenster schliessen zum Beenden) ...
timeout /t 5 >nul
goto run
