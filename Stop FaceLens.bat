@echo off
setlocal
set "APP_ROOT=%~dp0"
if "%APP_ROOT:~-1%"=="\" set "APP_ROOT=%APP_ROOT:~0,-1%"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$pidFile = Join-Path '%APP_ROOT%' 'backend\storage\server.pid';" ^
  "if (Test-Path $pidFile) {" ^
  "  $pidVal = Get-Content $pidFile -ErrorAction SilentlyContinue;" ^
  "  if ($pidVal) { Stop-Process -Id ([int]$pidVal) -Force -ErrorAction SilentlyContinue };" ^
  "  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue;" ^
  "};" ^
  "Get-CimInstance Win32_Process -Filter \"Name='pythonw.exe' OR Name='python.exe'\" | Where-Object { $_.CommandLine -like '*uvicorn*app.main:app*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue };" ^
  "Write-Host 'FaceLens stopped. Safe to eject pen drive.'"
pause
