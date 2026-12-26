@echo off
setlocal
set "SRC=%~dp0"
if "%SRC:~-1%"=="\" set "SRC=%SRC:~0,-1%"

echo ============================================================
echo   FaceLens - Create Clean Gallery Copy for a New Event
echo ============================================================
echo.
set /p DEST="Enter destination folder (e.g. E:\Sharma-Wedding-Gallery): "
if "%DEST%"=="" (
  echo Cancelled.
  exit /b 1
)

echo Copying FaceLens app, portable runtime, and offline AI weights...
robocopy "%SRC%" "%DEST%" /E /XD .venv node_modules avatars uploads /XF gallery.db server.pid /NFL /NDL /NJH /NJS /NC /NS
mkdir "%DEST%\backend\storage\avatars" 2>nul
mkdir "%DEST%\backend\storage\uploads" 2>nul

echo.
echo Done! Clean gallery ready at: "%DEST%"
echo Double-click "%DEST%\FaceLens.vbs" to launch it as a fresh gallery.
pause
