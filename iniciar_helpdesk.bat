@echo off
title HelpDesk Enterprise
cd /d "%~dp0server"

rem Usa o Node portatil da pasta runtime; sem ele, o Node instalado no Windows
set "NODE=%~dp0runtime\node\node.exe"
if not exist "%NODE%" set "NODE=node"

if not exist "node_modules" (
  echo Dependencias nao instaladas. Rode "npm run setup" e "npm run build" na pasta do projeto.
  pause
  exit /b 1
)
if not exist "%~dp0web\dist\index.html" (
  echo Front-end nao compilado. Rode "npm run build" na pasta do projeto.
  pause
  exit /b 1
)

rem Dados gravados em server\data (continuam entre uma execucao e outra)
set "HELPDESK_DATA=%~dp0server\data"
set "PORT=3200"

echo Iniciando o HelpDesk Enterprise em http://localhost:3200
echo Para encerrar, feche esta janela ou aperte Ctrl+C.
echo.
start "" cmd /c "timeout /t 5 /nobreak >nul & start http://localhost:3200"
"%NODE%" src\index.js
pause
