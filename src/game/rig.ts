import * as THREE from 'three';
import { solveTwoBoneIK } from '../core/ik';
import type { BodySelection, ClimberState, LimbId, Vec3 } from '../domain/types';
import { vec3 } from '../core/math';

interface LimbVisual {
  upper: THREE.Mesh;
  lower: THREE.Mesh;
  joint: THREE.Mesh;
  end: THREE.Mesh;
  root: Vec3;
  jointPosition: Vec3;
  endPosition: Vec3;
  bend: Vec3;
}

const limbIds: readonly LimbId[] = ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'];
const up = new THREE.Vector3(0, 1, 0);
const segmentStart = new THREE.Vector3();
const segmentEnd = new THREE.Vector3();
const segmentDirection = new THREE.Vector3();

function setSegment(mesh: THREE.Mesh, a: Vec3, b: Vec3, thickness = 1): void {
  segmentStart.set(a.x, a.y, a.z);
  segmentEnd.set(b.x, b.y, b.z);
  segmentDirection.subVectors(segmentEnd, segmentStart);
  const length = segmentDirection.length();
  if (length < 1e-6) return;
  segmentDirection.normalize();
  mesh.position.copy(segmentStart).add(segmentEnd).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(up, segmentDirection);
  mesh.scale.set(thickness, length, thickness);
}

function setVec3(target: Vec3, x: number, y: number, z: number): void {
  target.x = x;
  target.y = y;
  target.z = z;
}

function placeSphere(mesh: THREE.Mesh, position: Vec3, radius: number): void {
  mesh.position.set(position.x, position.y, position.z);
  mesh.scale.setScalar(radius);
}

function placeEllipsoid(mesh: THREE.Mesh, position: Vec3, x: number, y: number, z: number): void {
  mesh.position.set(position.x, position.y, position.z);
  mesh.scale.set(x, y, z);
}

export class ClimberRig {
  readonly group = new THREE.Group();
  private readonly pickables: THREE.Mesh[] = [];
  private readonly limbs: Record<LimbId, LimbVisual>;
  private readonly torso: THREE.Mesh;
  private readonly pelvis: THREE.Mesh;
  private readonly chest: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly hair: THREE.Mesh;
  private readonly pelvisPosition = vec3();
  private readonly chestPosition = vec3();
  private readonly headPosition = vec3();
  private selection: BodySelection = 'leftHand';

  constructor() {
    const skin = new THREE.MeshStandardMaterial({ color: 0xd99a78, roughness: 0.68 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0xf26b4f, roughness: 0.52 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x243b53, roughness: 0.78 });
    const shoe = new THREE.MeshStandardMaterial({ color: 0x111923, roughness: 0.62 });
    const hairMaterial = new THREE.MeshStandardMaterial({ color: 0x302820, roughness: 0.9 });
    const sphereGeometry = new THREE.SphereGeometry(1, 16, 12);
    const armGeometry = new THREE.CapsuleGeometry(0.052, 0.896, 4, 12);
    const legGeometry = new THREE.CapsuleGeometry(0.068, 0.864, 4, 12);
    const torsoGeometry = new THREE.CapsuleGeometry(0.16, 0.68, 4, 16);

    this.torso = new THREE.Mesh(torsoGeometry, shirt);
    this.pelvis = new THREE.Mesh(sphereGeometry, pants);
    this.chest = new THREE.Mesh(sphereGeometry, shirt);
    this.head = new THREE.Mesh(sphereGeometry, skin);
    this.hair = new THREE.Mesh(
      new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      hairMaterial,
    );
    this.group.add(this.torso, this.pelvis, this.chest, this.head, this.hair);
    for (const mesh of [this.torso, this.pelvis, this.chest, this.head, this.hair]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    for (const mesh of [this.torso, this.pelvis, this.chest]) {
      mesh.material = (mesh.material as THREE.MeshStandardMaterial).clone();
      mesh.userData.bodyPart = true;
      this.pickables.push(mesh);
    }

    const makeLimb = (id: LimbId, hand: boolean, side: number): LimbVisual => {
      const material = hand ? skin : pants;
      const geometry = hand ? armGeometry : legGeometry;
      const upper = new THREE.Mesh(geometry, material);
      const lower = new THREE.Mesh(geometry, material);
      const joint = new THREE.Mesh(sphereGeometry, material);
      const end = new THREE.Mesh(sphereGeometry, hand ? skin : shoe);
      for (const mesh of [upper, lower, joint, end]) {
        mesh.material = (mesh.material as THREE.MeshStandardMaterial).clone();
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.limbId = id;
        this.pickables.push(mesh);
        this.group.add(mesh);
      }
      return {
        upper,
        lower,
        joint,
        end,
        root: vec3(side * 0.2, 0, 0.5),
        jointPosition: vec3(),
        endPosition: vec3(),
        bend: vec3(side * 1.2, hand ? 0.25 : -0.35, 1),
      };
    };

    this.limbs = {
      leftHand: makeLimb('leftHand', true, -1),
      rightHand: makeLimb('rightHand', true, 1),
      leftFoot: makeLimb('leftFoot', false, -1),
      rightFoot: makeLimb('rightFoot', false, 1),
    };
    this.setSelection(this.selection);
  }

  setSelection(selection: BodySelection): void {
    this.selection = selection;
    for (const mesh of this.pickables) {
      const selected = selection === 'torso'
        ? mesh.userData.bodyPart === true
        : mesh.userData.limbId === selection;
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.emissive.set(selected ? 0x71e6c1 : 0x000000);
      material.emissiveIntensity = selected ? 0.65 : 0;
    }
  }

  getPickables(): readonly THREE.Mesh[] {
    return this.pickables;
  }

  update(state: ClimberState): void {
    const com = state.com;
    const hipShift = state.hipRotation * 0.06;
    setVec3(this.pelvisPosition, com.x + hipShift, com.y - 0.18, com.z + 0.08);
    setVec3(this.chestPosition, com.x - hipShift * 0.5, com.y + 0.25, com.z + 0.04);
    setVec3(this.headPosition, com.x - hipShift * 0.7, com.y + 0.52, com.z + 0.04);
    setSegment(this.torso, this.pelvisPosition, this.chestPosition);
    placeEllipsoid(this.pelvis, this.pelvisPosition, 0.17, 0.13, 0.14);
    placeEllipsoid(this.chest, this.chestPosition, 0.18, 0.16, 0.14);
    placeSphere(this.head, this.headPosition, 0.13);
    this.hair.position.set(this.headPosition.x, this.headPosition.y + 0.075, this.headPosition.z - 0.015);
    this.hair.scale.set(0.135, 0.09, 0.135);
    this.hair.rotation.z = -state.hipRotation * 0.12;

    for (const id of limbIds) {
      const visual = this.limbs[id];
      const hand = id === 'leftHand' || id === 'rightHand';
      const side = id === 'leftHand' || id === 'leftFoot' ? -1 : 1;
      setVec3(
        visual.root,
        com.x + side * (hand ? 0.22 : 0.14) + (hand ? -hipShift * 0.5 : hipShift),
        com.y + (hand ? 0.28 : -0.14),
        com.z + 0.04,
      );
      solveTwoBoneIK(
        visual.root,
        state.limbs[id].target,
        hand ? 0.52 : 0.58,
        hand ? 0.52 : 0.58,
        visual.bend,
        visual.jointPosition,
        visual.endPosition,
      );
      setSegment(visual.upper, visual.root, visual.jointPosition);
      setSegment(visual.lower, visual.jointPosition, visual.endPosition);
      placeSphere(visual.joint, visual.jointPosition, hand ? 0.058 : 0.075);
      visual.end.position.set(visual.endPosition.x, visual.endPosition.y, visual.endPosition.z);
      if (hand) {
        visual.end.scale.set(0.075, 0.09, 0.055);
        visual.end.quaternion.setFromUnitVectors(up, segmentDirection);
      } else {
        visual.end.position.z += 0.045;
        visual.end.scale.set(0.11, 0.065, 0.19);
        visual.end.quaternion.identity();
      }
    }
  }
}
