<# 
.SYNOPSIS
    Build script pour compiler le launcher PowerShell en EXE avec PS2EXE

.DESCRIPTION
    Ce script installe PS2EXE si nécessaire et compile launch.ps1 en launch.exe
    L'exe est copié à la racine du projet (à côté de index.html)

.NOTES
    Nécessite: PowerShell 5.1+, PS2EXE module
    Usage: .\build.ps1
#>

param(
    [switch]$InstallPs2exe = $false
)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$ProjectRoot = Resolve-Path (Join-Path $ScriptDir "..")
$SourcePs1 = Join-Path $ScriptDir "launch.ps1"
$OutputExe = Join-Path $ProjectRoot "BlockProblem3D.exe"
$Ps2exePath = Join-Path $env:ProgramFiles "WindowsPowerShell\Modules\ps2exe\ps2exe.ps1"

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  BLOCK PROBLEM 3D - BUILD LAUNCHER" -ForegroundColor Magenta
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

# Vérifier le script source
if (-not (Test-Path $SourcePs1)) {
    Write-Error "Script source introuvable: $SourcePs1"
    exit 1
}
Write-Host "Source: $SourcePs1" -ForegroundColor Green

# Installer PS2EXE si nécessaire
if (-not (Test-Path $Ps2exePath) -or $InstallPs2exe) {
    Write-Host "Installation de PS2EXE..." -ForegroundColor Yellow
    try {
        Install-Module -Name ps2exe -Force -Scope CurrentUser -ErrorAction Stop
        Write-Host "PS2EXE installé" -ForegroundColor Green
    }
    catch {
        Write-Error "Échec installation PS2EXE: $_"
        Write-Host "Essayez en admin: Install-Module -Name ps2exe -Force" -ForegroundColor Yellow
        exit 1
    }
}
else {
    Write-Host "PS2EXE déjà installé" -ForegroundColor Green
}

# Lire la version depuis package.json
$pkgJson = Join-Path $ProjectRoot "package.json"
$AppVersion = "1.0.0"
if (Test-Path $pkgJson) {
    try {
        $pkg = Get-Content $pkgJson -Raw | ConvertFrom-Json
        if ($pkg.version) { $AppVersion = $pkg.version }
    }
    catch { }
}

# Date de build
$BuildDate = Get-Date -Format "yyyy-MM-dd"
$GitCommit = "dev"
try {
    $GitCommit = & git rev-parse --short HEAD 2>$null
}
catch { }

# Vérifier .NET 6.0+
$dotnetVersion = & dotnet --version 2>$null
if (-not $dotnetVersion) {
    Write-Error ".NET SDK non trouvé. Installez .NET 6.0+ depuis https://dotnet.microsoft.com/download"
    Write-Host "Le launcher nécessite .NET 6.0+ pour être compilé en EXE." -ForegroundColor Yellow
    exit 1
}
Write-Host ".NET trouvé: $dotnetVersion" -ForegroundColor Green

# Trouver le chemin de ps2exe.ps1
$Ps2exeModulePath = (Get-Module -ListAvailable -Name ps2exe | Select-Object -First 1).ModuleBase
$Ps2exeScript = Join-Path $Ps2exeModulePath "ps2exe.ps1"

if (-not (Test-Path $Ps2exeScript)) {
    Write-Error "ps2exe.ps1 introuvable dans $Ps2exeModulePath"
    exit 1
}
Write-Host "PS2EXE trouvé: $Ps2exeScript" -ForegroundColor Green

# Compiler
Write-Host "Compilation en cours..." -ForegroundColor Yellow
try {
    $iconPath = Join-Path $ProjectRoot "public\icon.ico"
    $iconParam = @{}
    if (Test-Path $iconPath) {
        $iconParam = @{ icon = $iconPath }
    }
    else {
        Write-Host "Icône non trouvée ($iconPath), compilation sans icône personnalisée" -ForegroundColor Yellow
    }
    
    & $Ps2exeScript `
        -inputFile $SourcePs1 `
        -outputFile $OutputExe `
        -title "Block Problem 3D" `
        -description "Simulateur d'escalade de bloc photoréaliste" `
        -version $AppVersion `
        @iconParam `
        -requireAdmin `
        -noConsole `
        -runtime "net6.0" `
        -ErrorAction Stop
    
    Write-Host "Compilation réussie !" -ForegroundColor Green
}
catch {
    Write-Error "Échec compilation: $_"
    exit 1
}

# Vérifier l'exe
if (Test-Path $OutputExe) {
    $size = (Get-Item $OutputExe).Length / 1MB
    Write-Host "EXE créé: $OutputExe ($([math]::Round($size, 1)) MB)" -ForegroundColor Green
}
else {
    Write-Error "EXE non trouvé après compilation"
    exit 1
}

Write-Host ""
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  BUILD TERMINÉ AVEC SUCCÈS" -ForegroundColor Green
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "Lanceur: $OutputExe" -ForegroundColor Cyan
Write-Host ""
Write-Host "Pour tester: .\BlockProblem3D.exe" -ForegroundColor Yellow