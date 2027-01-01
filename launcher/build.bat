@echo off
REM Build script for Block Problem 3D Launcher
REM Compiles launch.ps1 to EXE using PS2EXE
REM REQUIRES: .NET 6.0+ SDK (https://dotnet.microsoft.com/download)

echo ============================================
echo   BLOCK PROBLEM 3D - BUILD LAUNCHER
echo ============================================
echo.

REM Check for .NET
dotnet --version >nul 2>&1
if errorlevel 1 (
    echo ERROR: .NET SDK non trouve.
    echo Installez .NET 6.0+ depuis https://dotnet.microsoft.com/download
    pause
    exit /b 1
)
for /f "tokens=3" %%a in ('dotnet --version') do set DOTNET_VER=%%a
echo .NET trouve: %DOTNET_VER%

set SCRIPT_DIR=%~dp0
set PROJECT_ROOT=%SCRIPT_DIR%..
set SOURCE_PS1=%SCRIPT_DIR%launch.ps1
set OUTPUT_EXE=%PROJECT_ROOT%\BlockProblem3D.exe

REM Read version from package.json
for /f "tokens=2 delims=:" %%a in ('findstr /r "version" "%PROJECT_ROOT%\package.json"') do (
    set VERSION=%%a
)
set VERSION=%VERSION:"=%
set VERSION=%VERSION:,=%
set VERSION=%VERSION: =%

echo Source: %SOURCE_PS1%
echo Output: %OUTPUT_EXE%
echo Version: %VERSION%
echo.

REM Check if PS2EXE is installed
powershell -Command "Get-Module -ListAvailable -Name ps2exe" >nul 2>&1
if errorlevel 1 (
    echo Installing PS2EXE...
    powershell -Command "Install-Module -Name ps2exe -Force -Scope CurrentUser"
    if errorlevel 1 (
        echo ERROR: Failed to install PS2EXE
        echo Try running PowerShell as Administrator and run: Install-Module -Name ps2exe -Force
        pause
        exit /b 1
    )
)

echo Compiling with PS2EXE...
powershell -ExecutionPolicy Bypass -Command "$icon = '%PROJECT_ROOT%\public\icon.ico'; $params = @{inputFile='%SOURCE_PS1%'; outputFile='%OUTPUT_EXE%'; title='Block Problem 3D'; description='Simulateur d''escalade de bloc photoréaliste'; version='%VERSION%'; requireAdmin=$true; noConsole=$true; runtime='net6.0'}; if (Test-Path $icon) { $params.icon = $icon } else { Write-Host 'Icon not found, compiling without custom icon' -ForegroundColor Yellow }; $ps2exe = (Get-Module -ListAvailable -Name ps2exe | Select-Object -First 1).ModuleBase; & (Join-Path $ps2exe 'ps2exe.ps1') @params"

if errorlevel 1 (
    echo ERROR: Compilation failed
    pause
    exit /b 1
)

if exist "%OUTPUT_EXE%" (
    for %%F in ("%OUTPUT_EXE%") do set FILESIZE=%%~zF
    set /a FILESIZE_MB=%FILESIZE% / 1024 / 1024
    echo.
    echo ============================================
    echo   BUILD SUCCESSFUL
    echo ============================================
    echo Launcher: %OUTPUT_EXE% (%FILESIZE_MB% MB)
    echo.
    echo To test: .\BlockProblem3D.exe
) else (
    echo ERROR: EXE not found after compilation
    pause
    exit /b 1
)

pause