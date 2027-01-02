import * as THREE from 'three';
import type { BodySelection, ClimberState } from '../../domain/types';
import { buildBodyGeometry, REGIONS, type Region } from './mesh';
import { poseSkeleton } from './pose';
import { Skeleton } from './skeleton';

export { DOF_COUNT, JOINTS, Skeleton } from './skeleton';

/** Écartement des membres pendant la liaison, pour que la peau ne se soude pas au tronc. */
const BIND_ABDUCTION = { arm: 0.62, leg: 0.1 };

/** Zones cliquables : capsules invisibles tendues entre deux articulations. */
function pickZones(): [Region, string, string, number][] {
  const zones: [Region, string, string, number][] = [['torso', 'pelvis', 'neck', 0.15], ['torso', 'neck', 'head', 0.1]];
  for (const side of ['left', 'right'] as const) {
    zones.push(
      [`${side}Hand`, `${side}Shoulder`, `${side}Elbow`, 0.055],
      [`${side}Hand`, `${side}Elbow`, `${side}Wrist`, 0.055],
      [`${side}Hand`, `${side}Wrist`, `${side}_middle2`, 0.065],
      [`${side}Foot`, `${side}Hip`, `${side}Knee`, 0.085],
      [`${side}Foot`, `${side}Knee`, `${side}Ankle`, 0.07],
      [`${side}Foot`, `${side}Ankle`, `${side}Toes`, 0.075],
    );
  }
  return zones;
}

export class Climber {
  readonly group = new THREE.Group();
  readonly skeleton = new Skeleton();
  readonly mesh: THREE.SkinnedMesh;
  private readonly materials: THREE.MeshStandardMaterial[];
  private readonly zones: { mesh: THREE.Mesh; from: string; to: string }[] = [];

  constructor() {
    const { skeleton } = this;
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? -1 : 1;
      const shoulder = skeleton.bone(`${side}Shoulder`);
      shoulder.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), s * BIND_ABDUCTION.arm);
      skeleton.setDof(`${side}Hip`, 'abduction', BIND_ABDUCTION.leg);
    }
    skeleton.root.updateMatrixWorld(true);

    const geometry = buildBodyGeometry(skeleton);
    this.materials = REGIONS.map(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.02 }));
    this.mesh = new THREE.SkinnedMesh(geometry, this.materials);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.add(skeleton.root);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton([...skeleton.bones.values()]));
    this.group.add(this.mesh);

    for (const [region, from, to, radius] of pickZones()) {
      const zone = new THREE.Mesh(new THREE.CapsuleGeometry(radius, 1, 4, 8));
      zone.visible = false;
      if (region === 'torso') zone.userData.bodyPart = true;
      else zone.userData.limbId = region;
      this.group.add(zone);
      this.zones.push({ mesh: zone, from, to });
    }
    this.setSelection('leftHand');
  }

  setSelection(selection: BodySelection): void {
    REGIONS.forEach((region, i) => {
      const selected = region === selection;
      this.materials[i].emissive.set(selected ? 0x2f9c7c : 0x000000);
      this.materials[i].emissiveIntensity = selected ? 0.55 : 0;
    });
  }

  getPickables(): readonly THREE.Mesh[] {
    return this.zones.map((zone) => zone.mesh);
  }

  update(state: ClimberState): void {
    poseSkeleton(this.skeleton, state);
    this.skeleton.root.updateMatrixWorld(true);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (const { mesh, from, to } of this.zones) {
      this.group.worldToLocal(this.skeleton.bone(from).getWorldPosition(a));
      this.group.worldToLocal(this.skeleton.bone(to).getWorldPosition(b));
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      b.sub(a);
      mesh.scale.set(1, Math.max(0.05, b.length()), 1);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.normalize());
      mesh.updateMatrixWorld();
    }
  }
}
