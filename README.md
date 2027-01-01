# Block Problem 3D

Prototype de jeu d’escalade de bloc 3D pour le navigateur, construit avec **Three.js, TypeScript, Vite et Web Workers**. Le projet combine une scène PBR navigable, un grimpeur IK à quatre membres avec squelette articulé 60 os, une physique de stabilité/énergie/zip, un route setter avec validation automatique et un rendu photoréaliste par textures procédurales, HDRI, post-traitement avancé (SSR, SSAO, Volumetric, Bloom, Chromatic Aberration, DOF, Film Grain) et occlusion ambiante SSAO.

## Fonctionnalités

- **Grimpeur articulé réaliste** : squelette 60 os (mains détaillées avec phalanges, pieds, colonne vertébrale), IK spring-damper fluide 120Hz, matériaux PBR peau/tissu (transmission, clearcoat, sheen).
- **Input fluide 120Hz** : spring-damper sur drag, prédiction/réconciliation, pas de saccades, double-clic pour relâcher.
- **Physique de gameplay lisible** : enveloppe d’appuis convexe, énergie, repos, glissade avec hystérésis, fenêtre zip, chute contrôlée.
- **5 niveaux de difficulté progressifs** : Initiation (4C) → Débutant (5A) → Intermédiaire (5C) → Avancé (6B) → Expert (7A), génération procédurale déterministe par seed, dévers/types de prises/volumes/repos adaptés par niveau.
- **3 styles visuels** : Compétition, Psicobloc (traversée longue + eau), Spraywall (prises colorées), caroussel interactif sur l’accueil.
- **4 modes de jeu** : Libre (checkpoints, pas de chrono), Compétition (chrono 60s, meilleur temps), Entraînement (physique seule, sans énergie/chute), Lecture (orbite + vecteurs traction).
- **Entraînement (Training)** : mode physique pure, bonhomme en l’air, sans énergie/glissade/chute, pour tester les mobilités.
- **Input fluide** : spring-damper 120Hz sur drag, prédiction/réconciliation, double-clic pour relâcher, pas de saccades.
- **Techniques d’escalade** : drapeau, adhérence, drop-knee, rotation de bassin, match.
- **Physique lisible** : enveloppe d’appuis convexe, énergie, repos, glissade hystérésis, fenêtre zip, chute contrôlée.
- **Modes** : Libre (checkpoints), Compétition (chrono 60s, meilleur temps), Entraînement (physique seule), Lecture (orbite + vecteurs).
- **Route setter** : édition prises/volumes (TRS, physique, tags), import/export JSON, validation worker.
- **Persistance** : bloc local, checkpoint, meilleurs temps via `localStorage` (versionné v2).
- **Rendu photoréaliste** : HDRI (Poly Haven), IBL, SSR, SSAO, Volumetric Lighting, Bloom, Chromatic Aberration, DOF, Film Grain, presets qualité (Performance/Balanced/Cinematic/Ultra).
- **Salle d’escalade immersive** : tatami, murs périphériques, poutres, spots, crashpads, seaux magnésie, bancs, public.
- **Feedback sensoriel** : particules magnésie, audio spatial 3D + réverb, screen shake, chromatic aberration dynamique, vignette.
- **Route setter** : édition prises/volumes (TRS, physique, tags), import/export JSON, validation worker.
- **Persistance versionnée** : bloc local, checkpoint, meilleurs temps via `localStorage` (v2).
- **Launcher natif** : `BlockProblem3D.exe` (PS2EXE), vérifications Node/npm, health check, arrêt propre Ctrl+C.

## Démarrage

Prérequis : **Node.js 22** et npm.

```bash
npm install
npm run dev
```

Ouvrir l’URL locale affichée par Vite. Pour une version de production :

```bash
npm run typecheck
npm test
npm run build
npm run preview
```

Pour le smoke test navigateur local, installer d’abord Chromium :

```bash
npx playwright install chromium
npm run test:browser
```

### Launcher natif (Windows)

```cmd
cd launcher
build.bat
```

Produit `BlockProblem3D.exe` à la racine (nécessite .NET 6.0+ SDK). Lance le serveur Vite, ouvre le navigateur, gère l’arrêt propre.

## Contrôles

- **Souris/Tactile** : glisser sur prise/membre/buste pour placer, zone vide pour orbiter.
- **Clavier** : `1-4` sélection membre, `T` torse, `F/S` drapeau/adhérence, `D` drop-knee, `H` bassin, `M` match, `Espace` tirer/pousser, `R` reset, `C` checkpoint, `V` restaurer, `Tab` lecture, `P` test physique, `O` route setter.
- **Manette** : support gamepad avec vibration (optionnel).
- **UI** : panneau latéral (énergie, glissade, zip, sélection membre, techniques, effort, stats), barre supérieure (bloc, mode, lecture, test physique, route setter), overlay chute, toast, barre d’aide.

## Architecture

| Dossier | Contenu |
| --- | --- |
| `src/domain/` | Contrats TypeScript, blocs progressifs (5 niveaux), matrices 4x4 TRS. |
| `src/core/` | Mathématiques, CoM/appuis, énergie, zip, techniques, IK spring-damper, freePose, validateur. |
| `src/game/` | Scène Three.js (HDRI, SSR, SSAO, Volumetric, Bloom), textures procédurales, personnage skinné 60 os, input spring-damper 120Hz, HUD, audio spatial, storage, route setter. |
| `src/app/` | GameController (orchestration), ValidationController (worker). |
| `src/workers/` | Validation asynchrone du bloc. |
| `src/test/` | Tests Vitest (domaine, physique, rendu, blocs progressifs, input fluide, environnement, post-process). |
| `tests/` | Smoke test Playwright (canvas WebGL, spraywall). |
| `docs/` | Architecture, rendu, blocs progressifs, schémas, plan. |
| `.github/workflows/` | CI (typecheck, tests, build, navigateur), Deploy Pages. |
| `launcher/` | Scripts PS2EXE → `BlockProblem3D.exe` (nécessite .NET 6.0+ SDK). |

Le domaine de jeu ne dépend pas de Three.js. La physique réutilise l’enveloppe d’appuis et des objets scratch pendant la boucle ; les allocations d’édition et de validation restent hors du `requestAnimationFrame` applicatif. Boucle fixe 120Hz + interpolation pour fluidité parfaite.

## Rendu 3D photoréaliste

- **HDRI/IBL** : Poly Haven (climbing_gym, warehouse, studio, outdoor, nightclub), PMREMGenerator.
- **SSR** : Screen Space Reflections (temporal, résolution adaptative).
- **SSAO** : kernel 8-16, min/max distance adaptatifs.
- **Volumetric** : God rays sur key light, densité/poids/décroissance configurables.
- **Bloom** : UnrealBloomPass (strength/radius/threshold).
- **Chromatic Aberration** : dynamique selon slipRisk.
- **DOF** : bokeh hexagonal, focus distance/range.
- **Film Grain** : animé, intensité configurable.
- **Vignette** : dynamique selon slipRisk.
- **Presets** : Performance / Balanced / Cinematic / Ultra (auto-détection ou manuel).
- **Personnage** : SkinnedMesh 60 os, MeshPhysicalMaterial (transmission, clearcoat, sheen), IK spring-damper 120Hz.
- **Environnement** : Salle complète (tatami, murs, poutres, spots, crashpads, seaux, bancs, public), HDRI background.

Voir [`docs/RENDERING.md`](docs/RENDERING.md) et [`docs/REALISM_UPGRADE.md`](docs/REALISM_UPGRADE.md).

## Blocs progressifs (5 niveaux)

| Niveau | Grade | Hauteur | Dévers | Prises | Types | Repos | Volumes |
|--------|-------|---------|--------|--------|-------|-------|---------|
| 1 Initiation | 4C | 4m | 0.10 | 12 | bac, plat, volume | 40% | - |
| 2 Débutant | 5A | 4.5m | 0.15 | 16 | + reglette | 30% | - |
| 3 Intermédiaire | 5C | 5m | 0.25 | 20 | + arquée, bidoigt, inversée | 20% | dièdre |
| 4 Avancé | 6B | 5.5m | 0.35 | 24 | + compression | 15% | dièdre + arête |
| 5 Expert | 7A | 6m | 0.45 | 28 | micro-prises | 10% | dièdre + arête |

Génération procédurale déterministe par seed (reproductible). Carrousel interactif sur l’accueil avec 3 styles × 5 niveaux = 15 blocs.

## Format de bloc

Schéma [`docs/block.schema.json`](docs/block.schema.json), explication [`docs/BLOCK_SCHEMA.md`](docs/BLOCK_SCHEMA.md). Version `schemaVersion: 1`.

## Vérifications

- `npm run test` / `test:physics` / `test:graphics` / `test:browser`
- CI : typecheck → tests → build → navigateur
- Deploy Pages : build production → GitHub Pages

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) : modules, boucle, responsabilités.
- [`docs/RENDERING.md`](docs/RENDERING.md) : renderer, pipeline, shaders, presets.
- [`docs/BLOCK_SCHEMA.md`](docs/BLOCK_SCHEMA.md) : format JSON blocs.
- [`docs/BLOCKS_PROGRESSIVE.md`](docs/BLOCKS_PROGRESSIVE.md) : blocs progressifs détaillés.
- [`docs/REALISM_UPGRADE.md`](docs/REALISM_UPGRADE.md) : plan réalisme (branché/non branché).
- [`docs/REFACTOR_PLAN.md`](docs/REFACTOR_PLAN.md) : découpage game-controller.ts.

## Launcher natif (Windows)

```cmd
cd launcher
build.bat
```

Produit `BlockProblem3D.exe` (nécessite .NET 6.0+ SDK). Voir [`launcher/README.md`](launcher/README.md).

## Limites du prototype

Physique : modèle gameplay lisible (pas solveur contacts certifié). Chute contrôlée (pas ragdoll). Particules/usure/classement : bases extensibles. Rendu : pas de réflexions planaires, pas de translucidité avancée. Cible WebGL2 moderne, DPR ≤ 2.
