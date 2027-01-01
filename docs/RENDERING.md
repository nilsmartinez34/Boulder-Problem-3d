# Rendu 3D

## Renderer

`src/game/scene.ts` configure un `WebGLRenderer` Three.js avec :

- WebGL2 et anti-aliasing ;
- `ACESFilmicToneMapping` avec exposition `1.16` ;
- sortie `SRGBColorSpace` ;
- DPR plafonné à `2` ;
- ombres douces `PCFSoftShadowMap`.

La scène utilise un fond coloré, un `FogExp2` discret, une `HemisphereLight`, une lumière directionnelle key avec ombre `2048 x 2048`, une lumière rim et une lumière de remplissage. Un `RoomEnvironment` préfiltré avec `PMREMGenerator` fournit un environnement PBR local, sans HDRI externe. La caméra est une `PerspectiveCamera` pilotée par `OrbitControls` en mode Grimpe, Lecture et Test physique ; le cadrage initial conserve le grimpeur et le mur visibles, puis recentre le bonhomme seul en mode test.

## Matériaux PBR

Le mur et le sol utilisent `MeshStandardMaterial`. Les prises utilisent `MeshPhysicalMaterial` avec un clearcoat discret, des normal maps et une couleur par instance. Leur géométrie et leurs échelles varient selon la famille (`bac`, `reglette`, `plat`, etc.), tout en respectant la matrice TRS du route setter. Les prises et leurs bases sont dessinées avec `InstancedMesh`.

Le mur ajoute des joints de panneaux, des rails latéraux et des trous avec inserts métalliques discrets, également instanciés. Le grimpeur utilise des capsules pour le torse et les segments, des ellipsoïdes pour le bassin, la poitrine et la tête, ainsi que des mains et chaussures distinctes. Chaque partie pickable a son propre matériau afin que la sélection d’un membre ou du buste produise un surlignage emissif localisé.

## Textures procédurales

`src/game/proceduralTextures.ts` génère trois `DataTexture` à partir d’une fonction de bruit :

1. **Map de couleur** : variation claire/obscure issue du champ de hauteur.
2. **Normal map** : dérivée finie du champ de hauteur, convertie en normale tangent-space.
3. **Roughness map** : rugosité variable autour d’une valeur de base.

Le bruit combine plusieurs octaves de value noise avec interpolation smoothstep. Les textures sont enveloppées en `RepeatWrapping` avec une répétition `4 x 4`.

- Mur et sol : textures `256 x 256`, graine dépendant du style `comp`, `psycho` ou `spray`.
- Prises : textures `128 x 128`, rugosité de base `0.56`.
- Les textures sont recréées dans `setBlock` et libérées lors du remplacement du bloc ou de `dispose()`.

## Post-traitement SSAO

Le pipeline utilise `EffectComposer` dans cet ordre :

1. `RenderPass` pour rendre la scène ;
2. `SSAOPass` pour l’occlusion ambiante en espace écran ;
3. `OutputPass` pour finaliser la sortie.

Le SSAO est configuré avec une résolution de `512 x 512`, un rayon de kernel `8`, une distance minimale `0.005` et une distance maximale `0.1`. Le composer est redimensionné avec le canvas dans `resize()` et rendu dans `render()`.

## Particules et feedback

Le splash psicobloc est un `THREE.Points` avec vitesses et durée de vie. Il est mis à jour dans `update()` et libéré à la fin de son animation. Les marqueurs de drag, de CoM, de départ/top et les flèches de traction restent des objets légers au-dessus de la scène.

## Performance

- `InstancedMesh` pour les prises, leurs bases, les trous et leurs inserts.
- Géométries et matériaux partagés lorsque possible.
- Ombres limitées au mur et au grimpeur.
- Pas d’allocation de tableau dans la boucle de physique/rendu.
- Validation et sérialisation hors du thread de rendu.
- Textures procédurales générées uniquement au changement de bloc, pas à chaque frame.

Le SSAO et la génération de textures ont un coût CPU/GPU : le prototype privilégie la lisibilité sur un WebGL2 moderne plutôt qu’un rendu photoréaliste temps réel.

## Test du rendu

```bash
npm run dev
```

Sélectionner **Spraywall coloré**, puis glisser une zone vide pour orbiter, zoomer et inspecter les textures, les ombres et l’occlusion ambiante. **Test physique** isole le bonhomme pour inspecter les mobilités et le surlignage des parties sélectionnées.

```bash
npm run test:graphics
npx playwright install chromium
npm run test:browser
```

## Hors scope actuel

Les éléments suivants ne sont pas implémentés dans ce prototype : ciel HDRI, réflexions planaires, lumière volumétrique, translucidité avancée et étalonnage couleur avancé. Ils peuvent faire l’objet d’une itération ultérieure.
