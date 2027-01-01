# Rendu 3D photoréaliste

## Renderer

`src/game/scene.ts` configure un `WebGLRenderer` Three.js avec :

- WebGL2 et anti-aliasing ;
- `ACESFilmicToneMapping` avec exposition `1.16` ;
- sortie `SRGBColorSpace` ;
- DPR plafonné à `2` ;
- ombres douces `PCFSoftShadowMap` (2048², key light).

La scène utilise un fond HDRI (Poly Haven), `FogExp2` discret, `HemisphereLight`, lumière directionnelle key (ombre PCF 2048², frustum serré), lumière rim, lumière fill. HDRI (Poly Haven : climbing_gym, warehouse, studio, outdoor, nightclub) → `PMREMGenerator` → `scene.environment` + `scene.background` (IBL complet). Caméra `PerspectiveCamera` + `OrbitControls` (damping, min/max distance, max polar angle) en modes Grimpe/Lecture/Test Physique ; cadrage initial mur+grimpeur, recentrage bonhomme seul en mode test.

## Matériaux PBR photoréalistes

- **Mur/Sol** : `MeshStandardMaterial` + textures procédurales (couleur/normal/roughness), `RepeatWrapping` 4×4.
- **Prises** : `MeshPhysicalMaterial` + clearcoat (0.22), clearcoatRoughness (0.58), normalMap, roughnessMap, couleur par instance (`InstancedMesh.setColorAt`). Géométries variables par famille (bac, reglette, arquée, bidoigt, inversée, plat, volume, compression) via `holdShapeScale`.
- **Volumes** : `MeshStandardMaterial` semi-transparent (opacity 0.28, DoubleSide) + arêtes.
- **Grimpeur** : `SkinnedMesh` 60 os, `MeshPhysicalMaterial` (transmission 0.02, thickness 0.04, clearcoat 0.1, clearcoatRoughness 0.3, sheen 0.3, sheenColor, sheenRoughness). Squelette 60 os (mains 15 phalanges, pieds, colonne, tête), `MeshPhysicalMaterial` peau (transmission 0.02, thickness 0.04, clearcoat 0.1, clearcoatRoughness 0.3) / chemise (sheen 0.3) / pantalon (sheen 0.2).
- **InstancedMesh** : prises, bases, trous, inserts, volumes → performance.

## Textures procédurales

`src/game/proceduralTextures.ts` : FBM (5 octaves) + value noise (smoothstep) → `ProceduralTextureSet` (map/normalMap/roughnessMap, `DataTexture`, `RepeatWrapping` 4×4).

- `createProceduralTextureSet(size, seed, baseRoughness, bumpScale)` : map couleur (variation hauteur), normal map (différences finies + bumpScale), roughness map (baseRoughness modulée par hauteur).
- `createHoldTextureSet(seed=123)` : 128×128, baseRoughness 0.56, bumpScale 1.8.
- `createWallTextureSet(style)` : 256×256, seed/style (comp=126, psycho=84, spray=42), roughness (psycho=0.25, autres=0.82), bumpScale 2.5.
- Textures régénérées à `setBlock`, libérées à `dispose()`.

## Pipeline post-traitement complet

`src/game/postProcess.ts` → `PostProcessPipeline` : `EffectComposer` chaîne ordonnée :

1. **RenderPass** : rendu scène + caméra.
2. **SSRPass** : Screen Space Reflections (temporal, selects réflexifs, maxDistance/thickness/opacity, resolutionScale selon preset).
3. **SSAOPass** : kernelRadius 8-16, minDistance 0.001, maxDistance 0.1-0.5, ambientOnly=false.
4. **VolumetricLightPass** : key light, density/weight/decay, résolution selon preset.
5. **UnrealBloomPass** : strength/radius/threshold, résolution canvas.
6. **ChromaticAberrationPass** : `ShaderPass` dynamique (offset selon `slipRisk`, radial optionnel).
7. **VignettePass** : `ShaderPass` dynamique (intensity/smoothness/color selon `slipRisk`).
8. **FilmGrainPass** : `ShaderPass` animé (time uniform, intensity, grayscale option).
9. **DepthOfFieldPass** : `ShaderPass` bokeh hexagonal (focusDistance/focusRange/bokehScale/aperture).
10. **OutputPass** : tonemapping final ACES/sRGB.

**Presets qualité** (auto ou manuel) :
- **Performance** : SSR/SSAO/Volumetric/Bloom/Chromatic/DOF désactivés, vignette seule.
- **Balanced** : SSR désactivé, autres activés, résolutions moyennes.
- **Cinematic** : tous activés, résolutions hautes (SSAO 768, SSR 1.0, Volumetric 768).
- **Ultra** : tous activés, résolutions max (SSAO 1024, SSR 1.0, Volumetric 768, DOF activé).

**Contrôles dynamiques** (via `GameController` → `hud` → `postProcess`) :
- `setChromaticAberration(enabled, intensity)` : activé si `slipRisk > 0.5`.
- `setVignette(intensity)` : intensité selon `slipRisk`.
- `setBloom(strength, radius, threshold)` : effets spéciaux.
- `setFocusDistance(distance, range)` : DOF.

## Personnage (skinned mesh 60 os)

`src/game/character.ts` : `RealisticCharacter` (SkinnedMesh 60 os).
- Squelette : 60 os (racine, bassin, colonne 2, cou, tête, 2× clavicules, 2× bras 3 segments + 15 phalanges, 2× jambes 3 segments + orteils).
- Matériaux : `MeshPhysicalMaterial` peau (transmission 0.02, thickness 0.04, clearcoat 0.1, clearcoatRoughness 0.3) / chemise (sheen 0.3, sheenColor) / pantalon (sheen 0.2).
- `SmoothIKSolver` : spring-damper 120Hz (stiffness/damping/maxSpeed par membre), FABRIK-like forward/backward, limites articulaires (min/max rotation par os), relaxation pose repos (strength 1.5).
- Pickables : boîtes invisibles sur os principaux (mains, pieds, bassin, colonne, tête) pour raycast sélection.
- `update(state, dt, alpha)` : interpolation cibles IK (alpha), mise à jour os racine (bassin, épaules, hanches) depuis CoM + hipShift, solve IK 4 membres, relaxToRest, `skeleton.update()`.

## Pipeline complet (ordre)

`EffectComposer` → `RenderPass` → `SSRPass` → `SSAOPass` → `VolumetricLightPass` → `UnrealBloomPass` → `ChromaticAberrationPass` → `VignettePass` → `FilmGrainPass` → `DepthOfFieldPass` → `OutputPass`.

## Presets qualité

| Preset | SSR | SSAO | Volumetric | Bloom | Chromatic | Vignette | FilmGrain | DOF | SSAO Res | SSR Scale |
|--------|-----|------|------------|-------|-----------|----------|-----------|-----|----------|-----------|
| Performance | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ | - | - |
| Balanced | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | 512 | 0.75 |
| Cinematic | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 768 | 1.0 |
| Ultra | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 1024 | 1.0 |

## Personnage : IK spring-damper 120Hz

`smoothInput.ts` → `SmoothClimbingInput` : spring-damper sur drag (stiffness 60-100, damping 8-14, maxSpeed 8-12), prediction pointeur (historique 8 frames, vélocité moyenne), réconciliation (alpha 5/sec), double-clic relâchement (250ms), `tick(dt)` avance springs.

`character.ts` → `SmoothIKSolver` : spring-damper (stiffness 120-200, damping 12-20), FABRIK-like forward/backward reaching, clamp target distance (maxReach 0.98), limites articulaires (min/max Euler par os), relaxation pose repos (strength 1.5).

## Performance

- `InstancedMesh` : prises, bases, trous, inserts, volumes.
- Géométries/matériaux partagés.
- Ombres : mur + grimpeur seulement (key light 2048²).
- Boucle 120Hz fixe + interpolation alpha (accumulateur, max 5 sub-steps).
- Zéro allocation boucle : objets scratch (`PhysicsFrame`, `Vec3`, `THREE.Vector3` réutilisés).
- Validation/édition hors boucle (worker, édition UI).
- Textures procédurales : régénération `setBlock` seulement.
- `requestAnimationFrame` + accumulateur 120Hz (8.33ms) + interpolation alpha.

## Test du rendu

```bash
npm run dev
```
Sélectionner **Spraywall coloré** → orbiter/zoomer pour inspecter textures, ombres, SSR, SSAO, volumetric, bloom. **Test physique** (P) : bonhomme isolé, mobilités, surlignage.

```bash
npm run test:graphics
npx playwright install chromium
npm run test:browser
```

## Hors scope

Réflexions planaires, translucidité avancée, étalonnage couleur avancé, skybox HDRI dynamique, path tracing temps réel.
