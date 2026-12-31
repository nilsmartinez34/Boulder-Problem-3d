import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { composeTRS } from '../domain/matrix';
import type { BoulderDefinition, ClimberState, HoldDefinition, LimbId, PhysicsFrame, Vec3 } from '../domain/types';
import { clamp } from '../core/math';
import { ClimberRig } from './rig';
import { holdColorHex } from './palette';
import { createWallTextureSet, createHoldTextureSet, type ProceduralTextureSet } from './proceduralTextures';

export type PickResult =
  | { kind: 'hold'; holdId: string }
  | { kind: 'limb'; limbId: LimbId }
  | null;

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

export class BoulderScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly rig = new ClimberRig();
  private readonly container: HTMLElement;
  private block: BoulderDefinition;
  private readonly wallGroup = new THREE.Group();
  private readonly holdsGroup = new THREE.Group();
  private readonly volumesGroup = new THREE.Group();
  private readonly markersGroup = new THREE.Group();
  private readonly directionsGroup = new THREE.Group();
  private holdMesh: THREE.InstancedMesh | null = null;
  private holdIds: string[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly wallPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private readonly intersection = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly dummy = new THREE.Object3D();
  private readonly dragMarker: THREE.Mesh;
  private readonly comMarker: THREE.Mesh;
  private splash: THREE.Points | null = null;
  private splashVelocities = new Float32Array(0);
  private splashLife = 0;
  private wallTextures: ProceduralTextureSet | null = null;
  private holdTextures: ProceduralTextureSet | null = null;
  private composer: EffectComposer;
  private ssaoPass: SSAOPass;

  constructor(container: HTMLElement, block: BoulderDefinition) {
    this.container = container;
    this.block = block;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.id = 'game-canvas';
    this.renderer.domElement.dataset.engine = 'three.js';
    this.renderer.domElement.dataset.renderStatus = 'ready';
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 100);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 20;
    this.controls.maxPolarAngle = Math.PI * 0.82;

    this.scene.background = new THREE.Color(0x101923);
    this.scene.fog = new THREE.FogExp2(0x101923, 0.035);
    this.scene.add(this.wallGroup, this.holdsGroup, this.volumesGroup, this.markersGroup, this.directionsGroup, this.rig.group);
    this.addLights();

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ssaoPass = new SSAOPass(this.scene, this.camera, 512, 512);
    this.ssaoPass.kernelRadius = 8;
    this.ssaoPass.minDistance = 0.005;
    this.ssaoPass.maxDistance = 0.1;
    this.composer.addPass(this.ssaoPass);
    this.composer.addPass(new OutputPass());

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

  private addLights(): void {
    const hemisphere = new THREE.HemisphereLight(0xc9e6ff, 0x26303b, 1.5);
    this.scene.add(hemisphere);
    const key = new THREE.DirectionalLight(0xffe5c4, 3.2);
    key.position.set(-3, 7, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 20;
    key.shadow.camera.left = -5;
    key.shadow.camera.right = 5;
    key.shadow.camera.top = 9;
    key.shadow.camera.bottom = -2;
    key.shadow.bias = -0.0004;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x5ea4ff, 1.1);
    rim.position.set(4, 3, -2);
    this.scene.add(rim);
  }

  setBlock(block: BoulderDefinition, resetCamera = false): void {
    this.block = block;
    this.renderer.domElement.dataset.holdCount = String(block.holds.length);
    this.renderer.domElement.dataset.blockStyle = block.style;
    this.wallTextures?.map.dispose();
    this.wallTextures?.normalMap.dispose();
    this.wallTextures?.roughnessMap.dispose();
    this.holdTextures?.map.dispose();
    this.holdTextures?.normalMap.dispose();
    this.holdTextures?.roughnessMap.dispose();
    this.wallTextures = createWallTextureSet(block.style);
    this.holdTextures = createHoldTextureSet(block.style === 'spray' ? 123 : block.style === 'psycho' ? 456 : 789);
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
    this.rig.group.visible = true;
    if (resetCamera) this.resetCamera();
  }

  resetCamera(): void {
    const height = this.block.wall.height;
    this.camera.position.set(0, height * 0.48, Math.max(6, height * 1.05));
    this.controls.target.set(0, height * 0.48, 0);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }

  private buildWall(): void {
    const { width, height } = this.block.wall;
    const wallMaterial = new THREE.MeshStandardMaterial({
      color: this.block.style === 'spray' ? 0x40536b : this.block.style === 'psycho' ? 0x8ea9b8 : 0xaebdc9,
      roughness: 0.82,
      metalness: 0.04,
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
    const geometry = new THREE.CylinderGeometry(0.018, 0.018, 0.012, 8);
    geometry.rotateX(Math.PI / 2);
    const material = new THREE.MeshStandardMaterial({ color: 0x536575, roughness: 0.9 });
    const holes = new THREE.InstancedMesh(geometry, material, columns * rows);
    let index = 0;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        this.dummy.position.set(
          -this.block.wall.width / 2 + spacing * (column + 0.5),
          spacing * (row + 0.5),
          0.006,
        );
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        holes.setMatrixAt(index, this.dummy.matrix);
        index += 1;
      }
    }
    holes.instanceMatrix.needsUpdate = true;
    this.wallGroup.add(holes);
  }

  private buildHolds(): void {
    const geometry = new THREE.DodecahedronGeometry(0.14, 0);
    const material = new THREE.MeshStandardMaterial({
      roughness: 0.56,
      metalness: 0.03,
      map: this.holdTextures?.map ?? null,
      normalMap: this.holdTextures?.normalMap ?? null,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughnessMap: this.holdTextures?.roughnessMap ?? null,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, this.block.holds.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.holdIds = this.block.holds.map((hold) => hold.id);
    this.block.holds.forEach((hold, index) => {
      this.matrix.fromArray(composeTRS(hold.position, hold.rotation, hold.scale));
      mesh.setMatrixAt(index, this.matrix);
      mesh.setColorAt(index, this.colorForHold(hold, index));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.holdMesh = mesh;
    this.holdsGroup.add(mesh);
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

  setReadMode(enabled: boolean): void {
    this.controls.enabled = enabled;
    this.directionsGroup.visible = enabled;
  }

  setRouteSetter(enabled: boolean): void {
    this.controls.enabled = enabled;
    this.rig.group.visible = !enabled;
    this.directionsGroup.visible = enabled;
  }

  setInputMode(playEnabled: boolean, readEnabled: boolean, routeEnabled: boolean): void {
    this.controls.enabled = readEnabled || routeEnabled;
    this.directionsGroup.visible = readEnabled || routeEnabled;
    this.rig.group.visible = !routeEnabled;
    this.dragMarker.visible = this.dragMarker.visible && playEnabled;
  }

  getHold(holdId: string): HoldDefinition | undefined {
    return this.block.holds.find((hold) => hold.id === holdId);
  }

  private setRay(clientX: number, clientY: number): void {
    const bounds = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      -((clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  pick(clientX: number, clientY: number): PickResult {
    this.setRay(clientX, clientY);
    const holdHits = this.holdMesh ? this.raycaster.intersectObject(this.holdMesh, false) : [];
    const limbHits = this.raycaster.intersectObjects([...this.rig.getPickables()], false);
    const firstHold = holdHits[0];
    const firstLimb = limbHits[0];
    if (firstHold && (!firstLimb || firstHold.distance <= firstLimb.distance)) {
      const holdId = firstHold.instanceId === undefined ? undefined : this.holdIds[firstHold.instanceId];
      return holdId ? { kind: 'hold', holdId } : null;
    }
    if (firstLimb) return { kind: 'limb', limbId: firstLimb.object.userData.limbId as LimbId };
    return null;
  }

  pickHold(clientX: number, clientY: number): string | null {
    const result = this.pick(clientX, clientY);
    return result?.kind === 'hold' ? result.holdId : null;
  }

  wallPoint(clientX: number, clientY: number, out: Vec3): boolean {
    this.setRay(clientX, clientY);
    const point = this.raycaster.ray.intersectPlane(this.wallPlane, this.intersection);
    if (!point) return false;
    out.x = clamp(point.x, -this.block.wall.width / 2, this.block.wall.width / 2);
    out.y = clamp(point.y, 0, this.block.wall.height);
    out.z = 0.025;
    return true;
  }

  showDragMarker(position: Vec3 | null, valid = true): void {
    this.dragMarker.visible = position !== null;
    if (position) {
      this.dragMarker.position.set(position.x, position.y, position.z + 0.12);
      (this.dragMarker.material as THREE.MeshBasicMaterial).color.set(valid ? 0x7df9c4 : 0xf27b7b);
    }
  }

  update(state: ClimberState, frame: PhysicsFrame, deltaSeconds = 1 / 60): void {
    this.rig.update(state);
    this.comMarker.position.set(state.com.x, state.com.y, 0.035);
    const material = this.comMarker.material as THREE.MeshBasicMaterial;
    material.color.set(frame.slipRisk > 0.5 ? 0xf27b7b : frame.resting ? 0x71e6a4 : 0x71e6c1);
    this.comMarker.scale.setScalar(1 + frame.slipRisk * 0.45);
    if (this.splash) {
      const dt = clamp(deltaSeconds, 0, 0.05);
      this.splashLife -= dt;
      const positions = this.splash.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < positions.count; i += 1) {
        this.splashVelocities[i * 3 + 1] -= 9.81 * dt;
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

  render(): void {
    this.controls.update();
    this.composer.render();
  }

  resize(): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height, false);
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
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
