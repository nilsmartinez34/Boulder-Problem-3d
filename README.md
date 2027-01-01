# Block Problem 3D

Prototype de jeu d’escalade de bloc 3D pour le navigateur, construit avec **Three.js, TypeScript, Vite et Web Workers**. Le projet combine une scène PBR navigable, un grimpeur IK à quatre membres, une physique de stabilité/énergie/zip, un route setter avec validation automatique et un rendu amélioré par textures procédurales et occlusion ambiante SSAO.

## Fonctionnalités

- Placement des quatre membres par pointeur, avec portée anatomique et coût d’énergie.
- Drag-and-drop du buste pour déplacer le CoM sans dépasser la portée des appuis.
- Mode **Test physique** : bonhomme seul en l’air, membres et buste manipulables en 3D avec limites anatomiques, sans énergie ni chute.
- Caméra orbitale dans les modes grimpe et test, avec recentrage automatique sur le bonhomme en mode test.
- Surlignage du membre ou du buste sélectionné.
- Traction et poussée avec le membre sélectionné, modulées par la qualité de l’appui.
- Techniques d’escalade : drapeau, adhérence, drop-knee, rotation de bassin et match.
- Physics de gameplay lisible : enveloppe d’appuis, repos, glissade, fenêtre zip et chute contrôlée.
- Modes **Libre** et **Compétition**, chrono de 60 secondes, essais et meilleur temps local.
- Route setter pour éditer les prises et volumes, importer/exporter des blocs JSON et valider le résultat dans un worker.
- Sauvegarde locale du bloc, checkpoint et meilleurs temps via `localStorage`.
- Rendu Three.js avec ombres douces, textures procédurales, normal maps, rugosité variable et SSAO.
- Feedback visuel et audio : énergie, risque de glissade, marqueurs, splash psicobloc et sons Web Audio.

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

## Contrôles

- **Commandes sur téléphone** : panneau compact en bas de l’écran ; **Masquer** le retire complètement et **Commandes** le réaffiche.
- **Clic / tap + glisser sur une prise ou un membre** : placer le membre sur la cible.
- **Clic / tap + glisser le buste** : déplacer le CoM dans le plan du mur, avec une limite de portée et un coût d’énergie.
- **Tirer / Pousser** : appliquer un effort avec le membre actif ; les boutons **Main G/D** et **Pied G/D** le choisissent.
- Cliquer directement sur le rig sélectionne aussi un membre.
- **Caméra** : glissez une zone vide pour orbiter, molette pour zoomer et clic droit pour panoramique, en mode grimpe comme en mode test.
- **Test physique** : le bouton bascule sur un bonhomme seul ; glissez un membre ou le buste pour tester les mobilités, puis **Grimpe** pour retrouver votre essai.
- **Mode libre** : le bouton **Libre** de la barre supérieure active directement ce mode, aussi sur mobile où le sélecteur est masqué.
- **Sélection** : cliquez sur un membre ou sur **Buste** pour le surligner dans la scène.
- **Lecture** : orbite, zoom et panoramique via `OrbitControls`, vecteurs de traction et repères départ/top.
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
| `src/game/` | Scène Three.js, textures procédurales, rig IK, pointer input, HUD, audio, storage et route setter. |
| `src/workers/` | Validation asynchrone du bloc. |
| `src/test/` | Tests Vitest du domaine, de la physique et du rendu. |
| `tests/` | Smoke test Playwright du canvas WebGL et du spraywall. |
| `docs/` | Architecture, rendu, plan d’implémentation, schéma JSON et plan de polish. |
| `.github/workflows/` | CI de vérification et déploiement GitHub Pages. |

Le domaine de jeu ne dépend pas de Three.js. La physique réutilise l’enveloppe d’appuis et des objets scratch pendant la boucle ; les allocations d’édition et de validation restent hors du `requestAnimationFrame` applicatif.

## Rendu 3D

Le renderer utilise WebGL2, l’anti-aliasing, `ACESFilmicToneMapping`, la sortie sRGB et un DPR plafonné à 2. Le mur, le sol et les prises utilisent des matériaux PBR avec des textures générées procéduralement au chargement du bloc. Un environnement `RoomEnvironment` préfiltré améliore les reflets sans fichier externe. Le rig utilise des segments capsules, des mains et des chaussures distinctes. Les prises varient selon leur famille et le mur ajoute des joints de panneaux, des rails et des inserts discrets. Le pipeline `EffectComposer` ajoute un passage SSAO avant `OutputPass`.

Détails du pipeline, des textures et des performances : [`docs/RENDERING.md`](docs/RENDERING.md).

## Format de bloc

Le schéma machine-readable est [`docs/block.schema.json`](docs/block.schema.json), avec une explication dans [`docs/BLOCK_SCHEMA.md`](docs/BLOCK_SCHEMA.md). Chaque prise contient :

- une position, une rotation Euler et une échelle, qui compose sa matrice **T * R * S** ;
- un type, une profondeur en millimètres et un vecteur de traction ;
- qualité, friction, facteur de repos et usure de magnésie ;
- des tags pour le départ, le top, les mains, les pieds et les repos.

Le route setter sauvegarde dans `localStorage`, exporte un JSON téléchargeable et importe un fichier `.json`. La validation contrôle le départ à quatre appuis, le top, la connectivité par portée anatomique, les paramètres et une estimation d’énergie. Fermer l’atelier relance automatiquement cette validation.

Les clés de persistance locales sont `boulder-problem:block`, `boulder-problem:checkpoint` et `boulder-problem:best-times`.

## Vérifications

Les tests Vitest couvrent les matrices, les distances signées aux appuis, l’IK deux os, les quatre membres et le buste, les mobilités libres avec portée anatomique, l’énergie, les placements, les techniques, la fenêtre zip/chute, le rig 3D, les sélections visuelles, la palette et l’instancing des prises.

- `npm run test:physics` : bonhomme, mobilités, moteur gameplay et physique de grimpe.
- `npm run test:graphics` : palette, instancing des prises, transformations et surlignage du rig Three.js.
- `npm run test:browser` : smoke test Playwright du canvas WebGL et du spraywall.

Le build de production compile aussi le worker de validation. La CI exécute le typecheck, les tests Vitest, le build et le test navigateur. Le workflow Pages déploie le site sur GitHub Pages à chaque push sur `main`.

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) : modules, boucle de jeu et responsabilités.
- [`docs/RENDERING.md`](docs/RENDERING.md) : renderer, textures procédurales, SSAO et performances.
- [`docs/BLOCK_SCHEMA.md`](docs/BLOCK_SCHEMA.md) : format JSON des blocs.
- [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) : phases réalisées et prochaines itérations.
- [`docs/POLISH.md`](docs/POLISH.md) : rendu, feedback et performance.

## Limites du prototype

La physique est un modèle de gameplay lisible, pas un solveur de contacts certifié. La chute est contrôlée plutôt qu’un ragdoll rigide complet. Les particules, l’usure et le classement local sont des bases extensibles. Le rendu ne comprend pas encore de ciel HDRI, de réflexions planaires, de lumière volumétrique ou de translucidité avancée ; le rendu vise un WebGL2 moderne avec DPR plafonné à 2.
