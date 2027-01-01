@echo off
REM Build script for Block Problem 3D Launcher
REM Compiles launch.ps1 to EXE using PS2EXE

echo ============================================
echo   BLOCK PROBLEM 3D - BUILD LAUNCHER
echo ============================================
echo.

set SCRIPT_DIR=%~dp0
set PROJECT_ROOT=%SCRIPT_DIR%..
for %%I in ("%PROJECT_ROOT%") do set "PROJECT_ROOT=%%~fI"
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
powershell -ExecutionPolicy Bypass -Command "$icon = '%PROJECT_ROOT%\public\icon.ico'; $params = @{inputFile='%SOURCE_PS1%'; outputFile='%OUTPUT_EXE%'; title='Block Problem 3D'; description='Simulateur d''escalade de bloc photoréaliste'; version='%VERSION%'}; if (Test-Path $icon) { $params.iconFile = $icon } else { Write-Host 'Icon not found, compiling without custom icon' -ForegroundColor Yellow }; Import-Module ps2exe -Force; Invoke-PS2EXE @params"

if errorlevel 1 (
    echo ERROR: Compilation failed
    pause
    exit /b 1
)

if exist "%OUTPUT_EXE%" (
    echo.
    echo ============================================
    echo   BUILD SUCCESSFUL
    echo ============================================
    echo Launcher: %OUTPUT_EXE%
    echo.
    echo To test: .\BlockProblem3D.exe
) else (
    echo ERROR: EXE not found after compilation
    pause
    exit /b 1
)

pause