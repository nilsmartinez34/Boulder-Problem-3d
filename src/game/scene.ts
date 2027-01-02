import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { composeTRS } from '../domain/matrix';
import type { BodySelection, BoulderDefinition, ClimberState, HoldDefinition, LimbId, PhysicsFrame, Vec3 } from '../domain/types';
import { clamp, copyVec3, vec3 } from '../core/math';
import { Climber } from './climber';
import { holdColorHex } from './palette';
import { createWallTextureSet, createHoldTextureSet, type ProceduralTextureSet } from './proceduralTextures';

/**
 * Résultat de raycast/picking dans la scène.
 * - 'hold' : clic sur une prise (retourne holdId)
 * - 'limb' : clic sur un membre du rig (retourne limbId)
 * - 'torso' : clic sur le buste
 * - null : rien de sélectionné (zone vide)
 */
export type PickResult =
  | { kind: 'hold'; holdId: string }
  | { kind: 'limb'; limbId: LimbId }
  | { kind: 'torso' }
  | null;

/**
 * Facteurs d'échelle de forme par type de prise (appliqués sur la scale TRS de la prise).
 * La géométrie de base est un dodécaèdre ; ces facteurs transforment en formes caractéristiques.
 */
const holdShapeScale: Record<HoldDefinition['type'], Vec3> = {
  bac: { x: 1.15, y: 0.78, z: 0.9 },
  reglette: { x: 1.08, y: 0.46, z: 0.68 },
  arquée: { x: 0.92, y: 1.08, z: 0.82 },
  bidoigt: { x: 0.76, y: 0.76, z: 1.12 },
  inversée: { x: 1.02, y: 0.72, z: 1.18 },
  plat: { x: 1.24, y: 0.38, z: 0.92 },
  volume: { x: 1.3, y: 1.3, z: 1.3 },
  compression: { x: 0.9, y: 1.18, z: 0.78 },
};

/**
 * Nettoie récursivement un Group Three.js : dispose géométries et matériaux.
 * @param group Group à vider
 */
function clearGroup(group: THREE.Group): void {
  for (const child of [...group.children]) {
    group.remove(child);
    child.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments || object instanceof THREE.Points) {
        object.geometry.dispose();
        const material = object.material;
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
        else material.dispose();
      }
    });
  }
}

/**
 * Scène principale du jeu : renderer Three.js, post-processing SSAO, mur, prises, volumes,
 * grimpeur (rig), marqueurs, flèches de direction, particules splash.
 * Gère les modes : Grimpe (physique complète), Test Physique (flottant), Lecture, Route Setter.
 * Fournit API de picking (raycast), projection pointeur→mur/plan corps, mise à jour frame.
 *
 * Architecture :
 * - `wallGroup` : mur, trous, rails, sol, joints de panneaux
 * - `holdsGroup` : InstancedMesh prises + bases
 * - `volumesGroup` : volumes/macros semi-transparents
 * - `markersGroup` : anneaux départ (vert), pieds (bleu), top (rouge)
 * - `directionsGroup` : ArrowHelper vecteurs de traction optimaux
 * - `rig.group` : Climber (maillage skinné, squelette articulé)
 * - `dragMarker` / `comMarker` : feedback visuel drag et CoM
 * - `splash` : Points particules pour psicobloc
 *
 * Post-processing : EffectComposer → RenderPass → SSAOPass (512², kernel 8) → OutputPass
 * Renderer : WebGL2, AA, PCFSoftShadowMap, ACESFilmicToneMapping, sRGB, DPR ≤ 2
 * Environnement : RoomEnvironment + PMREMGenerator (pas de HDRI externe)
 *
 * @module game/scene
 */
export class BoulderScene {
  /** Renderer Three.js configuré (WebGL2, AA, shadows, tonemapping, sRGB, DPR≤2) */
  readonly renderer: THREE.WebGLRenderer;
  /** Scène Three.js racine */
  readonly scene = new THREE.Scene();
  /** Caméra perspective (FOV 45°, near 0.05, far 100) */
  readonly camera: THREE.PerspectiveCamera;
  /** Contrôles orbitaux (damping, min/max distance, max polar angle) */
  readonly controls: OrbitControls;
  /** Rig du grimpeur (IK visuel, parties pickables) */
  readonly rig = new Climber();
  private readonly container: HTMLElement;
  private block: BoulderDefinition;
  private readonly wallGroup = new THREE.Group();
  private readonly holdsGroup = new THREE.Group();
  private readonly volumesGroup = new THREE.Group();
  private readonly markersGroup = new THREE.Group();
  private readonly directionsGroup = new THREE.Group();
  private holdMesh: THREE.InstancedMesh | null = null;
    private holdIds: string[] = [];  // Mapping instanceId → holdId
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
    private readonly wallPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);      // Plan du mur (Z=0)
    private readonly bodyPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.48);  // Plan du CoM (Z=-0.48)
    private readonly dragPlane = new THREE.Plane();        // Plan orienté caméra pour mode libre
  private readonly dragPlaneNormal = new THREE.Vector3();
  private readonly dragPlaneOrigin = new THREE.Vector3();
  private readonly intersection = new THREE.Vector3();
  private comZ = 0.48;
  private readonly matrix = new THREE.Matrix4();
  private readonly dummy = new THREE.Object3D();

    // Marqueurs visuels
    private readonly dragMarker: THREE.Mesh;   // Sphère verte/rouge/bleue pour drag
    private readonly comMarker: THREE.Mesh;    // Tore pour CoM (couleur = slipRisk/resting)

    // Splash psicobloc
  private splash: THREE.Points | null = null;
  private splashVelocities = new Float32Array(0);
  private splashLife = 0;

    // Textures procédurales
  private wallTextures: ProceduralTextureSet | null = null;
  private holdTextures: ProceduralTextureSet | null = null;

    // Post-processing
  private composer: EffectComposer;
  private ssaoPass: SSAOPass;
  private environmentTarget: THREE.WebGLRenderTarget | null = null;

    // Références d'état courant
  private currentState: ClimberState | null = null;
  private physicsMode = false;
  private routeEnabled = false;
  private readEnabled = false;
  private manipulationActive = false;

    /**
     * Crée la scène, configure renderer, caméra, contrôles, lumières, composer SSAO,
     * construit le bloc initial, et attache le canvas au container.
     * @param container Élément DOM parent (recevra le canvas)
     * @param block Définition du bloc initial
     */
  constructor(container: HTMLElement, block: BoulderDefinition) {
    this.container = container;
    this.block = block;

      // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.16;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.id = 'game-canvas';
    this.renderer.domElement.dataset.engine = 'three.js';
    this.renderer.domElement.dataset.renderStatus = 'ready';
    this.renderer.domElement.dataset.sceneMode = 'climb';
    container.appendChild(this.renderer.domElement);

      // Caméra + contrôles
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 100);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 20;
    this.controls.maxPolarAngle = Math.PI * 0.82;

      // Environnement PBR sans HDRI externe
    this.scene.background = new THREE.Color(0x101923);
    this.scene.fog = new THREE.FogExp2(0x101923, 0.035);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environmentTarget = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.environmentTarget.texture;
    this.scene.environmentIntensity = 0.35;
    room.dispose();
    pmrem.dispose();

      // Groupes de scène
    this.scene.add(this.wallGroup, this.holdsGroup, this.volumesGroup, this.markersGroup, this.directionsGroup, this.rig.group);
    this.addLights();

      // Post-processing SSAO
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ssaoPass = new SSAOPass(this.scene, this.camera, 512, 512);
    this.ssaoPass.kernelRadius = 8;
    this.ssaoPass.minDistance = 0.005;
    this.ssaoPass.maxDistance = 0.1;
    this.composer.addPass(this.ssaoPass);
    this.composer.addPass(new OutputPass());

      // Marqueurs visuels
    this.dragMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0x7df9c4, transparent: true, opacity: 0.85 }),
    );
    this.dragMarker.visible = false;
    this.scene.add(this.dragMarker);
    this.comMarker = new THREE.Mesh(
      new THREE.TorusGeometry(0.12, 0.012, 6, 24),
      new THREE.MeshBasicMaterial({ color: 0x71e6c1, transparent: true, opacity: 0.8 }),
    );
    this.scene.add(this.comMarker);

    this.setBlock(block, true);
    this.resize();
  }

    /**
     * Configure l'éclairage de la scène :
     * - HemisphereLight (ciel/sol) 1.15
     * - DirectionalLight key (3.4) avec ombre PCF 2048², frustum serré
     * - DirectionalLight rim (1.35) pour contour
     * - DirectionalLight fill (0.65) pour adoucir
     */
  private addLights(): void {
    const hemisphere = new THREE.HemisphereLight(0xc9e6ff, 0x26303b, 1.15);
    this.scene.add(hemisphere);
    const key = new THREE.DirectionalLight(0xffe5c4, 3.4);
    key.position.set(-3, 7, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 20;
    key.shadow.camera.left = -5;
    key.shadow.camera.right = 5;
    key.shadow.camera.top = 9;
    key.shadow.camera.bottom = -2;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.025;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x5ea4ff, 1.35);
    rim.position.set(4, 3, -2);
    this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0xb8d8ff, 0.65);
    fill.position.set(2, 1, 6);
    this.scene.add(fill);
  }

      /**
       * Change le bloc affiché : régénère textures, reconstruit mur/prises/volumes/marqueurs/directions.
       * Libère les anciennes textures (dispose). Met à jour data-attributes du canvas.
       * @param block Nouveau bloc
       * @param resetCamera Si true, réinitialise la caméra (défaut false)
       */
  setBlock(block: BoulderDefinition, resetCamera = false): void {
    this.block = block;
    this.renderer.domElement.dataset.holdCount = String(block.holds.length);
    this.renderer.domElement.dataset.blockStyle = block.style;

        // Libère anciennes textures
    this.wallTextures?.map.dispose();
    this.wallTextures?.normalMap.dispose();
    this.wallTextures?.roughnessMap.dispose();
    this.holdTextures?.map.dispose();
    this.holdTextures?.normalMap.dispose();
    this.holdTextures?.roughnessMap.dispose();

        // Nouvelles textures (graine selon style)
    this.wallTextures = createWallTextureSet(block.style);
    this.holdTextures = createHoldTextureSet(block.style === 'spray' ? 123 : block.style === 'psycho' ? 456 : 789);

        // Reconstruit tout
    clearGroup(this.wallGroup);
    clearGroup(this.holdsGroup);
    clearGroup(this.volumesGroup);
    clearGroup(this.markersGroup);
    clearGroup(this.directionsGroup);
    this.buildWall();
    this.buildHoles();
    this.buildHolds();
    this.buildVolumes();
    this.buildMarkers();
    this.buildDirections();
    this.applyVisibility();
    if (resetCamera) this.resetCamera();
  }

      /**
       * Réinitialise la caméra selon le mode :
       * - Mode physique : centre sur le grimpeur, distance fixe
       * - Mode grimpe/lecture : vue d'ensemble du mur (hauteur * 1.18 distance)
       */
  resetCamera(): void {
    if (this.physicsMode) {
      const com = this.currentState?.com ?? vec3(0, 1.6, 0.6);
      this.controls.target.set(com.x, com.y, com.z);
      this.camera.position.set(com.x + 2.2, com.y + 0.65, com.z + 3.2);
    } else {
      const { width, height } = this.block.wall;
      if (this.camera.aspect < 0.8) {
        // Portrait : le mur entier doit tenir en largeur et au-dessus du panneau de commandes.
        const halfTan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
        const distance = Math.min(18, Math.max((width + 0.4) / (2 * halfTan * this.camera.aspect), (height + 0.4) / (2 * halfTan * 0.42)));
        const visible = 2 * distance * halfTan;
        const targetY = height / 2 - (0.5 - 0.29) * visible;
        this.camera.position.set(0, targetY, distance);
        this.controls.target.set(0, targetY, 0);
      } else {
        this.camera.position.set(0, height * 0.42, Math.max(7.2, height * 1.18));
        this.controls.target.set(0, height * 0.42, 0);
      }
    }
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }

      /** Construit le mur : boîte texturée, arêtes, joints de panneaux, rails latéraux, sol. */
  private buildWall(): void {
    const { width, height } = this.block.wall;
    const wallMaterial = new THREE.MeshStandardMaterial({
      color: this.block.style === 'spray' ? 0x40536b : this.block.style === 'psycho' ? 0x8ea9b8 : 0xaebdc9,
      roughness: 0.76,
      metalness: 0.06,
      map: this.wallTextures?.map ?? null,
      normalMap: this.wallTextures?.normalMap ?? null,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: this.wallTextures?.roughnessMap ?? null,
    });
    const wallGeometry = new THREE.BoxGeometry(width, height, 0.28);
    const wall = new THREE.Mesh(wallGeometry, wallMaterial);
    wall.position.set(0, height / 2, -0.15);
    wall.receiveShadow = true;
    wall.castShadow = true;
    this.wallGroup.add(wall);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(wallGeometry),
      new THREE.LineBasicMaterial({ color: 0x5d7184, transparent: true, opacity: 0.5 }),
    );
    edges.position.copy(wall.position);
    this.wallGroup.add(edges);

    const seamPositions: number[] = [];
    for (let x = -width / 2 + 1; x < width / 2; x += 1) {
      seamPositions.push(x, 0, 0.012, x, height, 0.012);
    }
    for (let y = 1; y < height; y += 1) {
      seamPositions.push(-width / 2, y, 0.012, width / 2, y, 0.012);
    }
    const seamGeometry = new THREE.BufferGeometry();
    seamGeometry.setAttribute('position', new THREE.Float32BufferAttribute(seamPositions, 3));
    this.wallGroup.add(new THREE.LineSegments(
      seamGeometry,
      new THREE.LineBasicMaterial({ color: 0x1d2c3a, transparent: true, opacity: 0.55 }),
    ));

    const railMaterial = new THREE.MeshStandardMaterial({ color: 0x263747, roughness: 0.62, metalness: 0.28 });
    for (const x of [-width / 2 - 0.035, width / 2 + 0.035]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, height + 0.12, 0.34), railMaterial);
      rail.position.set(x, height / 2, -0.13);
      rail.castShadow = true;
      rail.receiveShadow = true;
      this.wallGroup.add(rail);
    }

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({
        color: this.block.style === 'psycho' ? 0x17677e : 0x18232e,
        roughness: this.block.style === 'psycho' ? 0.22 : 0.9,
        metalness: this.block.style === 'psycho' ? 0.25 : 0,
        map: this.wallTextures?.map ?? null,
        normalMap: this.wallTextures?.normalMap ?? null,
        normalScale: new THREE.Vector2(0.4, 0.4),
        roughnessMap: this.wallTextures?.roughnessMap ?? null,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.08;
    floor.receiveShadow = true;
    this.wallGroup.add(floor);
  }

  private buildHoles(): void {
    const spacing = 0.22;
    const columns = Math.max(1, Math.floor(this.block.wall.width / spacing));
    const rows = Math.max(1, Math.floor(this.block.wall.height / spacing));
    const count = columns * rows;
    const geometry = new THREE.CylinderGeometry(0.02, 0.02, 0.016, 12);
    geometry.rotateX(Math.PI / 2);
    const material = new THREE.MeshStandardMaterial({ color: 0x354652, roughness: 0.82, metalness: 0.18 });
    const holes = new THREE.InstancedMesh(geometry, material, count);
    const rims = new THREE.InstancedMesh(
      new THREE.TorusGeometry(0.022, 0.003, 6, 12),
      new THREE.MeshStandardMaterial({ color: 0x536575, roughness: 0.5, metalness: 0.35 }),
      count,
    );
    let index = 0;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const x = -this.block.wall.width / 2 + spacing * (column + 0.5);
        const y = spacing * (row + 0.5);
        this.dummy.position.set(x, y, 0.006);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        holes.setMatrixAt(index, this.dummy.matrix);
        this.dummy.position.z = 0.015;
        this.dummy.updateMatrix();
        rims.setMatrixAt(index, this.dummy.matrix);
        index += 1;
      }
    }
    holes.instanceMatrix.needsUpdate = true;
    rims.instanceMatrix.needsUpdate = true;
    this.wallGroup.add(holes, rims);
  }

  private buildHolds(): void {
    const geometry = new THREE.DodecahedronGeometry(0.14, 1);
    const material = new THREE.MeshPhysicalMaterial({
      roughness: 0.48,
      metalness: 0.02,
      clearcoat: 0.22,
      clearcoatRoughness: 0.58,
      map: this.holdTextures?.map ?? null,
      normalMap: this.holdTextures?.normalMap ?? null,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: this.holdTextures?.roughnessMap ?? null,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, this.block.holds.length);
    const bases = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.09, 0.11, 0.035, 12),
      new THREE.MeshStandardMaterial({ color: 0x24333f, roughness: 0.72, metalness: 0.12 }),
      this.block.holds.length,
    );
    bases.geometry.rotateX(Math.PI / 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    bases.castShadow = true;
    bases.receiveShadow = true;
    this.holdIds = this.block.holds.map((hold) => hold.id);
    this.block.holds.forEach((hold, index) => {
      const shape = holdShapeScale[hold.type];
      const scale = {
        x: hold.scale.x * shape.x,
        y: hold.scale.y * shape.y,
        z: hold.scale.z * shape.z,
      };
      this.matrix.fromArray(composeTRS(hold.position, hold.rotation, scale));
      mesh.setMatrixAt(index, this.matrix);
      mesh.setColorAt(index, this.colorForHold(hold, index));
      this.matrix.fromArray(composeTRS(
        { x: hold.position.x, y: hold.position.y, z: hold.position.z - 0.055 },
        hold.rotation,
        { x: hold.scale.x, y: hold.scale.y, z: 1 },
      ));
      bases.setMatrixAt(index, this.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    bases.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.holdMesh = mesh;
    this.holdsGroup.add(bases, mesh);
  }

  private colorForHold(hold: HoldDefinition, index: number): THREE.Color {
    const color = new THREE.Color(holdColorHex(this.block.style, hold, index));
    color.lerp(new THREE.Color(0xf4ead9), hold.chalkWear * 0.35);
    return color;
  }

  refreshHoldColors(): void {
    if (!this.holdMesh) return;
    this.block.holds.forEach((hold, index) => this.holdMesh?.setColorAt(index, this.colorForHold(hold, index)));
    if (this.holdMesh.instanceColor) this.holdMesh.instanceColor.needsUpdate = true;
  }

  private buildVolumes(): void {
    for (const volume of this.block.volumes) {
      const geometry = new THREE.BoxGeometry(1, 1, 1);
      const material = new THREE.MeshStandardMaterial({
        color: volume.kind === 'devers' ? 0xef8354 : 0x6c9bd2,
        transparent: true,
        opacity: 0.28,
        roughness: 0.7,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.matrix.fromArray(composeTRS(volume.position, volume.rotation, volume.scale));
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.volumesGroup.add(mesh);
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry),
        new THREE.LineBasicMaterial({ color: 0xb9d7ff, transparent: true, opacity: 0.65 }),
      );
      edges.matrix.copy(mesh.matrix);
      edges.matrixAutoUpdate = false;
      this.volumesGroup.add(edges);
    }
  }

  private buildMarkers(): void {
    const addMarker = (holdId: string, color: number): void => {
      const hold = this.block.holds.find((entry) => entry.id === holdId);
      if (!hold) return;
      const marker = new THREE.Mesh(
        new THREE.TorusGeometry(0.19, 0.022, 8, 24),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }),
      );
      marker.position.set(hold.position.x, hold.position.y, hold.position.z + 0.17);
      this.markersGroup.add(marker);
    };
    this.block.start.hands.forEach((id) => addMarker(id, 0x71e6a4));
    this.block.start.feet.forEach((id) => addMarker(id, 0x71b7e6));
    this.block.top.hands.forEach((id) => addMarker(id, 0xf27b7b));
  }

  /** Construit les flèches de direction de traction optimale (ArrowHelper par prise). */
    private buildDirections(): void {
    for (const [index, hold] of this.block.holds.entries()) {
      const direction = new THREE.Vector3(hold.directionVector.x, hold.directionVector.y, hold.directionVector.z);
      if (direction.lengthSq() < 1e-6) direction.set(0, -1, 0);
      direction.normalize();
      const arrow = new THREE.ArrowHelper(
        direction,
        new THREE.Vector3(hold.position.x, hold.position.y, hold.position.z + 0.2),
        0.34,
        holdColorHex(this.block.style, hold, index),
        0.1,
        0.055,
      );
      this.directionsGroup.add(arrow);
    }
    this.directionsGroup.visible = false;
  }

    /** Active/désactive le mode Lecture (affiche directions, désactive drag membres). */
  setReadMode(enabled: boolean): void {
    this.readEnabled = enabled;
    this.applyVisibility();
  }

    /** Active/désactive le Route Setter (masque environnement, affiche rig). */
  setRouteSetter(enabled: boolean): void {
    this.routeEnabled = enabled;
    this.applyVisibility();
  }

    /**
     * Active/désactive le mode Test Physique.
     * Masque mur/prises/marqueurs, centre caméra sur le grimpeur, fige l'environnement.
     * @param enabled true = mode test, false = mode grimpe
     * @param state État du grimpeur pour centrer la caméra
     */
  setPhysicsMode(enabled: boolean, state: ClimberState): void {
    this.physicsMode = enabled;
    this.renderer.domElement.dataset.sceneMode = enabled ? 'physics' : 'climb';
    this.currentState = state;
    this.applyVisibility();
    this.resetCamera();
  }

    /** Définit le membre/buste sélectionné (surlignage emissif via rig). */
  setSelectedPart(selection: BodySelection): void {
    this.renderer.domElement.dataset.selectedPart = selection;
    this.rig.setSelection(selection);
  }

    /** Active/désactive la manipulation (drag) : désactive OrbitControls pendant le drag. */
  setManipulationActive(active: boolean): void {
    this.manipulationActive = active;
    this.controls.enabled = !active;
  }

    /** Retourne la position courante du CoM (ou position par défaut mode libre). */
  getBodyPosition(): Vec3 {
    return this.currentState ? copyVec3(this.currentState.com) : vec3(0, 1.6, 0.6);
  }

    /** Retourne la cible courante d'un membre (ou origine). */
  getLimbTarget(limbId: LimbId): Vec3 {
    return this.currentState ? copyVec3(this.currentState.limbs[limbId].target) : vec3();
  }

    /** Configure les modes d'entrée (play/read/route) et met à jour la visibilité. */
  setInputMode(playEnabled: boolean, readEnabled: boolean, routeEnabled: boolean): void {
    this.readEnabled = readEnabled;
    this.routeEnabled = routeEnabled;
    this.controls.enabled = !this.manipulationActive;
    this.applyVisibility();
    this.dragMarker.visible = this.dragMarker.visible && playEnabled && !routeEnabled;
  }

    /** Applique la visibilité des groupes selon les modes (physique, lecture, route setter). */
  private applyVisibility(): void {
    const environmentVisible = this.routeEnabled || !this.physicsMode;
    this.wallGroup.visible = environmentVisible;
    this.holdsGroup.visible = environmentVisible;
    this.volumesGroup.visible = environmentVisible;
    this.markersGroup.visible = environmentVisible;
    this.directionsGroup.visible = environmentVisible && (this.readEnabled || this.routeEnabled);
    this.rig.group.visible = !this.routeEnabled;
    this.comMarker.visible = environmentVisible && !this.routeEnabled;
    if (this.routeEnabled) this.dragMarker.visible = false;
  }

    /** Récupère la définition d'une prise par son ID. */
  getHold(holdId: string): HoldDefinition | undefined {
    return this.block.holds.find((hold) => hold.id === holdId);
  }

    /** Configure le raycaster pour des coordonnées écran (clientX, clientY). */
  private setRay(clientX: number, clientY: number): void {
    const bounds = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      -((clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

    /**
     * Picking principal : teste raycast sur prises (InstancedMesh) et rig (pickables).
     * Retourne le plus proche : prise > membre > torse > null.
     * @returns PickResult ou null
     */
  pick(clientX: number, clientY: number): PickResult {
    this.setRay(clientX, clientY);
    const holdHits = this.holdMesh && this.holdsGroup.visible ? this.raycaster.intersectObject(this.holdMesh, false) : [];
    const rigHits = this.rig.group.visible ? this.raycaster.intersectObjects([...this.rig.getPickables()], false) : [];
    const firstHold = holdHits[0];
    const firstRigHit = rigHits[0];
    if (firstHold && (!firstRigHit || firstHold.distance <= firstRigHit.distance)) {
      const holdId = firstHold.instanceId === undefined ? undefined : this.holdIds[firstHold.instanceId];
      return holdId ? { kind: 'hold', holdId } : null;
    }
    if (firstRigHit) {
      const limbId = firstRigHit.object.userData.limbId as LimbId | undefined;
      if (limbId) return { kind: 'limb', limbId };
      if (firstRigHit.object.userData.bodyPart) return { kind: 'torso' };
    }
    return null;
  }

    /**
     * Picking uniquement sur les prises (pour route setter).
     * @returns holdId ou null
     */
  pickHold(clientX: number, clientY: number): string | null {
    this.setRay(clientX, clientY);
    if (!this.holdMesh || !this.holdsGroup.visible) return null;
    const hit = this.raycaster.intersectObject(this.holdMesh, false)[0];
    if (!hit || hit.instanceId === undefined) return null;
    return this.holdIds[hit.instanceId] ?? null;
  }

    /**
     * Projette le pointeur sur le plan du mur (Z=0), clampé aux bornes du mur.
     * @param out Vec3 de sortie (muté)
     * @returns true si intersection trouvée
     */
  wallPoint(clientX: number, clientY: number, out: Vec3): boolean {
    this.setRay(clientX, clientY);
    const point = this.raycaster.ray.intersectPlane(this.wallPlane, this.intersection);
    if (!point) return false;
    out.x = clamp(point.x, -this.block.wall.width / 2, this.block.wall.width / 2);
    out.y = clamp(point.y, 0, this.block.wall.height);
    out.z = 0.025;
    return true;
  }

    /**
     * Projette le pointeur sur le plan du CoM (Z = -comZ), clampé aux bornes du mur.
     * Utilisé pour drag du buste.
     * @param out Vec3 de sortie (muté)
     * @returns true si intersection trouvée
     */
  bodyPoint(clientX: number, clientY: number, out: Vec3): boolean {
    this.setRay(clientX, clientY);
    this.bodyPlane.constant = -this.comZ;
    const point = this.raycaster.ray.intersectPlane(this.bodyPlane, this.intersection);
    if (!point) return false;
    out.x = clamp(point.x, -this.block.wall.width / 2, this.block.wall.width / 2);
    out.y = clamp(point.y, 0, this.block.wall.height);
    out.z = this.comZ;
    return true;
  }

    /**
     * Projette le pointeur sur un plan orienté face caméra passant par `origin`.
     * Utilisé en mode Test Physique pour drag membres/buste sans saut de posture.
     * @param origin Origine du plan (position actuelle du membre/CoM)
     * @param out Vec3 de sortie (muté)
     * @returns true si intersection trouvée
     */
  freePoint(clientX: number, clientY: number, origin: Vec3, out: Vec3): boolean {
    this.setRay(clientX, clientY);
    this.camera.getWorldDirection(this.dragPlaneNormal);
    this.dragPlaneOrigin.set(origin.x, origin.y, origin.z);
    this.dragPlane.setFromNormalAndCoplanarPoint(this.dragPlaneNormal, this.dragPlaneOrigin);
    const point = this.raycaster.ray.intersectPlane(this.dragPlane, this.intersection);
    if (!point) return false;
    out.x = point.x;
    out.y = point.y;
    out.z = point.z;
    return true;
  }

    /**
     * Affiche/masque le marqueur de drag (sphère) à une position.
     * Couleur : vert (valide), rouge (invalide), bleu (buste).
     * @param position Position du marqueur (null pour masquer)
     * @param valid true = vert, false = rouge
     * @param body true = bleu (buste), ignore `valid`
     */
  showDragMarker(position: Vec3 | null, valid = true, body = false): void {
    this.dragMarker.visible = position !== null;
    this.dragMarker.scale.setScalar(body ? 1.45 : 1);
    if (position) {
      this.dragMarker.position.set(position.x, position.y, position.z + 0.12);
      (this.dragMarker.material as THREE.MeshBasicMaterial).color.set(
        body ? 0x71b7e6 : valid ? 0x7df9c4 : 0xf27b7b,
      );
    }
  }

    /**
     * Met à jour la scène pour un frame : rig (IK visuel), marqueur CoM (couleur/taille selon slipRisk/resting),
     * caméra auto-suivi en mode physique, particules splash.
     * @param state État du grimpeur
     * @param frame PhysicsFrame (sortie stepPhysics)
     * @param deltaSeconds Temps écoulé (pour splash)
     */
  update(state: ClimberState, frame: PhysicsFrame, deltaSeconds = 1 / 60): void {
    this.currentState = state;
    this.comZ = state.com.z;

      // Caméra suit le grimpeur en mode physique
    if (this.physicsMode && !this.routeEnabled && !this.manipulationActive) {
      const dx = state.com.x - this.controls.target.x;
      const dy = state.com.y - this.controls.target.y;
      const dz = state.com.z - this.controls.target.z;
      this.controls.target.set(state.com.x, state.com.y, state.com.z);
      this.camera.position.x += dx;
      this.camera.position.y += dy;
      this.camera.position.z += dz;
    }

    this.rig.update(state);

      // Marqueur CoM : couleur = rouge (slipRisk>0.5), vert (resting), bleu (normal)
      // Taille = 1 + slipRisk * 0.45
    this.comMarker.position.set(state.com.x, state.com.y, 0.035);
    const material = this.comMarker.material as THREE.MeshBasicMaterial;
    material.color.set(frame.slipRisk > 0.5 ? 0xf27b7b : frame.resting ? 0x71e6a4 : 0x71e6c1);
    this.comMarker.scale.setScalar(1 + frame.slipRisk * 0.45);

      // Particules splash psicobloc
    if (this.splash) {
      const dt = clamp(deltaSeconds, 0, 0.05);
      this.splashLife -= dt;
      const positions = this.splash.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i += 1) {
          this.splashVelocities[i * 3 + 1] -= 9.81 * dt;  // gravité
        positions.setXYZ(
          i,
          positions.getX(i) + this.splashVelocities[i * 3] * dt,
          positions.getY(i) + this.splashVelocities[i * 3 + 1] * dt,
          positions.getZ(i) + this.splashVelocities[i * 3 + 2] * dt,
        );
      }
      positions.needsUpdate = true;
      if (this.splashLife <= 0) {
        this.scene.remove(this.splash);
        this.splash.geometry.dispose();
        (this.splash.material as THREE.Material).dispose();
        this.splash = null;
      }
    }
  }

  /** Déclenche l'animation de splash (particules) à une position. Style psycho uniquement. */
    spawnSplash(position: Vec3): void {
    if (this.block.style !== 'psycho' || this.splash) return;
    const count = 48;
    const positions = new Float32Array(count * 3);
    this.splashVelocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = position.x;
      positions[i * 3 + 1] = 0.05;
      positions[i * 3 + 2] = position.z;
      this.splashVelocities[i * 3] = (Math.random() - 0.5) * 2;
      this.splashVelocities[i * 3 + 1] = Math.random() * 3 + 1;
      this.splashVelocities[i * 3 + 2] = (Math.random() - 0.5) * 2;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.splash = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ color: 0x8ce8ff, size: 0.055, transparent: true, opacity: 0.85 }),
    );
    this.splashLife = 2;
    this.scene.add(this.splash);
  }

    /** Rend un frame : met à jour contrôles + composer (RenderPass + SSAO + OutputPass). */
  render(): void {
    this.controls.update();
    this.composer.render();
  }

    /** Redimensionne renderer, composer, caméra selon la taille du container. */
  resize(): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height, false);
    this.composer.setSize(width, height);
    const wasPortrait = this.camera.aspect < 0.8;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    // Recadrer au changement d'orientation du téléphone.
    if (wasPortrait !== this.camera.aspect < 0.8) this.resetCamera();
  }

  /** Nettoie toutes les ressources Three.js (textures, geometries, materials, controls, renderer). */
    dispose(): void {
    this.environmentTarget?.dispose();
    this.scene.environment = null;
    this.wallTextures?.map.dispose();
    this.wallTextures?.normalMap.dispose();
    this.wallTextures?.roughnessMap.dispose();
    this.holdTextures?.map.dispose();
    this.holdTextures?.normalMap.dispose();
    this.holdTextures?.roughnessMap.dispose();
    this.composer.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
