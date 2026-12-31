# Rendu 3D

## Renderer

`src/game/scene.ts` configure un `WebGLRenderer` Three.js avec :

- WebGL2 et anti-aliasing ;
- `ACESFilmicToneMapping` avec exposition `1.08` ;
- sortie `SRGBColorSpace` ;
- DPR plafonné à `2` ;
- ombres douces `PCFSoftShadowMap`.

La scène utilise un fond coloré, un `FogExp2` discret, une `HemisphereLight`, une lumière directionnelle key avec ombre et une lumière rim. La caméra est une `PerspectiveCamera` pilotée par `OrbitControls` en mode Lecture.

## Matériaux PBR

Le mur, le sol et les prises utilisent `MeshStandardMaterial`. Le mur et les prises ont des couleurs adaptées au style du bloc, une rugosité de base et une faible métalité. Les prises sont dessinées avec `InstancedMesh` et une couleur par instance ; les trous du mur sont également instanciés.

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

- `InstancedMesh` pour les prises et les trous.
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

Sélectionner **Spraywall coloré**, puis **Lecture** pour orbiter, zoomer et inspecter les textures, les ombres et l’occlusion ambiante.

```bash
npm run test:graphics
npx playwright install chromium
npm run test:browser
```

## Hors scope actuel

Les éléments suivants ne sont pas implémentés dans ce prototype : ciel HDRI, réflexions planaires, lumière volumétrique, translucidité avancée et étalonnage couleur avancé. Ils peuvent faire l’objet d’une itération ultérieure.
