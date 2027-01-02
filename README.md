# Block Problem 3D

Prototype de jeu d’escalade de bloc 3D dans le navigateur (**Three.js, TypeScript, Vite, Web Worker**).

[Jouer en ligne](https://nilsmartinez34.github.io/Boulder-Problem-3d/) · [Feuille de route](todo.md)

## Ce qui fonctionne

- Placement des quatre membres et du buste à la souris ou au doigt, grimpeur en maillage skinné avec articulations bornées et IK.
- Physique de gameplay : enveloppe d’appuis, énergie, repos, glissade, fenêtre zip, chute.
- Techniques : drapeau, adhérence, drop-knee, bassin, match.
- Modes **Libre**, **Compétition** (60 s, meilleur temps local) et **Entraînement** (posture libre, sans énergie ni chute).
- Mode **Lecture** (orbite et flèches de traction).
- Cinq niveaux générés (4C à 7A), proposés en Compétition, Psicobloc et Spraywall.
- Route setter avec validation automatique, import et export JSON.
- Sauvegarde locale : bloc, checkpoint, meilleurs temps.

## Pas encore branché

Le code suivant existe et est testé, mais le jeu ne l’utilise pas : personnage à squelette (`character.ts`), salle et HDRI (`environment.ts`), post-traitement avancé (`postProcess.ts`), saisie à ressorts (`smoothInput.ts`).

Il n’y a ni raccourcis clavier, ni manette, ni audio spatial.

## Installer sur un téléphone

- **Android (Chrome)** : ouvrir le jeu, menu ⋮, puis « Installer l’application ». Elle s’ouvre en plein écran et fonctionne hors ligne.
- **iPhone (Safari)** : bouton Partager, puis « Sur l’écran d’accueil ». iOS ne permet pas de forcer le plein écran : la barre d’état peut rester visible.

## Démarrage

Prérequis : Node.js 22 et npm.

```bash
npm install
npm run dev
```

Vérifications :

```bash
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

## Contrôles

- Glisser une prise ou un membre pour le placer ; glisser le buste pour déplacer le centre de gravité.
- Double-clic sur un membre pour le relâcher.
- Glisser une zone vide pour orbiter, molette pour zoomer.
- Les autres actions passent par les boutons du panneau et de la barre supérieure.

## Difficultés

| Niveau | Grade | Hauteur | Dévers | Prises |
| --- | --- | --- | --- | --- |
| Initiation | 4C | 4 m | 0,10 | 12 |
| Débutant | 5A | 4,5 m | 0,15 | 16 |
| Intermédiaire | 5C | 5 m | 0,25 | 20 |
| Avancé | 6B | 5,5 m | 0,35 | 24 |
| Expert | 7A | 6 m | 0,45 | 28 |

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Rendu](docs/RENDERING.md)
- [Format de bloc](docs/BLOCK_SCHEMA.md) et [schéma JSON](docs/block.schema.json)
- [Pistes de réalisme](docs/REALISM_UPGRADE.md) (projet, en grande partie non réalisé)
- [Lanceur Windows](launcher/README.md)

## Limites

La physique est un modèle de jeu, pas un solveur de contacts. La chute est contrôlée, sans ragdoll.
