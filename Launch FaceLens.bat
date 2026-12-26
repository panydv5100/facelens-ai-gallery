@echo off
setlocal
set "APP_ROOT=%~dp0"
if "%APP_ROOT:~-1%"=="\" set "APP_ROOT=%APP_ROOT:~0,-1%"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$root = '%APP_ROOT%';" ^
  "$backend = Join-Path $root 'backend';" ^
  "$pyw = Join-Path $root 'runtime\python\pythonw.exe';" ^
  "$py  = Join-Path $root 'runtime\python\python.exe';" ^
  "if (-not (Test-Path $pyw)) { $pyw = Join-Path $backend '.venv\Scripts\pythonw.exe' };" ^
  "if (-not (Test-Path $pyw)) { $pyw = Join-Path $backend '.venv\Scripts\python.exe' };" ^
  "$pidFile = Join-Path $backend 'storage\server.pid';" ^
  "$url = 'http://127.0.0.1:8000';" ^
  "$running = $false;" ^
  "try { $r = Invoke-WebRequest -Uri ($url + '/api/health') -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $running = $true } } catch {};" ^
  "if (-not $running) {" ^
  "  $env:DEEPFACE_BACKEND_ENGINE = 'onnx';" ^
  "  $p = Start-Process -FilePath $pyw -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8000' -WorkingDirectory $backend -WindowStyle Hidden -PassThru;" ^
  "  New-Item -ItemType Directory -Path (Split-Path $pidFile) -Force | Out-Null;" ^
  "  Set-Content -Path $pidFile -Value $p.Id;" ^
  "  for ($i = 0; $i -lt 60; $i++) {" ^
  "    Start-Sleep -Milliseconds 500;" ^
  "    try { $r = Invoke-WebRequest -Uri ($url + '/api/health') -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $running = $true; break } } catch {}" ^
  "  }" ^
  "};" ^
  "$edgePaths = @(\"$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe\", \"${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe\");" ^
  "$chromePaths = @(\"$env:ProgramFiles\Google\Chrome\Application\chrome.exe\", \"${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe\", \"$env:LocalAppData\Google\Chrome\Application\chrome.exe\");" ^
  "$browser = ($edgePaths + $chromePaths) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1;" ^
  "if ($browser) { Start-Process -FilePath $browser -ArgumentList ('--app=' + $url) } else { Start-Process $url }"
