import * as THREE from 'three';
import { solveTwoBoneIK } from '../core/ik';
import type { ClimberState, LimbId, Vec3 } from '../domain/types';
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

export class ClimberRig {
  readonly group = new THREE.Group();
  private readonly pickables: THREE.Mesh[] = [];
  private readonly limbs: Record<LimbId, LimbVisual>;
  private readonly torso: THREE.Mesh;
  private readonly pelvis: THREE.Mesh;
  private readonly chest: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly pelvisPosition = vec3();
  private readonly chestPosition = vec3();
  private readonly headPosition = vec3();

  constructor() {
    const skin = new THREE.MeshStandardMaterial({ color: 0xc98e6b, roughness: 0.72 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0xef6a4c, roughness: 0.58 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x243b53, roughness: 0.82 });
    const jointMaterial = new THREE.MeshStandardMaterial({ color: 0x17212b, roughness: 0.8 });
    const sphereGeometry = new THREE.SphereGeometry(1, 12, 8);
    const armGeometry = new THREE.CylinderGeometry(0.052, 0.052, 1, 8);
    const legGeometry = new THREE.CylinderGeometry(0.068, 0.068, 1, 8);

    this.torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 1, 12), shirt);
    this.pelvis = new THREE.Mesh(sphereGeometry, pants);
    this.chest = new THREE.Mesh(sphereGeometry, shirt);
    this.head = new THREE.Mesh(sphereGeometry, skin);
    this.group.add(this.torso, this.pelvis, this.chest, this.head);
    for (const mesh of [this.torso, this.pelvis, this.chest, this.head]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }

    const makeLimb = (id: LimbId, hand: boolean, side: number): LimbVisual => {
      const material = hand ? skin : pants;
      const geometry = hand ? armGeometry : legGeometry;
      const upper = new THREE.Mesh(geometry, material);
      const lower = new THREE.Mesh(geometry, material);
      const joint = new THREE.Mesh(sphereGeometry, jointMaterial);
      const end = new THREE.Mesh(sphereGeometry, hand ? skin : jointMaterial);
      for (const mesh of [upper, lower, joint, end]) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.limbId = id;
        this.pickables.push(mesh);
        this.group.add(mesh);
      }
      joint.scale.setScalar(hand ? 0.065 : 0.085);
      end.scale.set(hand ? 0.075 : 0.09, hand ? 0.075 : 0.055, hand ? 0.075 : 0.13);
      return {
        upper,
        lower,
        joint,
        end,
        root: vec3(side * 0.2, 0, 0.5),
        jointPosition: vec3(),
        endPosition: vec3(),
        bend: vec3(side, hand ? 0.1 : -0.1, 1),
      };
    };

    this.limbs = {
      leftHand: makeLimb('leftHand', true, -1),
      rightHand: makeLimb('rightHand', true, 1),
      leftFoot: makeLimb('leftFoot', false, -1),
      rightFoot: makeLimb('rightFoot', false, 1),
    };
  }

  getPickables(): readonly THREE.Mesh[] {
    return this.pickables;
  }

  update(state: ClimberState): void {
    const com = state.com;
    setVec3(this.pelvisPosition, com.x, com.y - 0.18, com.z + 0.08);
    setVec3(this.chestPosition, com.x, com.y + 0.25, com.z + 0.04);
    setVec3(this.headPosition, com.x, com.y + 0.52, com.z + 0.04);
    setSegment(this.torso, this.pelvisPosition, this.chestPosition);
    placeSphere(this.pelvis, this.pelvisPosition, 0.16);
    placeSphere(this.chest, this.chestPosition, 0.17);
    placeSphere(this.head, this.headPosition, 0.13);

    for (const id of limbIds) {
      const visual = this.limbs[id];
      const hand = id === 'leftHand' || id === 'rightHand';
      const side = id === 'leftHand' || id === 'leftFoot' ? -1 : 1;
      setVec3(
        visual.root,
        com.x + side * (hand ? 0.22 : 0.14),
        com.y + (hand ? 0.25 : -0.14),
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
      placeSphere(visual.joint, visual.jointPosition, hand ? 0.065 : 0.085);
      visual.end.position.set(visual.endPosition.x, visual.endPosition.y, visual.endPosition.z);
    }
  }
}
