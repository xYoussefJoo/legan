@echo off
setlocal
cd /d "%~dp0backend\Legan.Api"
where dotnet >nul 2>&1 || (echo Install .NET 8 SDK first.&pause&exit /b 1)
dotnet restore || (echo RESTORE FAILED&pause&exit /b 1)
dotnet build --no-restore || (echo BUILD FAILED&pause&exit /b 1)
echo BUILD SUCCEEDED
pause
