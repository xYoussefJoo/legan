@echo off
setlocal EnableExtensions
cd /d "%~dp0backend\Legan.Api"
title LEGAN - Exam Committees
where dotnet >nul 2>&1
if errorlevel 1 (
 echo [ERROR] .NET SDK not found. Install .NET 8 SDK from https://dotnet.microsoft.com/download/dotnet/8.0
 pause
 exit /b 1
)
echo ===========================================
echo    LEGAN - Starting local server
 echo ===========================================
echo.
echo [1/3] Restoring NuGet dependencies...
dotnet restore
if errorlevel 1 goto failed
echo [2/3] Building application...
dotnet build --no-restore
if errorlevel 1 goto failed
echo [3/3] Launching http://localhost:5190
start "LEGAN Browser" powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$u='http://localhost:5190'; for($i=0;$i -lt 60;$i++){try{$r=Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 2; if($r.StatusCode -eq 200){Start-Process $u;exit 0}}catch{};Start-Sleep -Seconds 1}"
dotnet run --no-build --urls "http://localhost:5190"
if errorlevel 1 goto failed
echo Server stopped.
pause
exit /b 0
:failed
echo.
echo [ERROR] Startup failed. Check messages above.
echo If port 5190 is in use, close any other LEGAN window.
pause
exit /b 1
