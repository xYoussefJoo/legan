@echo off
setlocal
cd /d "%~dp0backend"
where dotnet >nul 2>&1 || (echo Install .NET 8 SDK first.&pause&exit /b 1)
dotnet restore Legan.sln || (echo RESTORE FAILED&pause&exit /b 1)
dotnet build Legan.sln --no-restore || (echo BUILD FAILED&pause&exit /b 1)
echo BUILD SUCCEEDED
pause
