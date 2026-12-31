# Architecture — Boulder Problem 3D

## Vision

Un prototype de jeu de bloc 3D dans le navigateur, avec une lecture du mur avant l effort, quatre membres pilotables au pointeur, une physique de stabilité lisible et un route setter validé. Le domaine de jeu est indépendant de Three.js afin de pouvoir le tester et le faire valider dans un Web Worker.

## Repère et unités

- Unités métier : mètres, secondes, newtons simulés de manière arbitraire.
- Le mur est dans le plan **XY**, à `z = 0` ; `z` positif sort du mur.
- `y` est vertical. Les rotations des prises sont des angles d Euler en radians.
- La matrice 4x4 d une prise est composée en **T * R * S**, en ordre column-major pour Three.js. `depthMm` décrit l encastrement/profondeur physique et ne remplace pas l échelle.

## Modules

| Module | Responsabilité |
| --- | --- |
| `src/domain/types.ts` | Contrats du bloc, des prises, des volumes et de l état du grimpeur. |
| `src/domain/block.ts` | Blocs de démonstration comp et psicobloc, fabriques de prises. |
| `src/domain/matrix.ts` | Composition TRS en matrice 4x4 column-major. |
| `src/core/math.ts` | Vecteurs, polygone d appuis, distance signée au CoM. |
| `src/core/physics.ts` | Énergie, repos, risque de glissade, hystérésis et fenêtre zip. |
| `src/core/techniques.ts` | Drapeau, adhérence, rotation de bassin, drop-knee et match. |
| `src/core/ik.ts` | IK deux os pour les quatre membres. |
| `src/core/validator.ts` | Départ, top, graphe de connectivité et estimation de faisabilité. |
| `src/game/scene.ts` | Renderer PBR, mur résine, prises instanciées, volumes, éclairage et lecture. |
| `src/game/rig.ts` | Silhouette du grimpeur et solveur IK visuel. |
| `src/game/input.ts` | Raycast, picking, drag tactile et placement des membres. |
| `src/game/hud.ts` | Énergie, zip, techniques, modes, route setter et rapports. |
| `src/workers/validation.worker.ts` | Validation hors thread principal. |

## Boucle de jeu

1. Le pointeur sélectionne un membre ou une prise par raycast.
2. Le drag projette le pointeur sur le mur ou sur une prise candidate.
3. Au relâchement, la portée anatomique, le coût d énergie et le type de prise sont vérifiés.
4. `stepPhysics` met à jour le CoM, l énergie et le risque de glissade avec hystérésis.
5. Si le CoM quitte l enveloppe des appuis, la fenêtre zip s ouvre. Une technique ou un nouveau placement peut la refermer.
6. À `slipProgress >= 1`, le grimpeur entre en chute ; en psicobloc, l écran indique le plouf.

La boucle de rendu réutilise les objets scratch du solveur et ne crée pas de tableau dans `requestAnimationFrame`. Les allocations de validation et d édition sont hors de cette boucle.

## Modes

- **Libre** : essais illimités, lecture libre et checkpoint local.
- **Compétition** : chrono, essais limités et meilleur temps local.
- **Comp / psicobloc** : deux géométries de démonstration avec des densités de prises et des objectifs différents.

## Route setter

Le route setter permet d ajouter/supprimer des prises et des volumes, d éditer position, rotation, échelle, profondeur, qualité, friction, repos, vecteur de traction et tags. Le JSON est sauvegardé dans `localStorage`, exportable et importable. La validation utilise le worker et bloque la publication si le départ, le top ou la connectivité est invalide.

## Limites assumées du prototype

La physique est un modèle de gameplay lisible, pas un solveur articulaire ou de contact temps réel certifié. Le ragdoll est représenté par une chute contrôlée ; une version ultérieure pourra utiliser un solveur rigide dédié.
