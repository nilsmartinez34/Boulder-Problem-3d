# Plan de polish visuel et feedback

## Rendu

- Renderer WebGL2 via Three.js, antialiasing, `ACESFilmicToneMapping`, sortie sRGB et plafonds de DPR à 2.
- Mur résine avec une matière rugueuse, panneaux, trous filetés instanciés et ombres douces.
- Prises instanciées avec couleur par famille, variations d échelle et usure de magnésie.
- Lumière key directional avec frustum d ombre serré, hemisphere light et `FogExp2` discret.
- Volumes semi-transparents et repères de départ/top lisibles sans masquer le mur.

## Lecture avant grimpe

- Orbite, zoom et panoramique via OrbitControls.
- Flèches de traction optimales, tags de départ/top et code couleur des familles de prises.
- Le mode lecture désactive le drag des membres pour éviter les conflits de gestes.

## Feedback de jeu

- Barre d énergie avec changement de couleur et valeur tabulaire.
- Anneau de progression zip, vignettage rouge et micro-vibration du rig lorsque le risque augmente.
- Fenêtre de rattrapage chiffrée et techniques mises en avant au moment du slip.
- Placement valide/invalide par couleur du marqueur de drag et message HUD.
- Chute contrôlée en comp, plouf et particules simple en psicobloc.

## Performance

- `InstancedMesh` pour les prises et les trous.
- Géométries et matériaux partagés, ombres limitées au mur et au grimpeur.
- Pas d allocation de tableau dans la boucle de physique/rendu.
- Validation et sérialisation hors du thread de rendu.
- Resize basé sur `100dvh`, sans scroll ni gesture de page parasite (`touch-action: none` sur la scène).
