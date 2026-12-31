# Rendu et feedback

## Rendu implémenté

- Renderer WebGL2 via Three.js, anti-aliasing, `ACESFilmicToneMapping`, sortie sRGB et DPR plafonné à 2.
- Ombres douces PCF avec frustum d’ombre serré, hemisphere light, lumière key et rim.
- Mur résine avec textures procédurales de couleur, normale et rugosité, panneaux, trous instanciés et sol texturé.
- Prises instanciées avec couleur par famille, variations d’échelle, textures procédurales et usure de magnésie.
- Occlusion ambiante SSAO via `EffectComposer`, `SSAOPass` et `OutputPass`.
- `FogExp2` discret, volumes semi-transparents et repères de départ/top lisibles.
- Splash psicobloc en particules et marqueurs de drag/CoM.

## Lecture avant grimpe

- Orbite, zoom et panoramique via `OrbitControls`.
- Flèches de traction optimales, tags de départ/top et code couleur des familles de prises.
- Le mode Lecture désactive le drag des membres pour éviter les conflits de gestes.

## Feedback de jeu

- Barre d’énergie avec changement de couleur et valeur tabulaire.
- Anneau de progression zip, vignettage rouge et micro-vibration du rig lorsque le risque augmente.
- Fenêtre de rattrapage chiffrée et techniques mises en avant au moment du slip.
- Placement valide/invalide par couleur du marqueur de drag et message HUD.
- Chute contrôlée en comp, plouf et particules simples en psicobloc.
- Sons Web Audio pour glissade, réussite et chute.

## Performance

- `InstancedMesh` pour les prises et les trous.
- Géométries et matériaux partagés, ombres limitées au mur et au grimpeur.
- Pas d’allocation de tableau dans la boucle de physique/rendu.
- Validation et sérialisation hors du thread de rendu.
- Textures procédurales régénérées au changement de bloc et libérées avec la scène.
- Resize basé sur `100dvh`, sans scroll ni gesture de page parasite (`touch-action: none` sur la scène).

## Prochaines améliorations possibles

- Ciel HDRI et éclairage image-based.
- Réflexions planaires sur le sol ou les volumes.
- Lumière volumétrique et translucidité avancée.
- Étalonnage couleur et options de qualité SSAO.
- Physique de vent, magnésie et usure persistante plus fines.
