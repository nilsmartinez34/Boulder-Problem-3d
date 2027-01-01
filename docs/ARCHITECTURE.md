# Architecture — Boulder Problem 3D

## Vision

Un prototype de jeu de bloc 3D photoréaliste dans le navigateur, avec une lecture du mur avant l’effort, quatre membres pilotables au pointeur via input fluide 120Hz, un grimpeur articulé 60 os (IK spring-damper), une physique de stabilité lisible (énergie/zip/glissade), un route setter validé en worker, et un rendu photoréaliste HDRI/IBL avec post-traitement avancé (SSR, SSAO, Volumetric, Bloom, Chromatic Aberration, DOF, Film Grain). Le domaine de jeu est indépendant de Three.js pour testabilité en Web Worker.

## Repère et unités

- Unités métier : mètres, secondes, unités de force arbitraires.
- Mur dans plan **XY** (`z = 0`), `z` positif sort du mur, `y` vertical.
- Rotations prises : angles d’Euler (radians).
- Matrice 4x4 prise : **T * R * S** column-major (Three.js). `depthMm` = profondeur physique (mm), distincte de l’échelle.

## Modules

| Module | Responsabilité |
| --- | --- |
| `src/main.ts` | Point d’entrée : instancie `GameController`, lance boucle `requestAnimationFrame`, nettoyage `beforeunload`. |
| `src/app/game-controller.ts` | Orchestrateur principal : état session (bloc, grimpeur, essai, chrono, modes), boucle animation 120Hz fixe + interpolation, binding home screen (mode/difficulté/bloc), toggles (physics/read/route), checkTop, reset, dispose. |
| `src/app/validation-controller.ts` | Encapsule Web Worker validation : envoi bloc, réception rapport, état pending, terminaison. |
| `src/domain/types.ts` | Contrats purs TS : `Vec3`, `LimbId`, `BodySelection`, `BlockStyle`, `GameMode`, `HoldType`, `HoldDefinition`, `VolumeDefinition`, `WallDefinition`, `BoulderDefinition`, `ClimberState`, `PhysicsFrame`, `TechniqueId`, `ForceDirection`, `ActionResult`, `ValidationReport`. |
| `src/domain/block.ts` | Blocs progressifs (5 niveaux × 3 styles = 15 blocs), génération procédurale déterministe par seed, `createDemoBlock`, `createProgressiveBlock`, `getAllProgressiveBlocks`, `getDifficultyConfig`. |
| `src/domain/matrix.ts` | `composeTRS` : TRS → Matrix4Array column-major (quaternion → matrice). |
| `src/core/math.ts` | Utilitaires vectoriels purs : `vec3`, `lerp`, `clamp`, `convexHull`, `pointInPolygon`, `signedSupportDistance`, `reachRatio`, `distanceVec3`, `lengthVec3`, `normalizeVec3`, `scaleVec3`, `dotVec3`, `addVec3`, `subVec3`, `copyVec3`. |
| `src/core/physics.ts` | Moteur gameplay : `createClimberState`, `placeLimb`, `releaseLimb`, `moveLimbToPoint`, `moveClimberBody`, `applyLimbForce`, `applyTechnique`, `stepPhysics` (énergie, slipRisk, zipWindow, fall), `rebuildSupportHull`, `limbRoot`, `limbReach`, `isTopCompleted`. |
| `src/core/freePose.ts` | Mode Test Physique : `createFreePoseState`, `moveFreeLimb`, `moveFreeBody` (pas d’énergie/glissade/chute). |
| `src/core/techniques.ts` | `applyTechnique` : flag, smear, dropKnee, hipRotation, match (modifient CoM, slipRisk, énergie). |
| `src/core/ik.ts` | `solveTwoBoneIK` : analytique 2 os (loi des cosinus), hint pliage, contraintes articulaires optionnelles. |
| `src/core/validator.ts` | `validateBlock` (worker) : départ (4 appuis distincts), top, stabilité départ, connectivité graphe (BFS portée), prises isolées, maxReachRatio, énergie estimée, hors mur, paramètres invalides → `ValidationReport` (score 0-100). |
| `src/game/scene.ts` | `BoulderScene` : renderer WebGL2 (AA, PCFSoftShadowMap, ACESFilmicToneMapping, sRGB, DPR≤2), HDRI/IBL (PMREMGenerator + Poly Haven HDRI), SSRPass, SSAOPass, VolumetricLightPass, UnrealBloomPass, ChromaticAberrationPass, DOFPass, FilmGrainPass, VignettePass, OutputPass. Mur/trous/rails/sol/instancedMesh prises/bases/volumes/marqueurs/directions, rig, marqueurs drag/CoM, splash psicobloc, resize, dispose. |
| `src/game/proceduralTextures.ts` | FBM + value noise → `ProceduralTextureSet` (map/normalMap/roughnessMap, DataTexture, RepeatWrapping 4×4). `createProceduralTextureSet`, `createHoldTextureSet`, `createWallTextureSet`. |
| `src/game/character.ts` | `RealisticCharacter` (skinned mesh 60 os) : squelette 60 os (mains 15 phalanges, pieds, colonne, tête), `MeshPhysicalMaterial` (transmission, clearcoat, sheen), `SmoothIKSolver` (spring-damper 120Hz, FABRIK-like, limites articulaires), pickables invisibles, `update(state, dt, alpha)` interpolation. |
| `src/game/smoothInput.ts` | `SmoothClimbingInput` : spring-damper 120Hz sur drag (membres/buste), prédiction pointeur (historique 8 frames), réconciliation, double-clic relâchement, `tick(dt)` pour avancer springs. |
| `src/game/input.ts` | `ClimbingInput` (legacy, conservé pour compat) : pointer events, pick/hold/wall/body/free point, drag state. |
| `src/game/hud.ts` | `Hud` : barres énergie/glissade/zip, sélection membre/torse, techniques, effort, stats session, toast, overlay chute, mode badges, version badge. |
| `src/game/routeSetter.ts` | `RouteSetterController` : UI édition (liste, éditeur prise/volume, rapport validation), add/delete hold/volume, import/export/save/validate, callbacks vers GameController. |
| `src/game/storage.ts` | `localStorage` v2 : `saveBlockLocal`, `loadBlockLocal`, `saveCheckpoint` (avec blockId), `loadCheckpoint`, `exportBlock`, `readBlockFile`, `saveBestTime` (competition only), `bestTime`. Versioning enveloppe `{storageVersion, payload}`. |
| `src/game/audio.ts` | `GameAudio` : Web Audio API (oscillateur + gain enveloppe), `slip` (180Hz), `success` (520→780Hz), `fall` (90Hz), `unlock()` sur interaction. |
| `src/game/palette.ts` | `holdColors` par type, `sprayColors` (8 couleurs), `holdColorHex(style, hold, index)`. |
| `src/game/environment.ts` | `setupHDRIEnvironment` (Poly Haven HDRI → PMREM), `createClimbingGymEnvironment` (tatami, murs périphériques, poutres, spots, crashpads, seaux, bancs, public, néons). |
| `src/game/postProcess.ts` | `PostProcessPipeline` : composer complet (Render→SSR→SSAO→Volumetric→Bloom→ChromaticAberration→Vignette→FilmGrain→DOF→Output), presets (Performance/Balanced/Cinematic/Ultra), contrôle dynamique (chromaticAberration/slipRisk, vignette/slipRisk, bloom, focusDistance). |
| `src/workers/validation.worker.ts` | Worker ES module : `postMessage(block)` → `validateBlock` → `postMessage(ValidationReport)`. |
| `src/styles.css`, `index.html` | UI complète : home screen (mode/difficulté/bloc carousel), settings modal (5 onglets), topbar, HUD dock, read panel, route panel, version badge+modal, toast, fall overlay, help bar. |

## Boucle de jeu (120Hz fixe + interpolation)

1. `requestAnimationFrame` → delta clampé [0, 50ms] → accumulateur 120Hz (8.33ms).
2. Si playing (pas read/route) et pas physicsMode :
   - Incrément `elapsed` (compétition)
   - `stepPhysics(state, block, dt, frame)` → énergie, slipRisk, zipWindow, fall
   - Events : `slip` (audio toast), `fall` (audio splash overlay), timeout 60s (compétition)
3. `scene.update(state, frame, dt)` → rig.update (IK 120Hz + interpolation alpha), camera follow (physics), splash particles.
4. `scene.render()` → composer.render().
5. `hud.update(frame, block, selectedPart, attempt, elapsed)`.

Allocations zéro dans la boucle (objets scratch `PhysicsFrame`, `Vec3` réutilisés). Validation/édition hors boucle.

## Rendu photoréaliste

- **Renderer** : WebGL2, AA, PCFSoftShadowMap 2048² (key light), ACESFilmicToneMapping (exposure 1.16), sRGB, DPR ≤ 2.
- **HDRI/IBL** : Poly Haven (climbing_gym, warehouse, studio, outdoor, nightclub) → PMREMGenerator → `scene.environment` + `scene.background`.
- **SSR** : `SSRPass` (temporal, selects réflexifs, maxDistance/thickness/opacity).
- **SSAO** : `SSAOPass` (kernelRadius 8-16, min/max distance).
- **Volumetric** : `VolumetricLightPass` (key light, density/weight/decay).
- **Bloom** : `UnrealBloomPass` (strength/radius/threshold).
- **Chromatic Aberration** : `ShaderPass` dynamique (offset selon `slipRisk`).
- **DOF** : `ShaderPass` bokeh hexagonal (focusDistance/focusRange/aperture).
- **Film Grain** : `ShaderPass` animé (time uniform).
- **Vignette** : `ShaderPass` dynamique (intensity selon `slipRisk`).
- **OutputPass** : tonemapping final.
- **Presets** : Performance / Balanced / Cinematic / Ultra (auto ou manuel).
- **Personnage** : `SkinnedMesh` 60 os, `MeshPhysicalMaterial` (transmission 0.02, thickness 0.04, clearcoat 0.1, sheen), IK spring-damper 120Hz.
- **Environnement** : Salle complète (tatami, murs périphériques, poutres IPN, spots, crashpads, seaux magnésie, bancs, public low-poly, néons), HDRI background.

## Blocs progressifs (5 niveaux × 3 styles)

| Niveau | Grade | Hauteur | Dévers | Prises | Types | Repos | Volumes |
|--------|-------|---------|--------|--------|-------|-------|---------|
| 1 Initiation | 4C | 4m | 0.10 | 12 | bac, plat, volume | 40% | - |
| 2 Débutant | 5A | 4.5m | 0.15 | 16 | + reglette | 30% | - |
| 3 Intermédiaire | 5C | 5m | 0.25 | 20 | + arquée, bidoigt, inversée | 20% | dièdre |
| 4 Avancé | 6B | 5.5m | 0.35 | 24 | + compression | 15% | dièdre + arête |
| 5 Expert | 7A | 6m | 0.45 | 28 | micro-prises | 10% | dièdre + arête |

Génération procédurale déterministe par seed (reproductible). Carrousel accueil : 3 styles × 5 niveaux = 15 blocs.

## Modes de jeu

| Mode | Description | Physique | Chrono | Checkpoint |
|------|-------------|----------|--------|------------|
| **Libre** | Exploration, checkpoints | Complète | Non | Oui |
| **Compétition** | Chrono 60s, meilleur temps | Complète | 60s | Non |
| **Entraînement** | Physique seule, sans énergie/chute | Test (freePose) | Non | Non |
| **Lecture** | Orbite, zoom, vecteurs traction | Aucune | Non | Non |

## Route setter

UI : liste sélectionnable, éditeur prise (type, label, TRS, physique, tags), éditeur volume (kind, TRS), rapport validation, boutons add/delete/save/export/import/validate. Callbacks vers `GameController` : `getBlock`, `onChange`, `onReplace`, `onValidate`, `onMessage`, `onClose`.

## Persistance locale (v2)

`localStorage` avec enveloppe versionnée `{storageVersion: 2, payload}` :
- `boulder-problem:block` : bloc courant (format brut, rétrocompat)
- `boulder-problem:checkpoint` : `{state, blockId}` (rejet si blockId mismatch)
- `boulder-problem:best-times` : `{blockId: seconds}` (competition only)

Import JSON : validation structurelle stricte (`isBoulderDefinition`) avant remplacement.

## Vérifications

- **Vitest** : `test` (tous), `test:physics` (core/freePose/climber), `test:graphics` (palette/instancing/rig), `test:browser` (Playwright canvas/spraywall).
- **CI** : `typecheck` → `test` → `build` → `test:browser` (GitHub Actions).
- **Deploy Pages** : build production → GitHub Pages (push sur `main`).

## Launcher natif (Windows)

`launcher/build.bat` → `BlockProblem3D.exe` (PS2EXE, nécessite .NET 6.0+ SDK). Lance Vite, health check HTTP, ouvre navigateur, gère Ctrl+C (tue Vite + enfants). Voir `launcher/README.md`.

## Limites du prototype

Physique : modèle gameplay lisible (pas solveur contacts certifié). Chute contrôlée (pas ragdoll). Particules/usure/classement : bases extensibles. Rendu : pas de réflexions planaires, pas de translucidité avancée. Cible WebGL2 moderne, DPR ≤ 2.
