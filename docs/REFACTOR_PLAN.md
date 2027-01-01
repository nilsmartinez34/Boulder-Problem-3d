# Plan de refactor — Block Problem 3D

## Objectif
Découpler `src/main.ts` (actuellement "god object" ~430 lignes) en contrôleurs à responsabilité unique, et ajouter la gestion de version des données persistées (`localStorage`) pour permettre des migrations futures sans perte de données.

## Étapes planifiées

| Étape | Fichier | Action | Statut |
|-------|---------|--------|--------|
| 1 | `docs/REFACTOR_PLAN.md` | Documenter le plan et le tenir à jour | ✅ |
| 2 | `src/app/validation-controller.ts` | Créer `ValidationController` encapsulant le Web Worker, l'envoi du bloc, la réception du rapport et le toast d'erreur | ✅ |
| 3 | `src/app/game-controller.ts` | Créer `GameController` encapsulant : état de session (block, state, attempt, elapsed, modes), home screen, reset, bascule physique/test, top complété, boucle d'animation | ✅ |
| 4 | `src/game/storage.ts` | Ajouter `STORAGE_VERSION`, migration des blocs/checkpoints, lecture/écriture versionnée | ✅ |
| 5 | `src/main.ts` | Réduire `main.ts` à l'instanciation des contrôleurs et au lancement de la boucle `requestAnimationFrame` | ✅ |
| 6 | `docs/REFACTOR_PLAN.md` | Documenter les changements effectués et les décisions prises | En cours |

## Contraintes (environnement)
- **Node.js / npm absents** dans ce terminal → pas de `npm install`, pas de `tsc --noEmit`, pas de `vitest`, pas de `vite build`.
- Le code TypeScript sera écrit manuellement et relu pour cohérence typographique avec le reste du projet (imports relatifs, types depuis `../domain/types`, etc.).
- Aucun test ne pourra être exécuté localement.

## Règles de codage respectées
- Aucun ajout de dépendance externe (utilise uniquement `three` déjà présent).
- Les nouveaux fichiers suivent les conventions existantes (named exports, interfaces typées, pas d'allocation dans la boucle de rendu).
- Le domaine reste indépendant de Three.js.
- Le worker de validation reste dans `src/workers/`.
