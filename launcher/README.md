# Block Problem 3D - Launcher

## Structure

```
launcher/
├── launch.ps1      # Script PowerShell principal
├── build.ps1       # Script de compilation PowerShell
├── build.bat       # Script de compilation Batch (plus simple)
└── README.md       # Ce fichier
```

## Compilation

### Option 1: Via Batch (recommandé)
```cmd
cd launcher
build.bat
```

### Option 2: Via PowerShell
```powershell
cd launcher
.\build.ps1
```

### Option 3: Manuellement
```powershell
# Installer PS2EXE si nécessaire
Install-Module -Name ps2exe -Force -Scope CurrentUser

# Compiler
& "$env:ProgramFiles\WindowsPowerShell\Modules\ps2exe\ps2exe.ps1" `
    -inputFile "launch.ps1" `
    -outputFile "..\BlockProblem3D.exe" `
    -title "Block Problem 3D" `
    -description "Simulateur d'escalade de bloc photoréaliste" `
    -version "1.0.0.0" `
    -requireAdmin `
    -noConsole `
    -runtime "net6.0"
```

## Résultat

L'exécutable `BlockProblem3D.exe` est créé à la racine du projet (à côté de `index.html`).

La version est lue automatiquement depuis `package.json`. La date de build et le commit git sont injectés à la compilation.

## Utilisation

```cmd
# Développement (serveur Vite + navigateur)
BlockProblem3D.exe

# Production (build + preview)
BlockProblem3D.exe -Production

# Sans ouvrir le navigateur
BlockProblem3D.exe -NoBrowser

# Port personnalisé
BlockProblem3D.exe -Port 3000

# Aide
BlockProblem3D.exe -Help
```

## Paramètres

| Paramètre | Description | Défaut |
|-----------|-------------|--------|
| `-Production` | Lance `npm run build && preview` au lieu de `dev` | `false` |
| `-NoBrowser` | N'ouvre pas le navigateur automatiquement | `false` |
| `-Port` | Port du serveur | `5173` |
| `-Host` | Host du serveur | `localhost` |
| `-Help` | Affiche l'aide et quitte | `false` |

## Fonctionnalités

- ✅ Vérifie Node.js et npm
- ✅ Installe les dépendances si `node_modules` absent
- ✅ Démarre le serveur Vite en arrière-plan
- ✅ Attend que le serveur soit prêt (health check)
- ✅ Ouvre le navigateur automatiquement
- ✅ Gestion propre de l'arrêt (Ctrl+C tue le processus Vite + enfants)
- ✅ Logs colorés avec timestamps
- ✅ Bannière ASCII au démarrage avec version, date de build, commit git
- ✅ Compilation en EXE standalone (pas de PS requis pour l'utilisateur final)
- ✅ Aide intégrée (`-Help`)
- ✅ Version lue depuis `package.json`
- ✅ Date de build et commit git injectés à la compilation

## Prérequis pour la compilation

- Windows 10/11
- PowerShell 5.1+
- **`.NET 6.0+ SDK`** (obligatoire - https://dotnet.microsoft.com/download)
- PS2EXE module (`Install-Module -Name ps2exe` - auto-installé par le script)

> **Important** : PS2EXE compile le script PowerShell en exécutable .NET natif. Cela nécessite le **SDK .NET 6.0+** (pas seulement le runtime) pour la compilation. L'exécutable final fonctionnera sur n'importe quelle machine avec .NET 6.0+ runtime.
- Git (optionnel, pour le commit hash)

## Prérequis pour l'exécution

- Node.js 22+
- npm
- Projet Block Problem 3D avec `package.json` valide

## Dépannage

### "PS2EXE non trouvé"
```powershell
Install-Module -Name ps2exe -Force -Scope CurrentUser
```
Si erreur de permission, lancer PowerShell en **Administrateur**.

### "Accès refusé" à la compilation
- Vérifier que l'antivirus ne bloque pas
- Lancer en Admin
- Ajouter exclusion pour le dossier du projet

### Le serveur ne démarre pas
- Vérifier que le port 5173 n'est pas utilisé
- Vérifier que `package.json` a les scripts `dev` et `build`
- Regarder les logs dans la console

### L'exe ne se lance pas
- Vérifier que .NET 6.0+ est installé
- `dotnet --version` doit afficher 6.x ou plus