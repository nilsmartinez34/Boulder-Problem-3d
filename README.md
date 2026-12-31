# Block Problem 3D

Prototype de jeu d’escalade de bloc 3D pour le navigateur, construit avec **Three.js, TypeScript, Vite et Web Workers**. Le projet contient une scène PBR navigable, un grimpeur IK à quatre membres, une physique de stabilité/énergie/zip et un route setter avec validation automatique.

## Démarrage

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

## Contrôles

- **Klik / tap + glisser** : sélectionner une prise ou un membre du rig, puis placer le membre.
- Les boutons **Main G/D** et **Pied G/D** fixent le membre actif ; cliquer directement sur le rig le sélectionne aussi.
- **Lecture** : orbite, zoom et panoramique, vecteurs de traction, repères départ/top.
- **Drapeau / Adhérence** : avec un pied actif, appliquer la technique ou la choisir avant de déposer le pied sur le mur.
- **Drop-knee / Bassin** : rapprocher le CoM du mur et modifier la posture.
- **Match** : mettre les deux mains sur la même prise avec une pénalité d’encombrement.
- **Checkpoint / Restaurer** : sauvegarde locale en mode Libre.
- **Route setter** : édition des prises et volumes, matrices TRS, import/export JSON et validation dans un worker.

Les trois blocs de démonstration sont accessibles depuis le sélecteur **Bloc** : compétition courte, psicobloc long et **Spraywall coloré** pour tester le rendu 3D. Le mode **Compétition** ajoute un chrono de 60 secondes, des essais et un meilleur temps local.

## Architecture

| Dossier | Contenu |
| --- | --- |
| `src/domain/` | Contrats TypeScript, blocs de démo et matrices 4x4 TRS. |
| `src/core/` | Mathématiques, CoM/appuis, énergie, zip, techniques, IK et validateur. |
| `src/game/` | Scène Three.js, rig IK, pointer input, HUD, audio, storage et route setter. |
| `src/workers/` | Validation asynchrone du bloc. |
| `docs/` | Architecture, plan d’implémentation, schéma JSON, exemple et plan de polish. |

Le domaine de jeu ne dépend pas de Three.js. La physique réutilise l’enveloppe d’appuis et des objets scratch pendant la boucle ; les allocations d’édition et de validation restent hors du `requestAnimationFrame` applicatif.

## Format de bloc

Le schéma machine-readable est [`docs/block.schema.json`](docs/block.schema.json), avec une explication dans [`docs/BLOCK_SCHEMA.md`](docs/BLOCK_SCHEMA.md). Chaque prise contient :

- une position, une rotation Euler et une échelle, qui compose sa matrice **T * R * S** ;
- un type, une profondeur en millimètres et un vecteur de traction ;
- qualité, friction, facteur de repos et usure de magnésie ;
- des tags pour le départ, le top, les mains, les pieds et les repos.

Le route setter sauvegarde dans `localStorage`, exporte un JSON téléchargeable et importe un fichier `.json`. La validation contrôle le départ à quatre appuis, le top, la connectivité par portée anatomique, les paramètres et une estimation d’énergie. Fermer l’atelier relance automatiquement cette validation.

## Vérifications

Les tests Vitest couvrent les matrices, les distances signées aux appuis, l’IK deux os, l’énergie, le placement, la fenêtre zip/chute, le rig 3D et la validation des blocs.

- `npm run test:physics` : tests du moteur gameplay et de la physique.
- `npm run test:graphics` : palette, instancing des prises et rig Three.js.
- `npm run test:browser` : smoke test Playwright du canvas WebGL et du spraywall.

Le build de production compile aussi le worker de validation. La CI exécute ces vérifications, y compris le test navigateur.

## Limites du prototype

La physique est un modèle de gameplay lisible, pas un solveur de contacts certifié. La chute est contrôlée plutôt qu’un ragdoll rigide complet. Les particules, l’usure et le classement local sont des bases extensibles ; le rendu vise un WebGL2 moderne avec DPR plafonné à 2.
