<#
.SYNOPSIS
    Block Problem 3D - Launcher
    Lance le serveur de développement Vite et ouvre le navigateur

.DESCRIPTION
    Ce script démarre le serveur Vite en arrière-plan, attend qu'il soit prêt,
    puis ouvre la page dans le navigateur par défaut.
    Gère l'arrêt propre (Ctrl+C) pour tuer le processus serveur.

.NOTES
    Auteur: Block Problem 3D Team
    Version: 1.0.0
    Nécessite: Node.js, npm, PS2EXE pour compilation
#>

param(
    [switch]$Production = $false,
    [switch]$NoBrowser = $false,
    [string]$Port = "5173",
    [Alias("Host")]
    [string]$HostName = "localhost"
)

# Configuration
if ($null -ne $ScriptRoot) {
    $ProjectRoot = $ScriptRoot
}
else {
    $ProjectRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
}
$PackageJson = Join-Path $ProjectRoot "package.json"

# Couleurs pour la console
$Colors = @{
    Info    = 'Cyan'
    Success = 'Green'
    Warning = 'Yellow'
    Error   = 'Red'
    Accent  = 'Magenta'
}

function Write-Log {
    param(
        [string]$Message,
        [string]$Level = 'Info',
        [ConsoleColor]$Color = $Colors.Info
    )
    $timestamp = Get-Date -Format "HH:mm:ss"
    Write-Host "[$timestamp] $Message" -ForegroundColor $Color
}

function Write-Banner {
    Write-Host ""
    Write-Host "  ██████╗ ███████╗███████╗████████╗███████╗██████╗  ██████╗ ███████╗" -ForegroundColor $Colors.Accent
    Write-Host "  ██╔══██╗██╔════╝██╔════╝╚══██╔══╝██╔════╝██╔══██╗██╔═══██╗██╔════╝" -ForegroundColor $Colors.Accent
    Write-Host "  ██████╔╝█████╗  ███████╗   ██║   █████╗  ██████╔╝██║   ██║███████╗" -ForegroundColor $Colors.Accent
    Write-Host "  ██╔══██╗██╔══╝  ╚════██║   ██║   ██╔══╝  ██╔══██╗██║   ██║╚════██║" -ForegroundColor $Colors.Accent
    Write-Host "  ██████╔╝███████╗███████║   ██║   ███████╗██║  ██║╚██████╔╝███████║" -ForegroundColor $Colors.Accent
    Write-Host "  ╚═════╝ ╚══════╝╚══════╝   ══╝   ╚══════╝╚═╝  ╚═╝ ╚═════╝ ╚══════╝" -ForegroundColor $Colors.Accent
    Write-Host "                         BLOCK PROBLEM 3D LAUNCHER v1.0.0" -ForegroundColor $Colors.Info
    Write-Host ""
}

function Check-Prerequisites {
    Write-Log "Vérification des prérequis..." -Level 'Info'
    
    # Vérifier Node.js
    $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
    if ($null -eq $nodeCommand) {
        Write-Log "ERREUR: Node.js non trouvé. Installez Node.js depuis https://nodejs.org" -Level 'Error' -Color $Colors.Error
        return $false
    }
    $nodeVersion = & $nodeCommand.Source --version
    Write-Log "Node.js: $nodeVersion" -Level 'Success'
    
    # Vérifier npm
    $npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if ($null -eq $npmCommand) {
        Write-Log "ERREUR: npm non trouvé." -Level 'Error' -Color $Colors.Error
        return $false
    }
    $npmVersion = & $npmCommand.Source --version
    Write-Log "npm: $npmVersion" -Level 'Success'
    
    # Vérifier package.json
    if (-not (Test-Path $PackageJson)) {
        Write-Log "ERREUR: package.json introuvable dans $ProjectRoot" -Level 'Error' -Color $Colors.Error
        return $false
    }
    Write-Log "Projet trouvé: $ProjectRoot" -Level 'Success'
    
    return $true
}

function Install-Dependencies {
    Write-Log "Installation des dépendances..." -Level 'Info'
    $nodeModules = Join-Path $ProjectRoot "node_modules"
    
    if (-not (Test-Path $nodeModules)) {
        Write-Log "Premier lancement: installation npm..." -Level 'Warning'
        try {
            & npm.cmd install --prefix $ProjectRoot
            Write-Log "Dépendances installées avec succès" -Level 'Success'
        }
        catch {
            Write-Log "ERREUR lors de l'installation: $_" -Level 'Error' -Color $Colors.Error
            return $false
        }
    }
    else {
        Write-Log "Dépendances déjà présentes" -Level 'Info'
    }
    return $true
}

function Start-DevServer {
    param(
        [string]$Port,
        [string]$HostName,
        [bool]$Production
    )
    
    if ($Production) {
        $script = 'build && preview'
        $args = "--port $Port --host ${HostName}"
    }
    else {
        $script = 'dev'
        $args = "--port $Port --host ${HostName}"
    }
    
    Write-Log "Démarrage du serveur Vite ($script)..." -Level 'Info'
    
    # Démarrer le processus en arrière-plan
    $processInfo = @{
        FilePath = "npm.cmd"
        Arguments = "run $script -- $args"
        WorkingDirectory = $ProjectRoot
        RedirectStandardOutput = $true
        RedirectStandardError = $true
        UseShellExecute = $false
        CreateNoWindow = $true
    }
    
    $global:ViteProcess = Start-Process @processInfo -PassThru
    
    if (-not $global:ViteProcess) {
        Write-Log "ERREUR: Impossible de démarrer le processus Vite" -Level 'Error' -Color $Colors.Error
        return $false
    }
    
    Write-Log "Processus Vite démarré (PID: $($global:ViteProcess.Id))" -Level 'Success'
    
    # Attendre que le serveur soit prêt
    Write-Log "Attente du serveur sur http://${HostName}:$Port..." -Level 'Info'
    $ready = $false
    $attempts = 0
    $maxAttempts = 60  # 30 secondes max
    
    while (-not $ready -and $attempts -lt $maxAttempts) {
        Start-Sleep -Milliseconds 500
        $attempts++
        
        try {
            $response = Invoke-WebRequest -Uri "http://${HostName}:$Port" -Method Head -TimeoutSec 2 -ErrorAction Stop
            if ($response.StatusCode -eq 200) {
                $ready = $true
            }
        }
        catch {
            # Serveur pas encore prêt
        }
    }
    
    if ($ready) {
        Write-Log "Serveur prêt sur http://${HostName}:$Port" -Level 'Success'
        return $true
    }
    else {
        Write-Log "ERREUR: Timeout - Le serveur n'a pas démarré à temps" -Level 'Error' -Color $Colors.Error
        Stop-ViteServer
        return $false
    }
}

function Stop-ViteServer {
    if ($global:ViteProcess -and -not $global:ViteProcess.HasExited) {
        Write-Log "Arrêt du serveur Vite (PID: $($global:ViteProcess.Id))..." -Level 'Warning'
        try {
            # Tuer l'arbre de processus (Vite + enfants)
            $children = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($global:ViteProcess.Id)"
            foreach ($child in $children) {
                Stop-Process -Id $child.ProcessId -Force -ErrorAction SilentlyContinue
            }
            Stop-Process -Id $global:ViteProcess.Id -Force -ErrorAction SilentlyContinue
            Write-Log "Serveur arrêté" -Level 'Success'
        }
        catch {
            Write-Log "Erreur lors de l'arrêt: $_" -Level 'Error' -Color $Colors.Error
        }
    }
}

function Open-Browser {
    param(
        [string]$Url,
        [bool]$NoBrowser
    )
    
    if ($NoBrowser) {
        Write-Log "Ouverture navigateur désactivée (--NoBrowser)" -Level 'Info'
        return
    }
    
    Write-Log "Ouverture du navigateur: $Url" -Level 'Info'
    try {
        Start-Process $Url
        Write-Log "Navigateur ouvert" -Level 'Success'
    }
    catch {
        Write-Log "Impossible d'ouvrir le navigateur automatiquement. Ouvrez manuellement: $Url" -Level 'Warning'
    }
}

function Wait-ForExit {
    Write-Log "Appuyez sur Ctrl+C pour arrêter le serveur et quitter" -Level 'Info'
    Write-Log "" -Level 'Info'
    
    try {
        while ($global:ViteProcess -and -not $global:ViteProcess.HasExited) {
            Start-Sleep -Seconds 1
        }
    }
    catch {
        # Ctrl+C détecté
    }
    finally {
        Stop-ViteServer
        Write-Log "Au revoir !" -Level 'Info'
    }
}

# ============================================================================
# MAIN
# ============================================================================

Write-Banner

# Afficher l'aide si demandée
if ($Help) {
    Show-Help
    exit 0
}

# Gestion Ctrl+C
try {
    [Console]::CancelKeyPress.Add({
        param($sender, $e)
        Write-Host ""
        Write-Log "Interruption demandée..." -Level 'Warning'
        $e.Cancel = $true
        Stop-ViteServer
        exit 0
    })
}
catch {
    # Certains hôtes non interactifs n'exposent pas cet événement.
}

# Vérifications
if (-not (Check-Prerequisites)) {
    if (-not [Console]::IsInputRedirected) {
        Read-Host "Appuyez sur Entrée pour quitter"
    }
    exit 1
}

# Installation
if (-not (Install-Dependencies)) {
    if (-not [Console]::IsInputRedirected) {
        Read-Host "Appuyez sur Entrée pour quitter"
    }
    exit 1
}

# Construire l'URL
$url = "http://${HostName}:$Port"
if ($Production) {
    $url += "/"
}

# Démarrer le serveur
if (-not (Start-DevServer -Port $Port -HostName $HostName -Production $Production)) {
    if (-not [Console]::IsInputRedirected) {
        Read-Host "Appuyez sur Entrée pour quitter"
    }
    exit 1
}

# Ouvrir le navigateur
Open-Browser -Url $url -NoBrowser $NoBrowser

# Attendre la fin
Wait-ForExit