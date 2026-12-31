# Plan d’implémentation

## Phase 1 — Fondations documentées

- [x] Repère meters/XY, contrat de bloc versionné et matrice TRS column-major.
- [x] Architecture des modules domaine, cœur physique, rendu, input, HUD et worker.
- [x] Schéma JSON et exemple de prise.

## Phase 2 — Noyau de gameplay

- [x] Enveloppe convexe des appuis et distance signée du CoM.
- [x] Énergie, repos modulé par les prises, risque de glissade avec hystérésis.
- [x] Fenêtre zip, chute contrôlée et splash psicobloc.
- [x] Placement avec portée anatomique, drapeau, adhérence, drop-knee, bassin et match.
- [x] IK deux os pour les quatre membres.

## Phase 3 — Expérience navigateur

- [x] Scène PBR, mur résine, trous et prises instanciés, ombres et fog.
- [x] Textures procédurales de couleur, normale et rugosité pour le mur, le sol et les prises.
- [x] Occlusion ambiante SSAO via `EffectComposer`.
- [x] Caméra de lecture, vecteurs de traction et repères de bloc.
- [x] Pointer events unifiés souris/tactile avec raycast et capture du pointeur.
- [x] HUD énergie/zip, techniques, modes Libre/Compétition, checkpoints et meilleur temps local.

## Phase 4 — Route setter

- [x] Ajout/suppression de prises et volumes/macros.
- [x] Édition position, rotation, échelle, profondeur, physique et vecteur de traction.
- [x] Sauvegarde locale, import/export JSON.
- [x] Validation dans un Web Worker : départ, top, graphe, paramètres, énergie et rapport.

## Phase 5 — Vérification et delivery

- [x] Tests unitaires du domaine, de la physique et du rendu.
- [x] Typecheck strict et build Vite de production.
- [x] Smoke test navigateur local après installation de Chromium Playwright.
- [x] Documentation du projet et delivery sur `main`.

## Phase 6 — Circuit et fluidité

- [x] Trois blocs distincts avec sélecteur d’étape et navigation circulaire.
- [x] Chronos de 60/75/90 secondes, meilleurs temps locaux et passage au bloc suivant.
- [x] Interpolation du buste, des membres et du bassin pour un rendu plus fluide.
- [x] Tests unitaires du circuit, du rig interpolé et parcours Playwright du circuit.

## Prochaines itérations possibles

- Ciel HDRI, réflexions planaires, lumière volumétrique et translucidité avancée.
- Solveur de contacts rigides et ragdoll complet.
- Physique de vent, magnésie et usure persistante plus fine.
- Éditeur de checkpoints/zones/top avec règles de compétition personnalisables.
- Tests navigateur automatisés du raycast et des gestes tactiles.
