# TODO : amener le projet à 9/10

Évaluation du 1er janvier 2027, après le commit `d4d793e`.

| Partie | Note actuelle | Objectif |
| --- | --- | --- |
| Documentation | 6/10 | 9/10 |
| Architecture | 6/10 | 9/10 |
| Code | 5/10 | 9/10 |
| Gameplay | 5/10 | 9/10 |
| Graphisme | 4/10 | 9/10 |
| **Ensemble** | **5/10** | **9/10** |

La note Gameplay est la moins sûre : aucune partie complète n'a été jouée.

Priorités : **P1** bloque l'expérience, **P2** est nécessaire pour la note visée, **P3** est la finition.

## 1. Gameplay

- [x] **P1** Mode « Entraînement » : il lance aujourd'hui le mode Libre. Implémenter un vrai mode sans énergie ni chute, ou retirer la carte.
- [x] **P1** Proposer Compétition, Psicobloc et Spraywall dès l'accueil (seuls les blocs `comp` y sont listés).
- [ ] **P1** Jouer chaque niveau du départ au top et corriger les blocs infaisables ou frustrants.
- [ ] **P2** Ajouter un tutoriel jouable : placer une main, un pied, déplacer le buste, se reposer.
- [ ] **P2** Rendre l'effort lisible avant la chute : portée, appui instable, membre fatigué.
- [ ] **P2** Ajouter un écran de fin : temps, essais, énergie restante, bloc suivant.
- [ ] **P2** Équilibrer les cinq niveaux à partir de vraies parties.
- [ ] **P3** Proposer plusieurs blocs par niveau (le carrousel n'en montre qu'un).

**Validé à 9/10 si** un nouveau joueur termine le premier bloc sans aide extérieure et que chaque mode tient ce que sa carte annonce.

## 2. Graphisme

- [ ] **P1** Corriger la pose de départ du grimpeur (bras à l'horizontale, jambes écartées).
- [ ] **P1** Remplacer le pantin actuel par un personnage articulé crédible (`character.ts`, après essai à l'écran).
  - Essai du 1er janvier 2027 : maillage en morceaux détachés et tête en bas. Géométrie, liaison au squelette et IK à reprendre avant de le brancher.
- [ ] **P2** Donner aux prises des formes reconnaissables par type (bac, plat, réglette, bidoigt).
- [ ] **P2** Animer les transitions : mouvement des membres, transfert de poids, chute.
- [ ] **P2** Habiller la salle : tapis, murs, éclairage (`environment.ts`).
- [ ] **P2** Régler le post-traitement en mesurant les images par seconde sur mobile (`postProcess.ts`).
- [ ] **P3** Harmoniser les icônes et libellés de la barre supérieure.

**Validé à 9/10 si** la posture reste crédible dans toutes les positions et que le jeu tient 60 images/s sur ordinateur, 30 sur mobile.

## 3. Architecture

- [ ] **P1** Décider pour `character.ts`, `environment.ts`, `postProcess.ts` et `smoothInput.ts` : les brancher ou les supprimer.
- [ ] **P1** Ne garder qu'un gestionnaire d'entrée (`input.ts` ou `smoothInput.ts`) et qu'un grimpeur (`rig.ts` ou `character.ts`).
- [ ] **P2** Découper `scene.ts` : mur, prises, caméra, rendu, effets.
- [ ] **P2** Découper `game-controller.ts` : écran d'accueil, session, modes.
- [ ] **P2** Centraliser l'état des modes (Libre, Compétition, Entraînement, Lecture, Route setter).
- [ ] **P3** Charger à la demande les parties lourdes (le paquet JavaScript dépasse 500 Ko).

**Validé à 9/10 si** aucun module n'est orphelin et que chaque fichier a une seule responsabilité.

## 4. Code

- [ ] **P1** Faire passer la CI avant tout merge dans `main` (branche protégée).
- [ ] **P1** Ajouter un test navigateur « départ → top ».
- [ ] **P2** Remplacer les tests qui vérifient seulement l'absence d'erreur par des vérifications de comportement.
- [ ] **P2** Ajouter ESLint et un formateur, puis les lancer en CI (l'indentation est irrégulière).
- [ ] **P2** Retirer `BlockProblem3D.exe` du dépôt et le publier dans les Releases.
- [ ] **P3** Mesurer la couverture de tests et viser 80 % sur `core` et `domain`.

**Validé à 9/10 si** la CI (types, lint, tests, build, navigateur) est verte à chaque commit.

## 5. Documentation

- [x] **P1** Mettre à jour `README.md` : contrôles, modes et accueil actuels.
- [x] **P2** Mettre à jour `docs/ARCHITECTURE.md` (`GameController` orchestre, pas `main.ts`).
- [ ] **P2** Réduire `docs/REALISM_UPGRADE.md` à ce qui reste à faire et marquer ce qui n'est pas branché.
- [ ] **P2** Fusionner `IMPLEMENTATION_PLAN.md`, `POLISH.md` et `REFACTOR_PLAN.md` dans ce fichier.
- [ ] **P3** Ajouter captures d'écran, lien vers le jeu en ligne et guide de contribution.

**Validé à 9/10 si** un développeur peut lancer, comprendre et modifier le projet avec la seule documentation, sans information périmée.

## Ordre conseillé

1. Les P1 du gameplay.
2. La décision sur les modules non branchés, avant tout travail graphique.
3. Le graphisme.
4. Le code et la documentation au fil de chaque étape.
