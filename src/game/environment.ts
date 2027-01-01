import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { PMREMGenerator } from 'three/addons/environments/PMREMGenerator.js';
import type { BoulderDefinition, BlockStyle } from '../domain/types';

/**
 * Environnement HDRI complet pour éclairage photoréaliste.
 * Charge HDRI, génère envMap, configure background, IBL.
 *
 * @module game/environment
 */

export interface HDRIEnvironment {
  envMap: THREE.Texture | null;
  background: THREE.Texture | null;
  dispose: () => void;
}

export interface GymEnvironment {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Charge une HDRI et configure l'environnement PBR complet.
 * Utilise Poly Haven climbing_gym_4k.hdr par défaut.
 */
export async function setupHDRIEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  hdriPath = '/hdri/climbing_gym_4k.hdr'
): Promise<HDRIEnvironment> {
  const pmrem = new PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const rgbeLoader = new RGBELoader();
  rgbeLoader.setDataType(THREE.HalfFloatType);

  let hdri: THREE.DataTexture | null = null;
  let envMap: THREE.Texture | null = null;

  try {
    hdri = await rgbeLoader.loadAsync(hdriPath);
    hdri.mapping = THREE.EquirectangularReflectionMapping;
    hdri.colorSpace = THREE.SRGBColorSpace;

    const pmremResult = pmrem.fromEquirectangular(hdri);
    envMap = pmremResult.texture;
    envMap.mapping = THREE.EquirectangularReflectionMapping;
    envMap.colorSpace = THREE.SRGBColorSpace;

    // Configurer la scène
    scene.environment = envMap;
    scene.environmentIntensity = 1.0;
    scene.background = envMap; // HDRI comme background

    hdri.dispose();
  } catch (error) {
    console.warn('Failed to load HDRI, falling back to procedural:', error);
    // Fallback procédural
    const fallback = createProceduralEnvironment(renderer, scene);
    return fallback;
  }

  pmrem.dispose();

  return {
    envMap,
    background: envMap,
    dispose: () => {
      envMap?.dispose();
      pmrem.dispose();
    },
  };
}

/**
 * Environnement procédural de fallback (si HDRI échoue).
 * Version améliorée du RoomEnvironment avec plus de détails.
 */
function createProceduralEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene): HDRIEnvironment {
  const pmrem = new PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  // Créer une scène de "studio" procédurale
  const studioScene = new THREE.Scene();
  
  // Sol large avec texture
  const floorGeo = new THREE.PlaneGeometry(100, 100);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x1a1a2e,
    roughness: 0.9,
    metalness: 0.05,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -5;
  studioScene.add(floor);

  // Murs périphériques
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x2a2a3e,
    roughness: 0.8,
    metalness: 0.1,
  });
  
  for (const [pos, rot] of [
    [new THREE.Vector3(0, 15, -50), new THREE.Euler(0, 0, 0)],
    [new THREE.Vector3(0, 15, 50), new THREE.Euler(0, Math.PI, 0)],
    [new THREE.Vector3(-50, 15, 0), new THREE.Euler(0, -Math.PI/2, 0)],
    [new THREE.Vector3(50, 15, 0), new THREE.Euler(0, Math.PI/2, 0)],
  ] as const) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(100, 30), wallMat);
    wall.position.copy(pos);
    wall.rotation.copy(rot);
    studioScene.add(wall);
  }

  // Plafond avec lumières
  const ceilingGeo = new THREE.PlaneGeometry(100, 100);
  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0x151520,
    roughness: 0.9,
    metalness: 0.05,
  });
  const ceiling = new THREE.Mesh(ceilingGeo, ceilingMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = 30;
  studioScene.add(ceiling);

  // Lumières de studio
  const lightPositions = [
    [-20, 25, -20], [20, 25, -20], [-20, 25, 20], [20, 25, 20],
    [0, 28, 0], [0, 28, -30], [0, 28, 30],
  ];
  
  for (const [x, y, z] of lightPositions) {
    const light = new THREE.RectAreaLight(0xffeedd, 50, 10, 10);
    light.position.set(x, y, z);
    light.lookAt(0, 0, 0);
    studioScene.add(light);
  }

  // Générer envMap
  const envMap = pmrem.fromScene(studioScene, 0.04).texture;
  envMap.mapping = THREE.EquirectangularReflectionMapping;

  scene.environment = envMap;
  scene.environmentIntensity = 1.0;
  scene.background = new THREE.Color(0x0a0a15);

  // Cleanup
  studioScene.traverse(obj => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
      else obj.material.dispose();
    }
  });

  return {
    envMap,
    background: null,
    dispose: () => {
      envMap.dispose();
      pmrem.dispose();
    },
  };
}

/**
 * Crée l'environnement de la salle d'escalade complète (murs, sol, structure, props).
 * Version immersive avec géométrie détaillée.
 */
export function createClimbingGymEnvironment(block: BoulderDefinition): GymEnvironment {
  const group = new THREE.Group();
  const style = block.style;

  // Couleurs selon style
  const styleColors = {
    comp: { floor: 0x181820, walls: 0x2a2a3a, accent: 0x3a3a4a },
    psycho: { floor: 0x0a1a1a, walls: 0x153030, accent: 0x1a4040 },
    spray: { floor: 0x1a1510, walls: 0x2a2520, accent: 0x3a3028 },
  };
  const colors = styleColors[style];

  // ========================================================================
  // SOL : Zone principale tatami + zone réception crashpads
  // ========================================================================
  
  // Tatami principal (20x20m)
  const tatamiGeo = new THREE.PlaneGeometry(40, 40, 40, 40);
  // Déformer légèrement pour réalisme
  const tatamiPos = tatamiGeo.attributes.position;
  for (let i = 0; i < tatamiPos.count; i++) {
    const x = tatamiPos.getX(i);
    const y = tatamiPos.getY(i);
    const noise = Math.sin(x * 0.5) * Math.cos(y * 0.5) * 0.003;
    tatamiPos.setZ(i, noise);
  }
  tatamiGeo.computeVertexNormals();

  const tatamiMat = new THREE.MeshStandardMaterial({
    color: colors.floor,
    roughness: 0.95,
    metalness: 0.02,
    normalMap: createTatamiNormalMap(),
    normalScale: new THREE.Vector2(0.5, 0.5),
  });
  const tatami = new THREE.Mesh(tatamiGeo, tatamiMat);
  tatami.rotation.x = -Math.PI / 2;
  tatami.position.y = -0.08;
  tatami.receiveShadow = true;
  group.add(tatami);

  // Zone crashpads (devant le mur, 6x8m)
  const crashpadGeo = new THREE.PlaneGeometry(8, 6);
  const crashpadMat = new THREE.MeshStandardMaterial({
    color: 0x1a1510,
    roughness: 0.85,
    metalness: 0.05,
  });
  const crashpad = new THREE.Mesh(crashpadGeo, crashpadMat);
  crashpad.rotation.x = -Math.PI / 2;
  crashpad.position.set(0, -0.06, block.wall.width / 2 + 3);
  crashpad.receiveShadow = true;
  group.add(crashpad);

  // Crashpads empilés (props)
  for (let i = 0; i < 4; i++) {
    const pad = createCrashpad();
    pad.position.set(
      (Math.random() - 0.5) * 6,
      0.15 + i * 0.12,
      block.wall.width / 2 + 2 + (Math.random() - 0.5) * 2
    );
    pad.rotation.y = (Math.random() - 0.5) * 0.5;
    pad.castShadow = true;
    pad.receiveShadow = true;
    group.add(pad);
  }

  // ========================================================================
  // MURS PÉRIPHÉRIQUES (bois/béton texturé)
  // ========================================================================

  const wallHeight = 12;
  const wallDistance = 25;

  const wallMat = new THREE.MeshStandardMaterial({
    color: colors.walls,
    roughness: 0.85,
    metalness: 0.08,
    normalMap: createConcreteNormalMap(),
    normalScale: new THREE.Vector2(0.8, 0.8),
  });

  // Mur arrière (derrière le joueur)
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(50, wallHeight, 0.5),
    wallMat
  );
  backWall.position.set(0, wallHeight / 2 - 0.08, -wallDistance);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  group.add(backWall);

  // Murs latéraux
  for (const x of [-wallDistance, wallDistance]) {
    const sideWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, wallHeight, 50),
      wallMat
    );
    sideWall.position.set(x, wallHeight / 2 - 0.08, 0);
    sideWall.castShadow = true;
    sideWall.receiveShadow = true;
    group.add(sideWall);
  }

  // Mur du fond (au-dessus du mur d'escalade)
  const topWall = new THREE.Mesh(
    new THREE.BoxGeometry(50, 3, 0.5),
    wallMat
  );
  topWall.position.set(0, wallHeight - 1.5, block.wall.width / 2 + 2);
  topWall.castShadow = true;
  group.add(topWall);

  // ========================================================================
  // STRUCTURE MÉTALLIQUE (poutres IPN, tirants)
  // ========================================================================

  const beamMat = new THREE.MeshStandardMaterial({
    color: 0x2a2a2a,
    roughness: 0.4,
    metalness: 0.85,
  });

  // Poutres horizontales (plafond)
  for (let z = -wallDistance; z <= wallDistance; z += 6) {
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(50, 0.4, 0.4),
      beamMat
    );
    beam.position.set(0, wallHeight - 0.2, z);
    beam.castShadow = true;
    group.add(beam);
  }

  // Poutres verticales (poteaux)
  for (const x of [-wallDistance + 2, wallDistance - 2]) {
    for (let z = -wallDistance; z <= wallDistance; z += 6) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.15, wallHeight, 8),
        beamMat
      );
      post.position.set(x, wallHeight / 2 - 0.08, z);
      post.castShadow = true;
      group.add(post);
    }
  }

  // ========================================================================
  // ÉCLAIRAGE SCÉNIQUE (projecteurs, spots, néons)
  // ========================================================================

  // Projecteurs DMX sur poutres
  const spotPositions = [
    [-15, wallHeight - 0.5, -10], [15, wallHeight - 0.5, -10],
    [-15, wallHeight - 0.5, 0], [15, wallHeight - 0.5, 0],
    [-15, wallHeight - 0.5, 10], [15, wallHeight - 0.5, 10],
  ];

  for (const [x, y, z] of spotPositions) {
    const spot = new THREE.SpotLight(0xffeedd, 8000);
    spot.position.set(x, y, z);
    spot.target.position.set(x + (Math.random() - 0.5) * 10, 2, z + (Math.random() - 0.5) * 10);
    spot.angle = Math.PI / 6;
    spot.penumbra = 0.3;
    spot.decay = 2;
    spot.distance = 40;
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.camera.near = 5;
    spot.shadow.camera.far = 50;
    spot.shadow.camera.fov = 40;
    group.add(spot);
    group.add(spot.target);
  }

  // Spots suiveurs sur le mur d'escalade
  for (const x of [-8, 0, 8]) {
    const followSpot = new THREE.SpotLight(0xffffee, 15000);
    followSpot.position.set(x, wallHeight - 1, -8);
    followSpot.target.position.set(x, block.wall.height * 0.5, block.wall.width / 2);
    followSpot.angle = Math.PI / 8;
    followSpot.penumbra = 0.2;
    followSpot.decay = 2;
    followSpot.distance = 30;
    followSpot.castShadow = true;
    followSpot.shadow.mapSize.set(2048, 2048);
    group.add(followSpot);
    group.add(followSpot.target);
  }

  // Néon ambiant (couleur selon style)
  const neonColor = style === 'psycho' ? 0x00ffff : style === 'spray' ? 0xff00ff : 0xffaa00;
  const neonGeo = new THREE.BoxGeometry(48, 0.1, 0.1);
  const neonMat = new THREE.MeshBasicMaterial({ color: neonColor });
  const neon = new THREE.Mesh(neonGeo, neonMat);
  neon.position.set(0, wallHeight - 0.1, -wallDistance + 1);
  group.add(neon);

  // ========================================================================
  // PROPS : Seaux magnésie, bancs, tableaux, public
  // ========================================================================

  // Seaux magnésie (côtés)
  for (const x of [-wallDistance + 3, wallDistance - 3]) {
    const bucket = createChalkBucket();
    bucket.position.set(x, 0.3, -3);
    bucket.castShadow = true;
    group.add(bucket);
  }

  // Bancs (zone repos)
  for (let i = 0; i < 3; i++) {
    const bench = createBench();
    bench.position.set(-wallDistance + 4 + i * 3, 0.45, -wallDistance + 4);
    bench.rotation.y = Math.PI / 2;
    bench.castShadow = true;
    group.add(bench);
  }

  // Public (silhouettes low-poly animées)
  for (let i = 0; i < 12; i++) {
    const spectator = createSpectator();
    const angle = (i / 12) * Math.PI * 2;
    const radius = wallDistance - 2;
    spectator.position.set(
      Math.cos(angle) * radius,
      0,
      Math.sin(angle) * radius - 2
    );
    spectator.rotation.y = angle + Math.PI;
    group.add(spectator);
  }

  return {
    group,
    dispose: () => {
      group.traverse(obj => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}

// ========================================================================
// HELPERS : Props procéduraux
// ========================================================================

function createCrashpad(): THREE.Group {
  const group = new THREE.Group();
  
  const baseGeo = new THREE.BoxGeometry(1.8, 0.15, 1.2);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x1a1510,
    roughness: 0.85,
    metalness: 0.05,
  });
  const base = new THREE.Mesh(baseGeo, baseMat);
  base.position.y = 0.075;
  base.castShadow = true;
  group.add(base);

  // Coutures
  const seamGeo = new THREE.BoxGeometry(1.8, 0.02, 0.02);
  const seamMat = new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 0.9 });
  for (let z = -0.5; z <= 0.5; z += 0.25) {
    const seam = new THREE.Mesh(seamGeo, seamMat);
    seam.position.set(0, 0.16, z);
    group.add(seam);
  }

  return group;
}

function createChalkBucket(): THREE.Group {
  const group = new THREE.Group();
  
  const bucketGeo = new THREE.CylinderGeometry(0.25, 0.2, 0.35, 16);
  const bucketMat = new THREE.MeshStandardMaterial({
    color: 0x2a2520,
    roughness: 0.7,
    metalness: 0.1,
  });
  const bucket = new THREE.Mesh(bucketGeo, bucketMat);
  bucket.position.y = 0.175;
  bucket.castShadow = true;
  group.add(bucket);

  // Magnésie visible au-dessus
  const chalkGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.05, 16);
  const chalkMat = new THREE.MeshStandardMaterial({
    color: 0xf4ead9,
    roughness: 0.95,
    metalness: 0,
  });
  const chalk = new THREE.Mesh(chalkGeo, chalkMat);
  chalk.position.y = 0.35;
  group.add(chalk);

  return group;
}

function createBench(): THREE.Group {
  const group = new THREE.Group();
  
  const seatGeo = new THREE.BoxGeometry(2, 0.05, 0.4);
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x2a2520, roughness: 0.8 });
  const seat = new THREE.Mesh(seatGeo, seatMat);
  seat.position.y = 0.45;
  seat.castShadow = true;
  group.add(seat);

  // Pieds
  const legGeo = new THREE.BoxGeometry(0.05, 0.4, 0.05);
  const legMat = new THREE.MeshStandardMaterial({ color: 0x1a1510, roughness: 0.6, metalness: 0.3 });
  for (const [x, z] of [[-0.9, -0.15], [0.9, -0.15], [-0.9, 0.15], [0.9, 0.15]]) {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(x, 0.2, z);
    leg.castShadow = true;
    group.add(leg);
  }

  return group;
}

function createSpectator(): THREE.Group {
  const group = new THREE.Group();
  
  // Corps simple (capsule)
  const bodyGeo = new THREE.CapsuleGeometry(0.15, 0.7, 4, 8);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(Math.random() * 0.1 + 0.05, 0.3, 0.25),
    roughness: 0.8,
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.9;
  body.castShadow = true;
  group.add(body);

  // Tête
  const headGeo = new THREE.SphereGeometry(0.1, 8, 6);
  const headMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(0.08, 0.4, 0.7),
    roughness: 0.6,
  });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.y = 1.65;
  head.castShadow = true;
  group.add(head);

  return group;
}

function createTatamiNormalMap(): THREE.DataTexture {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // Pattern tatami : lignes diagonales subtiles
      const pattern = Math.sin((x + y) * 0.05) * 0.5 + 0.5;
      const noise = (Math.random() - 0.5) * 0.1;
      const h = pattern + noise;
      
      // Normal map encoding
      data[idx] = Math.floor((h * 0.5 + 0.5) * 255);     // R = x
      data[idx + 1] = Math.floor((h * 0.5 + 0.5) * 255); // G = y
      data[idx + 2] = 255;                                // B = z (up)
      data[idx + 3] = 255;
    }
  }
  
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(8, 8);
  texture.needsUpdate = true;
  return texture;
}

function createConcreteNormalMap(): THREE.DataTexture {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // Bruit béton
      const h = Math.random() * 0.3 + 0.35;
      
      data[idx] = Math.floor((h * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.floor((h * 0.5 + 0.5) * 255);
      data[idx + 2] = 255;
      data[idx + 3] = 255;
    }
  }
  
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);
  texture.needsUpdate = true;
  return texture;
}