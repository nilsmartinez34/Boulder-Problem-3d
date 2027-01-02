# Architecture

## Repère

Mètres et secondes. Le mur est dans le plan XY (`z = 0`), `z` positif sort du mur, `y` est vertical. Les rotations sont des angles d’Euler en radians. La matrice d’une prise est composée en T × R × S.

## Modules utilisés par le jeu

| Module | Rôle |
| --- | --- |
| `src/main.ts` | Point d’entrée, instancie `GameController`. |
| `src/app/game-controller.ts` | Session, modes, écran d’accueil, boucle d’animation. |
| `src/app/validation-controller.ts` | Dialogue avec le worker de validation. |
| `src/domain/` | Types, blocs de démonstration et générés, matrices. Sans Three.js. |
| `src/core/` | Vecteurs, physique, posture libre, techniques, IK, validateur. |
| `src/game/scene.ts` | Rendu, mur, prises, caméra, picking. |
| `src/game/climber/` | Grimpeur : squelette à degrés de liberté bornés, cinématique inverse, maillage skinné. |
| `src/game/input.ts` | Souris et tactile. |
| `src/game/hud.ts`, `routeSetter.ts` | Interface. |
| `src/game/storage.ts`, `audio.ts`, `palette.ts`, `proceduralTextures.ts` | Sauvegarde, sons, couleurs, textures. |
| `src/workers/validation.worker.ts` | Validation hors du thread principal. |

## Modules non branchés

`character.ts`, `rig.ts` (ancien grimpeur, remplacé par `climber/`), `environment.ts`, `postProcess.ts` et `smoothInput.ts` ne sont importés que par les tests. Voir `todo.md` pour la décision à prendre.

## Boucle

À chaque image, le temps écoulé est borné à 50 ms. Hors Lecture, Route setter et posture libre, `stepPhysics` met à jour l’énergie, la glissade et la chute. La scène est ensuite rendue et l’interface actualisée.

## Modes

| Mode | Physique | Chrono |
| --- | --- | --- |
| Libre | oui | non |
| Compétition | oui | 60 s |
| Entraînement (posture libre) | non | non |
| Lecture | en pause | en pause |

## Vérifications

La CI lance les types, les tests Vitest, le build et les tests Playwright. Un push sur `main` déploie aussi le site sur GitHub Pages.
