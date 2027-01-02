# Rendu

Tout le rendu actuel est dans `src/game/scene.ts`.

- WebGL2, anticrénelage, DPR limité à 2.
- Tonemapping ACES (exposition 1,16), sortie sRGB, brouillard exponentiel léger.
- Ombres douces `PCFSoftShadowMap`, lumière principale en 2048².
- Environnement local `RoomEnvironment`, sans HDRI.
- Chaîne de rendu : `RenderPass`, `SSAOPass`, `OutputPass`.
- Textures procédurales du mur et des prises (`proceduralTextures.ts`).
- Prises instanciées, avec une forme par famille.
- Grimpeur en maillage skinné généré par code (`climber/`), mains à cinq doigts.

## Écrit mais non branché

- `environment.ts` : salle complète et chargement HDRI (aucun fichier HDRI n’est fourni).
- `postProcess.ts` : réflexions, bloom, aberration, grain, profondeur de champ. La passe volumétrique n’existe pas.
- `character.ts` : personnage à squelette.
