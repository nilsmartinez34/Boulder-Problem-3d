# Architecture — Boulder Problem 3D

## Vision

Un prototype de jeu de bloc 3D dans le navigateur, avec une lecture du mur avant l’effort, quatre membres pilotables au pointeur, une physique de stabilité lisible, un route setter validé et un rendu PBR enrichi par textures procédurales et SSAO. Le domaine de jeu est indépendant de Three.js afin de pouvoir le tester et le faire valider dans un Web Worker.

## Repère et unités

- Unités métier : mètres, secondes et unités de force simulées de manière arbitraire.
- Le mur est dans le plan **XY**, à `z = 0` ; `z` positif sort du mur.
- `y` est vertical. Les rotations des prises sont des angles d’Euler en radians.
- La matrice 4x4 d’une prise est composée en **T * R * S**, en ordre column-major pour Three.js. `depthMm` décrit l’encastrement/profondeur physique et ne remplace pas l’échelle.

## Modules

| Module | Responsabilité |
| --- | --- |
| `src/main.ts` | Orchestration de l’application, modes, boucle `requestAnimationFrame` et worker de validation. |
| `src/domain/types.ts` | Contrats du bloc, des prises, des volumes, de l’état du grimpeur et des rapports. |
| `src/domain/block.ts` | Blocs de démonstration comp, psicobloc et spraywall, fabriques de prises. |
| `src/domain/matrix.ts` | Composition TRS en matrice 4x4 column-major. |
| `src/core/math.ts` | Vecteurs, polygone d’appuis, distance signée au CoM et utilitaires. |
| `src/core/physics.ts` | Énergie, repos, risque de glissade, hystérésis, fenêtre zip et placement. |
| `src/core/freePose.ts` | Posture libre en l’air, portée anatomique des membres et déplacement du buste avec ses membres. |
| `src/core/techniques.ts` | Drapeau, adhérence, rotation de bassin, drop-knee et match. |
| `src/core/ik.ts` | IK deux os pour les quatre membres. |
| `src/core/validator.ts` | Départ, top, graphe de connectivité, paramètres et estimation de faisabilité. |
| `src/game/scene.ts` | Renderer PBR, post-traitement SSAO, mur, prises instanciées, volumes, éclairage et lecture. |
| `src/game/proceduralTextures.ts` | Génération des maps de couleur, normale et rugosité à partir de bruit procédural. |
| `src/game/rig.ts` | Silhouette capsule du grimpeur, zones de buste pickables et solveur IK visuel. |
| `src/game/input.ts` | Raycast, picking, drag tactile/souris des membres et du buste, orbite caméra et posture libre. |
| `src/game/hud.ts` | Énergie, zip, techniques, modes, route setter et rapports. |
| `src/game/routeSetter.ts` | Éditeur des prises/volumes, import/export et affichage de validation. |
| `src/game/storage.ts` | Bloc local, checkpoint, meilleurs temps et validation structurelle du JSON. |
| `src/game/audio.ts` | Sons Web Audio pour glissade, réussite et chute. |
| `src/game/palette.ts` | Couleurs des familles de prises et palette du spraywall. |
| `src/workers/validation.worker.ts` | Validation hors thread principal. |
| `src/styles.css`, `index.html` | Interface, HUD, panneau de route setter et canvas. |

## Boucle de jeu

1. Le pointeur sélectionne un membre, une prise ou le buste par raycast.
2. Le drag projette le pointeur sur le mur, une prise candidate ou le plan du CoM pour le buste.
3. Au relâchement, la portée anatomique, le coût d’énergie et le type de prise sont vérifiés.
4. Les boutons Tirer/Pousser appliquent un effort directionnel avec le membre sélectionné.
5. `stepPhysics` met à jour le CoM, l’énergie et le risque de glissade avec hystérésis.
6. Si le CoM quitte l’enveloppe des appuis, la fenêtre zip s’ouvre. Une technique ou un nouveau placement peut la refermer.
7. À `slipProgress >= 1`, le grimpeur entre en chute ; en psicobloc, l’écran indique le plouf.

La boucle de rendu réutilise les objets scratch du solveur et ne crée pas de tableau dans `requestAnimationFrame`. Les allocations de validation et d’édition sont hors de cette boucle.

## Rendu

`BoulderScene` configure le renderer WebGL2, les ombres douces PCF, le tonemapping ACES, la sortie sRGB et le DPR plafonné à 2. Un environnement `RoomEnvironment` préfiltré fournit l’éclairage PBR sans ressource externe. Les textures procédurales sont régénérées à chaque changement de bloc et libérées lors du remplacement ou de la destruction de la scène. Le pipeline `EffectComposer` enchaîne `RenderPass`, `SSAOPass` et `OutputPass`.

Voir [`RENDERING.md`](./RENDERING.md) pour les paramètres et les limites.

## Modes

- **Grimpe** : physique d’escalade complète ; la caméra orbite en glissant une zone vide, sans interférer avec le drag d’un membre ou du buste.
- **Test physique** : mur, prises et marqueurs masqués ; le bonhomme reste en l’air. Les membres sont limités à leur portée anatomique et le buste déplace toute la posture, sans énergie, glissade ou chute.
- **Libre** : essais illimités, lecture libre et checkpoint local.
- **Compétition** : chrono de 60 secondes, essais et meilleur temps local.
- **Comp / psicobloc / spray** : trois géométries de démonstration avec des densités de prises, des palettes et des objectifs différents.

La sélection d’un membre ou du buste applique un emissif aux parties correspondantes du rig. En mode test, le glisser utilise un plan orienté selon la caméra et applique le delta du pointeur pour éviter les sauts de posture.

## Route setter

Le route setter permet d’ajouter/supprimer des prises et des volumes, d’éditer position, rotation, échelle, profondeur, qualité, friction, repos, vecteur de traction et tags. Le JSON est sauvegardé dans `localStorage`, exportable et importable. La validation utilise le worker et bloque le jeu si le départ, le top ou la connectivité est invalide.

## Persistance locale

`src/game/storage.ts` utilise trois clés `localStorage` :

- `boulder-problem:block` pour le dernier bloc sauvegardé ;
- `boulder-problem:checkpoint` pour l’état du grimpeur ;
- `boulder-problem:best-times` pour les meilleurs temps de compétition.

L’import JSON est validé structurellement avant remplacement du bloc courant.

## Vérifications

- Vitest couvre le domaine, les quatre membres et le buste, les mobilités libres, l’IK, les techniques, la physique de grimpe, le validateur, la palette et le rig Three.js (transformations et sélections visuelles).
- Playwright vérifie que le canvas Three.js du spraywall est visible, initialisé et sans erreur console.
- La CI exécute typecheck, tests, build et test navigateur ; Pages déploie le build de production.

## Limites assumées du prototype

La physique est un modèle de gameplay lisible, pas un solveur articulaire ou de contact temps réel certifié. Le ragdoll est représenté par une chute contrôlée. Le rendu ne comprend pas encore de ciel HDRI, de réflexions planaires, de lumière volumétrique ou de translucidité avancée.
