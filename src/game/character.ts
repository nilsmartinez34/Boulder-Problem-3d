import * as THREE from 'three';
import { solveTwoBoneIK } from '../core/ik';
import type { BodySelection, ClimberState, LimbId, Vec3 } from '../domain/types';
import { vec3, lerp, clamp } from '../core/math';

/**
 * Personnage réaliste avec mesh skinné (skeletal animation).
 * Proportions anthropométriques, mains/pieds détaillés, visage expressif.
 * Remplace l'ancien système de capsules par une géométrie unique déformée par skeleton.
 *
 * @module game/character
 */

// ============================================================================
// PROPORTIONS ANTHROPOMÉTRIQUES (mètres, homme 1.75m ~ 70kg)
// ============================================================================

const BONE_LENGTHS = {
  // Bras
  upperArm: 0.32,    // Épaule → Coude
  lowerArm: 0.26,    // Coude → Poignet
  hand: 0.19,        // Poignet → Bout doigts
  // Jambes
  upperLeg: 0.42,    // Hanche → Genou
  lowerLeg: 0.38,    // Genou → Cheville
  foot: 0.12,        // Cheville → Bout orteils
  // Tronc
  pelvisHeight: 0.18,
  spineHeight: 0.28,
  neckHeight: 0.12,
  headHeight: 0.23,
  // Largeurs
  shoulderWidth: 0.42,
  hipWidth: 0.32,
  torsoDepth: 0.20,
} as const;

const BONE_NAMES = {
  // Racine
  root: 'root',
  pelvis: 'pelvis',
  spine1: 'spine1',
  spine2: 'spine2',
  neck: 'neck',
  head: 'head',
  // Bras gauche
  leftClavicle: 'leftClavicle',
  leftUpperArm: 'leftUpperArm',
  leftLowerArm: 'leftLowerArm',
  leftHand: 'leftHand',
  leftThumb1: 'leftThumb1', leftThumb2: 'leftThumb2', leftThumb3: 'leftThumb3',
  leftIndex1: 'leftIndex1', leftIndex2: 'leftIndex2', leftIndex3: 'leftIndex3',
  leftMiddle1: 'leftMiddle1', leftMiddle2: 'leftMiddle2', leftMiddle3: 'leftMiddle3',
  leftRing1: 'leftRing1', leftRing2: 'leftRing2', leftRing3: 'leftRing3',
  leftPinky1: 'leftPinky1', leftPinky2: 'leftPinky2', leftPinky3: 'leftPinky3',
  // Bras droit
  rightClavicle: 'rightClavicle',
  rightUpperArm: 'rightUpperArm',
  rightLowerArm: 'rightLowerArm',
  rightHand: 'rightHand',
  rightThumb1: 'rightThumb1', rightThumb2: 'rightThumb2', rightThumb3: 'rightThumb3',
  rightIndex1: 'rightIndex1', rightIndex2: 'rightIndex2', rightIndex3: 'rightIndex3',
  rightMiddle1: 'rightMiddle1', rightMiddle2: 'rightMiddle2', rightMiddle3: 'rightMiddle3',
  rightRing1: 'rightRing1', rightRing2: 'rightRing2', rightRing3: 'rightRing3',
  rightPinky1: 'rightPinky1', rightPinky2: 'rightPinky2', rightPinky3: 'rightPinky3',
  // Jambes
  leftUpperLeg: 'leftUpperLeg',
  leftLowerLeg: 'leftLowerLeg',
  leftFoot: 'leftFoot',
  leftToes: 'leftToes',
  rightUpperLeg: 'rightUpperLeg',
  rightLowerLeg: 'rightLowerLeg',
  rightFoot: 'rightFoot',
  rightToes: 'rightToes',
} as const;

type BoneName = typeof BONE_NAMES[keyof typeof BONE_NAMES];

// ============================================================================
// SQUELETTE PROCÉDURAL
// ============================================================================

interface Bone {
  name: BoneName;
  parent: BoneName | null;
  length: number;
  restPosition: THREE.Vector3;    // Position locale par rapport au parent
  restRotation: THREE.Quaternion; // Rotation locale au repos
  currentPosition: THREE.Vector3; // Position mondiale calculée
  currentRotation: THREE.Quaternion;
  children: BoneName[];
  // Contraintes IK
  ikTarget?: THREE.Vector3;
  ikHint?: THREE.Vector3;
  ikEnabled: boolean;
  // Limites articulaires (radians)
  minRotation?: THREE.Euler;
  maxRotation?: THREE.Euler;
}

function createSkeleton(): Map<BoneName, Bone> {
  const bones = new Map<BoneName, Bone>();

  const addBone = (name: BoneName, parent: BoneName | null, length: number, localPos: THREE.Vector3, localRot = new THREE.Quaternion()) => {
    const bone: Bone = {
      name,
      parent,
      length,
      restPosition: localPos.clone(),
      restRotation: localRot.clone(),
      currentPosition: new THREE.Vector3(),
      currentRotation: new THREE.Quaternion(),
      children: [],
      ikEnabled: false,
    };
    bones.set(name, bone);
    if (parent) bones.get(parent)!.children.push(name);
  };

  const Y_UP = new THREE.Vector3(0, 1, 0);
  const Z_FWD = new THREE.Vector3(0, 0, 1);

  // Racine (centre du bassin)
  addBone(BONE_NAMES.root, null, 0, new THREE.Vector3(0, 0, 0));

  // Bassin
  addBone(BONE_NAMES.pelvis, BONE_NAMES.root, BONE_LENGTHS.pelvisHeight,
    new THREE.Vector3(0, BONE_LENGTHS.pelvisHeight * 0.5, 0));

  // Colonne vertébrale
  addBone(BONE_NAMES.spine1, BONE_NAMES.pelvis, BONE_LENGTHS.spineHeight * 0.5,
    new THREE.Vector3(0, BONE_LENGTHS.spineHeight * 0.5, 0));
  addBone(BONE_NAMES.spine2, BONE_NAMES.spine1, BONE_LENGTHS.spineHeight * 0.5,
    new THREE.Vector3(0, BONE_LENGTHS.spineHeight * 0.5, 0));

  // Cou
  addBone(BONE_NAMES.neck, BONE_NAMES.spine2, BONE_LENGTHS.neckHeight,
    new THREE.Vector3(0, BONE_LENGTHS.neckHeight, 0));

  // Tête
  addBone(BONE_NAMES.head, BONE_NAMES.neck, BONE_LENGTHS.headHeight,
    new THREE.Vector3(0, BONE_LENGTHS.headHeight * 0.5, 0));

  // === BRAS GAUCHE ===
  // Clavicule
  addBone(BONE_NAMES.leftClavicle, BONE_NAMES.spine2, 0.06,
    new THREE.Vector3(-BONE_LENGTHS.shoulderWidth * 0.5, 0, 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -Math.PI / 6)));

  // Bras supérieur
  addBone(BONE_NAMES.leftUpperArm, BONE_NAMES.leftClavicle, BONE_LENGTHS.upperArm,
    new THREE.Vector3(-BONE_LENGTHS.upperArm, 0, 0));

  // Avant-bras
  addBone(BONE_NAMES.leftLowerArm, BONE_NAMES.leftUpperArm, BONE_LENGTHS.lowerArm,
    new THREE.Vector3(-BONE_LENGTHS.lowerArm, 0, 0));

  // Main
  addBone(BONE_NAMES.leftHand, BONE_NAMES.leftLowerArm, BONE_LENGTHS.hand,
    new THREE.Vector3(-BONE_LENGTHS.hand, 0, 0));

  // Doigts gauche (simplifiés : 3 phalanges par doigt)
  const fingerBases = [
    { name: BONE_NAMES.leftThumb1, pos: new THREE.Vector3(-0.02, -0.015, 0.02), rot: new THREE.Euler(0, -0.5, 0.3) },
    { name: BONE_NAMES.leftIndex1, pos: new THREE.Vector3(-0.02, -0.015, 0.0), rot: new THREE.Euler(0, 0, 0) },
    { name: BONE_NAMES.leftMiddle1, pos: new THREE.Vector3(-0.02, -0.015, -0.015), rot: new THREE.Euler(0, 0, 0) },
    { name: BONE_NAMES.leftRing1, pos: new THREE.Vector3(-0.02, -0.015, -0.03), rot: new THREE.Euler(0, 0, 0) },
    { name: BONE_NAMES.leftPinky1, pos: new THREE.Vector3(-0.02, -0.015, -0.045), rot: new THREE.Euler(0, 0, 0) },
  ];
  fingerBases.forEach((f, i) => {
    addBone(f.name, BONE_NAMES.leftHand, 0.035, f.pos, new THREE.Quaternion().setFromEuler(f.rot));
    addBone(
      (['leftThumb2','leftIndex2','leftMiddle2','leftRing2','leftPinky2'] as BoneName[])[i],
      f.name, 0.025, new THREE.Vector3(-0.025, 0, 0)
    );
    addBone(
      (['leftThumb3','leftIndex3','leftMiddle3','leftRing3','leftPinky3'] as BoneName[])[i],
      (['leftThumb2','leftIndex2','leftMiddle2','leftRing2','leftPinky2'] as BoneName[])[i],
      0.02, new THREE.Vector3(-0.02, 0, 0)
    );
  });

  // === BRAS DROIT (miroir) ===
  addBone(BONE_NAMES.rightClavicle, BONE_NAMES.spine2, 0.06,
    new THREE.Vector3(BONE_LENGTHS.shoulderWidth * 0.5, 0, 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 6)));

  addBone(BONE_NAMES.rightUpperArm, BONE_NAMES.rightClavicle, BONE_LENGTHS.upperArm,
    new THREE.Vector3(BONE_LENGTHS.upperArm, 0, 0));
  addBone(BONE_NAMES.rightLowerArm, BONE_NAMES.rightUpperArm, BONE_LENGTHS.lowerArm,
    new THREE.Vector3(BONE_LENGTHS.lowerArm, 0, 0));
  addBone(BONE_NAMES.rightHand, BONE_NAMES.rightLowerArm, BONE_LENGTHS.hand,
    new THREE.Vector3(BONE_LENGTHS.hand, 0, 0));

  const fingerBasesR = [
    { name: BONE_NAMES.rightThumb1, pos: new THREE.Vector3(0.02, -0.015, -0.02), rot: new THREE.Euler(0, 0.5, -0.3) },
    { name: BONE_NAMES.rightIndex1, pos: new THREE.Vector3(0.02, -0.015, 0.0), rot: new THREE.Euler(0, 0, 0) },
    { name: BONE_NAMES.rightMiddle1, pos: new THREE.Vector3(0.02, -0.015, 0.015), rot: new THREE.Euler(0, 0, 0) },
    { name: BONE_NAMES.rightRing1, pos: new THREE.Vector3(0.02, -0.015, 0.03), rot: new THREE.Euler(0, 0, 0) },
    { name: BONE_NAMES.rightPinky1, pos: new THREE.Vector3(0.02, -0.015, 0.045), rot: new THREE.Euler(0, 0, 0) },
  ];
  fingerBasesR.forEach((f, i) => {
    addBone(f.name, BONE_NAMES.rightHand, 0.035, f.pos, new THREE.Quaternion().setFromEuler(f.rot));
    addBone(
      (['rightThumb2','rightIndex2','rightMiddle2','rightRing2','rightPinky2'] as BoneName[])[i],
      f.name, 0.025, new THREE.Vector3(0.025, 0, 0)
    );
    addBone(
      (['rightThumb3','rightIndex3','rightMiddle3','rightRing3','rightPinky3'] as BoneName[])[i],
      (['rightThumb2','rightIndex2','rightMiddle2','rightRing2','rightPinky2'] as BoneName[])[i],
      0.02, new THREE.Vector3(0.02, 0, 0)
    );
  });

  // === JAMBES ===
  // Jambe gauche
  addBone(BONE_NAMES.leftUpperLeg, BONE_NAMES.pelvis, BONE_LENGTHS.upperLeg,
    new THREE.Vector3(-BONE_LENGTHS.hipWidth * 0.5, -BONE_LENGTHS.upperLeg, 0));
  addBone(BONE_NAMES.leftLowerLeg, BONE_NAMES.leftUpperLeg, BONE_LENGTHS.lowerLeg,
    new THREE.Vector3(0, -BONE_LENGTHS.lowerLeg, 0));
  addBone(BONE_NAMES.leftFoot, BONE_NAMES.leftLowerLeg, BONE_LENGTHS.foot,
    new THREE.Vector3(0, -BONE_LENGTHS.foot * 0.5, BONE_LENGTHS.foot * 0.5));
  addBone(BONE_NAMES.leftToes, BONE_NAMES.leftFoot, 0.06,
    new THREE.Vector3(0, 0, 0.06));

  // Jambe droite
  addBone(BONE_NAMES.rightUpperLeg, BONE_NAMES.pelvis, BONE_LENGTHS.upperLeg,
    new THREE.Vector3(BONE_LENGTHS.hipWidth * 0.5, -BONE_LENGTHS.upperLeg, 0));
  addBone(BONE_NAMES.rightLowerLeg, BONE_NAMES.rightUpperLeg, BONE_LENGTHS.lowerLeg,
    new THREE.Vector3(0, -BONE_LENGTHS.lowerLeg, 0));
  addBone(BONE_NAMES.rightFoot, BONE_NAMES.rightLowerLeg, BONE_LENGTHS.foot,
    new THREE.Vector3(0, -BONE_LENGTHS.foot * 0.5, BONE_LENGTHS.foot * 0.5));
  addBone(BONE_NAMES.rightToes, BONE_NAMES.rightFoot, 0.06,
    new THREE.Vector3(0, 0, 0.06));

  // Limites articulaires (radians)
  const limits: Record<BoneName, { min: THREE.Euler; max: THREE.Euler }> = {
    // Épaules
    [BONE_NAMES.leftClavicle]: { min: new THREE.Euler(-1.2, -0.5, -1.0), max: new THREE.Euler(1.5, 0.5, 0.2) },
    [BONE_NAMES.rightClavicle]: { min: new THREE.Euler(-1.2, -0.5, -0.2), max: new THREE.Euler(1.5, 0.5, 1.0) },
    // Coudes (flexion uniquement)
    [BONE_NAMES.leftUpperArm]: { min: new THREE.Euler(-2.8, -0.3, -0.5), max: new THREE.Euler(0.1, 0.3, 0.5) },
    [BONE_NAMES.rightUpperArm]: { min: new THREE.Euler(-2.8, -0.3, -0.5), max: new THREE.Euler(0.1, 0.3, 0.5) },
    // Poignets
    [BONE_NAMES.leftLowerArm]: { min: new THREE.Euler(-1.5, -0.8, -1.0), max: new THREE.Euler(1.5, 0.8, 1.0) },
    [BONE_NAMES.rightLowerArm]: { min: new THREE.Euler(-1.5, -0.8, -1.0), max: new THREE.Euler(1.5, 0.8, 1.0) },
    // Hanches
    [BONE_NAMES.leftUpperLeg]: { min: new THREE.Euler(-1.0, -0.5, -0.8), max: new THREE.Euler(2.0, 0.5, 0.8) },
    [BONE_NAMES.rightUpperLeg]: { min: new THREE.Euler(-1.0, -0.5, -0.8), max: new THREE.Euler(2.0, 0.5, 0.8) },
    // Genoux (flexion uniquement)
    [BONE_NAMES.leftLowerLeg]: { min: new THREE.Euler(-0.1, -0.2, -0.2), max: new THREE.Euler(2.5, 0.2, 0.2) },
    [BONE_NAMES.rightLowerLeg]: { min: new THREE.Euler(-0.1, -0.2, -0.2), max: new THREE.Euler(2.5, 0.2, 0.2) },
    // Chevilles
    [BONE_NAMES.leftFoot]: { min: new THREE.Euler(-0.5, -0.3, -0.3), max: new THREE.Euler(0.5, 0.3, 0.3) },
    [BONE_NAMES.rightFoot]: { min: new THREE.Euler(-0.5, -0.3, -0.3), max: new THREE.Euler(0.5, 0.3, 0.3) },
    // Colonne
    [BONE_NAMES.spine1]: { min: new THREE.Euler(-0.3, -0.3, -0.2), max: new THREE.Euler(0.3, 0.3, 0.2) },
    [BONE_NAMES.spine2]: { min: new THREE.Euler(-0.3, -0.3, -0.2), max: new THREE.Euler(0.3, 0.3, 0.2) },
    [BONE_NAMES.neck]: { min: new THREE.Euler(-0.5, -0.5, -0.3), max: new THREE.Euler(0.5, 0.5, 0.3) },
    [BONE_NAMES.head]: { min: new THREE.Euler(-0.4, -0.4, -0.2), max: new THREE.Euler(0.4, 0.4, 0.2) },
  } as Record<BoneName, { min: THREE.Euler; max: THREE.Euler }>;

  // Appliquer limites
  for (const [name, limit] of Object.entries(limits)) {
    const bone = bones.get(name as BoneName);
    if (bone) {
      bone.minRotation = limit.min;
      bone.maxRotation = limit.max;
    }
  }

  return bones;
}

// ============================================================================
// GÉOMÉTRIE SKINNÉE (Mesh unique déformé par skeleton)
// ============================================================================

function createSkinnedGeometry(): { geometry: THREE.BufferGeometry; skeleton: THREE.Skeleton; bones: THREE.Bone[] } {
  const skeletonBones = createSkeleton();
  const threeBones: THREE.Bone[] = [];
  const boneMap = new Map<BoneName, THREE.Bone>();

  // Créer les THREE.Bone dans l'ordre hiérarchique
  const orderedNames: BoneName[] = [
    BONE_NAMES.root, BONE_NAMES.pelvis, BONE_NAMES.spine1, BONE_NAMES.spine2,
    BONE_NAMES.neck, BONE_NAMES.head,
    BONE_NAMES.leftClavicle, BONE_NAMES.leftUpperArm, BONE_NAMES.leftLowerArm, BONE_NAMES.leftHand,
    BONE_NAMES.leftThumb1, BONE_NAMES.leftThumb2, BONE_NAMES.leftThumb3,
    BONE_NAMES.leftIndex1, BONE_NAMES.leftIndex2, BONE_NAMES.leftIndex3,
    BONE_NAMES.leftMiddle1, BONE_NAMES.leftMiddle2, BONE_NAMES.leftMiddle3,
    BONE_NAMES.leftRing1, BONE_NAMES.leftRing2, BONE_NAMES.leftRing3,
    BONE_NAMES.leftPinky1, BONE_NAMES.leftPinky2, BONE_NAMES.leftPinky3,
    BONE_NAMES.rightClavicle, BONE_NAMES.rightUpperArm, BONE_NAMES.rightLowerArm, BONE_NAMES.rightHand,
    BONE_NAMES.rightThumb1, BONE_NAMES.rightThumb2, BONE_NAMES.rightThumb3,
    BONE_NAMES.rightIndex1, BONE_NAMES.rightIndex2, BONE_NAMES.rightIndex3,
    BONE_NAMES.rightMiddle1, BONE_NAMES.rightMiddle2, BONE_NAMES.rightMiddle3,
    BONE_NAMES.rightRing1, BONE_NAMES.rightRing2, BONE_NAMES.rightRing3,
    BONE_NAMES.rightPinky1, BONE_NAMES.rightPinky2, BONE_NAMES.rightPinky3,
    BONE_NAMES.leftUpperLeg, BONE_NAMES.leftLowerLeg, BONE_NAMES.leftFoot, BONE_NAMES.leftToes,
    BONE_NAMES.rightUpperLeg, BONE_NAMES.rightLowerLeg, BONE_NAMES.rightFoot, BONE_NAMES.rightToes,
  ];

  // Créer les bones
  for (const name of orderedNames) {
    const skelBone = skeletonBones.get(name)!;
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.copy(skelBone.restPosition);
    bone.quaternion.copy(skelBone.restRotation);
    threeBones.push(bone);
    boneMap.set(name, bone);
  }

  // Établir la hiérarchie
  for (const name of orderedNames) {
    const skelBone = skeletonBones.get(name)!;
    const bone = boneMap.get(name)!;
    if (skelBone.parent) {
      boneMap.get(skelBone.parent)!.add(bone);
    }
  }

  // Calculer les matrices de liaison (bind matrices)
  const rootBone = boneMap.get(BONE_NAMES.root)!;
  rootBone.updateWorldMatrix(true, false);

  const bindMatrixInverses: THREE.Matrix4[] = [];
  for (const bone of threeBones) {
    bindMatrixInverses.push(new THREE.Matrix4().copy(bone.matrixWorld).invert());
  }

  const skeleton = new THREE.Skeleton(threeBones, bindMatrixInverses);

  // ========================================================================
  // GÉOMÉTRIE DU CORPS (capsules fusionnées → mesh unique)
  // ========================================================================

  const geometry = new THREE.BufferGeometry();
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const indices: number[] = [];

  let vertexIndex = 0;

  // Fonction helper pour ajouter une capsule segmentée
  const addCapsuleSegment = (
    boneName: BoneName,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    radialSegments = 8,
    heightSegments = 4
  ) => {
    const boneIndex = orderedNames.indexOf(boneName);
    if (boneIndex === -1) return;

    const baseIndex = vertexIndex;
    const halfHeight = height * 0.5;

    for (let y = 0; y <= heightSegments; y++) {
      const v = y / heightSegments;
      const radius = THREE.MathUtils.lerp(radiusBottom, radiusTop, v);
      const yPos = -halfHeight + v * height;

      for (let x = 0; x < radialSegments; x++) {
        const u = x / radialSegments;
        const angle = u * Math.PI * 2;
        const nx = Math.cos(angle);
        const nz = Math.sin(angle);

        positions.push(nx * radius, yPos, nz * radius);
        normals.push(nx, 0, nz);
        uvs.push(u, v);
        skinIndices.push(boneIndex, 0, 0, 0);
        skinWeights.push(1, 0, 0, 0);
        vertexIndex++;
      }
    }

    // Cap top
    const topCenter = vertexIndex;
    positions.push(0, halfHeight, 0);
    normals.push(0, 1, 0);
    uvs.push(0.5, 0.5);
    skinIndices.push(boneIndex, 0, 0, 0);
    skinWeights.push(1, 0, 0, 0);
    vertexIndex++;

    // Cap bottom
    const bottomCenter = vertexIndex;
    positions.push(0, -halfHeight, 0);
    normals.push(0, -1, 0);
    uvs.push(0.5, 0.5);
    skinIndices.push(boneIndex, 0, 0, 0);
    skinWeights.push(1, 0, 0, 0);
    vertexIndex++;

    // Indices pour les côtés
    for (let y = 0; y < heightSegments; y++) {
      for (let x = 0; x < radialSegments; x++) {
        const curr = baseIndex + y * radialSegments + x;
        const next = baseIndex + y * radialSegments + (x + 1) % radialSegments;
        const currAbove = baseIndex + (y + 1) * radialSegments + x;
        const nextAbove = baseIndex + (y + 1) * radialSegments + (x + 1) % radialSegments;

        indices.push(curr, nextAbove, next);
        indices.push(curr, currAbove, nextAbove);
      }
    }

    // Indices caps
    for (let x = 0; x < radialSegments; x++) {
      const curr = baseIndex + (heightSegments) * radialSegments + x;
      const next = baseIndex + (heightSegments) * radialSegments + (x + 1) % radialSegments;
      indices.push(curr, topCenter, next); // top cap (CCW from above)
    }
    for (let x = 0; x < radialSegments; x++) {
      const curr = baseIndex + x;
      const next = baseIndex + (x + 1) % radialSegments;
      indices.push(curr, next, bottomCenter); // bottom cap
    }
  };

  // === CONSTRUIRE LE CORPS ===

  // Tête (sphère légèrement ovale)
  const headGeo = new THREE.SphereGeometry(BONE_LENGTHS.headHeight * 0.55, 16, 12);
  headGeo.scale(1, 1.1, 0.95);
  const headPos = headGeo.attributes.position;
  for (let i = 0; i < headPos.count; i++) {
    positions.push(headPos.getX(i), headPos.getY(i) + BONE_LENGTHS.headHeight * 0.1, headPos.getZ(i));
    const n = new THREE.Vector3(headPos.getX(i), headPos.getY(i), headPos.getZ(i)).normalize();
    normals.push(n.x, n.y, n.z);
    uvs.push(0, 0);
    skinIndices.push(orderedNames.indexOf(BONE_NAMES.head), 0, 0, 0);
    skinWeights.push(1, 0, 0, 0);
  }
  const headIdxOffset = vertexIndex;
  vertexIndex += headPos.count;
  const headIndex = headGeo.index!;
  for (let i = 0; i < headIndex.count; i++) {
    indices.push(headIdxOffset + headIndex.getX(i));
  }

  // Cou
  addCapsuleSegment(BONE_NAMES.neck, 0.07, 0.09, BONE_LENGTHS.neckHeight, 8, 3);

  // Torse (spine1 + spine2 fusionnés)
  addCapsuleSegment(BONE_NAMES.spine1, 0.15, 0.13, BONE_LENGTHS.spineHeight, 10, 5);
  addCapsuleSegment(BONE_NAMES.spine2, 0.13, 0.11, BONE_LENGTHS.spineHeight, 10, 5);

  // Bassin (forme large)
  addCapsuleSegment(BONE_NAMES.pelvis, 0.18, 0.16, BONE_LENGTHS.pelvisHeight, 10, 3);

  // Bras gauche
  addCapsuleSegment(BONE_NAMES.leftUpperArm, 0.055, 0.05, BONE_LENGTHS.upperArm, 8, 4);
  addCapsuleSegment(BONE_NAMES.leftLowerArm, 0.05, 0.045, BONE_LENGTHS.lowerArm, 8, 4);
  // Main (box aplatie)
  const handGeo = new THREE.BoxGeometry(0.085, 0.035, 0.18);
  handGeo.translate(0, 0, -BONE_LENGTHS.hand * 0.5);
  const handPos = handGeo.attributes.position;
  for (let i = 0; i < handPos.count; i++) {
    positions.push(handPos.getX(i), handPos.getY(i), handPos.getZ(i));
    const n = new THREE.Vector3().fromBufferAttribute(handGeo.attributes.normal, i).normalize();
    normals.push(n.x, n.y, n.z);
    uvs.push(0, 0);
    skinIndices.push(orderedNames.indexOf(BONE_NAMES.leftHand), 0, 0, 0);
    skinWeights.push(1, 0, 0, 0);
  }
  const handIdxOffset = vertexIndex;
  vertexIndex += handPos.count;
  const handIndex = handGeo.index!;
  for (let i = 0; i < handIndex.count; i++) {
    indices.push(handIdxOffset + handIndex.getX(i));
  }

  // Bras droit
  addCapsuleSegment(BONE_NAMES.rightUpperArm, 0.055, 0.05, BONE_LENGTHS.upperArm, 8, 4);
  addCapsuleSegment(BONE_NAMES.rightLowerArm, 0.05, 0.045, BONE_LENGTHS.lowerArm, 8, 4);
  // Main droite
  const handGeoR = handGeo.clone();
  const handPosR = handGeoR.attributes.position;
  for (let i = 0; i < handPosR.count; i++) {
    positions.push(handPosR.getX(i), handPosR.getY(i), handPosR.getZ(i));
    const n = new THREE.Vector3().fromBufferAttribute(handGeoR.attributes.normal, i).normalize();
    normals.push(n.x, n.y, n.z);
    uvs.push(0, 0);
    skinIndices.push(orderedNames.indexOf(BONE_NAMES.rightHand), 0, 0, 0);
    skinWeights.push(1, 0, 0, 0);
  }
  const handIdxOffsetR = vertexIndex;
  vertexIndex += handPosR.count;
  for (let i = 0; i < handIndex.count; i++) {
    indices.push(handIdxOffsetR + handIndex.getX(i));
  }

  // Jambes
  addCapsuleSegment(BONE_NAMES.leftUpperLeg, 0.075, 0.065, BONE_LENGTHS.upperLeg, 10, 5);
  addCapsuleSegment(BONE_NAMES.leftLowerLeg, 0.06, 0.05, BONE_LENGTHS.lowerLeg, 10, 5);
  // Pied gauche
  const footGeo = new THREE.BoxGeometry(0.10, 0.05, 0.24);
  footGeo.translate(0, -0.015, 0.08);
  const footPos = footGeo.attributes.position;
  for (let i = 0; i < footPos.count; i++) {
    positions.push(footPos.getX(i), footPos.getY(i), footPos.getZ(i));
    const n = new THREE.Vector3().fromBufferAttribute(footGeo.attributes.normal, i).normalize();
    normals.push(n.x, n.y, n.z);
    uvs.push(0, 0);
    skinIndices.push(orderedNames.indexOf(BONE_NAMES.leftFoot), 0, 0, 0);
    skinWeights.push(1, 0, 0, 0);
  }
  const footIdxOffset = vertexIndex;
  vertexIndex += footPos.count;
  const footIndex = footGeo.index!;
  for (let i = 0; i < footIndex.count; i++) {
    indices.push(footIdxOffset + footIndex.getX(i));
  }

  addCapsuleSegment(BONE_NAMES.rightUpperLeg, 0.075, 0.065, BONE_LENGTHS.upperLeg, 10, 5);
  addCapsuleSegment(BONE_NAMES.rightLowerLeg, 0.06, 0.05, BONE_LENGTHS.lowerLeg, 10, 5);
  // Pied droit
  const footGeoR = footGeo.clone();
  const footPosR = footGeoR.attributes.position;
  for (let i = 0; i < footPosR.count; i++) {
    positions.push(footPosR.getX(i), footPosR.getY(i), footPosR.getZ(i));
    const n = new THREE.Vector3().fromBufferAttribute(footGeoR.attributes.normal, i).normalize();
    normals.push(n.x, n.y, n.z);
    uvs.push(0, 0);
    skinIndices.push(orderedNames.indexOf(BONE_NAMES.rightFoot), 0, 0, 0);
    skinWeights.push(1, 0, 0, 0);
  }
  const footIdxOffsetR = vertexIndex;
  vertexIndex += footPosR.count;
  for (let i = 0; i < footIndex.count; i++) {
    indices.push(footIdxOffsetR + footIndex.getX(i));
  }

  // Finaliser geometry
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();

  return { geometry, skeleton, bones: threeBones };
}

// ============================================================================
// SMOOTH IK SOLVER (Spring-Damper)
// ============================================================================

interface IKChain {
  bones: BoneName[];
  root: BoneName;
  tip: BoneName;
  target: THREE.Vector3;
  hint: THREE.Vector3;
  stiffness: number;
  damping: number;
  maxIterations: number;
  tolerance: number;
}

class SmoothIKSolver {
  private chains: Map<string, IKChain> = new Map();
  private bonePositions: Map<BoneName, THREE.Vector3> = new Map();
  private boneRotations: Map<BoneName, THREE.Quaternion> = new Map();
  private boneVelocities: Map<BoneName, THREE.Vector3> = new Map();
  private boneAngularVelocities: Map<BoneName, THREE.Vector3> = new Map();

  constructor(private skeleton: Map<BoneName, Bone>) {
    this.defineChains();
  }

  private defineChains(): void {
    // Bras gauche
    this.chains.set('leftArm', {
      bones: [BONE_NAMES.leftUpperArm, BONE_NAMES.leftLowerArm, BONE_NAMES.leftHand],
      root: BONE_NAMES.leftClavicle,
      tip: BONE_NAMES.leftHand,
      target: new THREE.Vector3(),
      hint: new THREE.Vector3(-1, 0.3, 1),
      stiffness: 120,
      damping: 12,
      maxIterations: 10,
      tolerance: 0.005,
    });

    // Bras droit
    this.chains.set('rightArm', {
      bones: [BONE_NAMES.rightUpperArm, BONE_NAMES.rightLowerArm, BONE_NAMES.rightHand],
      root: BONE_NAMES.rightClavicle,
      tip: BONE_NAMES.rightHand,
      target: new THREE.Vector3(),
      hint: new THREE.Vector3(1, 0.3, 1),
      stiffness: 120,
      damping: 12,
      maxIterations: 10,
      tolerance: 0.005,
    });

    // Jambe gauche
    this.chains.set('leftLeg', {
      bones: [BONE_NAMES.leftUpperLeg, BONE_NAMES.leftLowerLeg, BONE_NAMES.leftFoot],
      root: BONE_NAMES.pelvis,
      tip: BONE_NAMES.leftFoot,
      target: new THREE.Vector3(),
      hint: new THREE.Vector3(-0.5, -0.5, 1),
      stiffness: 200,
      damping: 20,
      maxIterations: 10,
      tolerance: 0.005,
    });

    // Jambe droite
    this.chains.set('rightLeg', {
      bones: [BONE_NAMES.rightUpperLeg, BONE_NAMES.rightLowerLeg, BONE_NAMES.rightFoot],
      root: BONE_NAMES.pelvis,
      tip: BONE_NAMES.rightFoot,
      target: new THREE.Vector3(),
      hint: new THREE.Vector3(0.5, -0.5, 1),
      stiffness: 200,
      damping: 20,
      maxIterations: 10,
      tolerance: 0.005,
    });
  }

  setTarget(chainName: string, target: THREE.Vector3, hint?: THREE.Vector3): void {
    const chain = this.chains.get(chainName);
    if (chain) {
      chain.target.copy(target);
      if (hint) chain.hint.copy(hint);
    }
  }

  solve(dt: number, threeBones: Map<BoneName, THREE.Bone>): void {
    for (const [name, chain] of this.chains) {
      this.solveChain(chain, dt, threeBones);
    }
  }

  private solveChain(chain: IKChain, dt: number, threeBones: Map<BoneName, THREE.Bone>): void {
    const rootBone = threeBones.get(chain.root);
    const tipBone = threeBones.get(chain.tip);
    if (!rootBone || !tipBone) return;

    const rootPos = new THREE.Vector3();
    const tipPos = new THREE.Vector3();
    rootBone.getWorldPosition(rootPos);
    tipBone.getWorldPosition(tipPos);

    const toTarget = new THREE.Vector3().subVectors(chain.target, tipPos);
    const distance = toTarget.length();

    if (distance < chain.tolerance) return;

    // Calculer les longueurs des segments
    const segments = chain.bones.map(b => {
      const bone = threeBones.get(b)!;
      const parent = bone.parent as THREE.Bone;
      if (!parent) return 0;
      const bonePos = new THREE.Vector3();
      const parentPos = new THREE.Vector3();
      bone.getWorldPosition(bonePos);
      parent.getWorldPosition(parentPos);
      return bonePos.distanceTo(parentPos);
    });

    const totalLength = segments.reduce((a, b) => a + b, 0);
    const maxReach = totalLength * 0.98; // Marge de sécurité

    // Clamp target distance
    const clampedDistance = Math.min(distance, maxReach);
    const direction = distance > 0.001 ? toTarget.normalize() : new THREE.Vector3(0, -1, 0);
    const desiredTipPos = new THREE.Vector3().addVectors(tipPos, direction.multiplyScalar(clampedDistance));

    // FABRIK-like iteration avec spring-damper
    for (let iter = 0; iter < chain.maxIterations; iter++) {
      // Forward reaching
      let currentPos = rootPos.clone();
      for (let i = 0; i < chain.bones.length; i++) {
        const bone = threeBones.get(chain.bones[i])!;
        const nextPos = i === chain.bones.length - 1 ? desiredTipPos : new THREE.Vector3();
        if (i < chain.bones.length - 1) {
          const nextBone = threeBones.get(chain.bones[i + 1])!;
          nextBone.getWorldPosition(nextPos);
        }

        const bonePos = new THREE.Vector3();
        bone.getWorldPosition(bonePos);

        const toNext = new THREE.Vector3().subVectors(nextPos, currentPos);
        const segLen = segments[i];
        if (toNext.length() > 0.001) {
          toNext.setLength(segLen);
          const newPos = new THREE.Vector3().addVectors(currentPos, toNext);

          // Spring-damper vers nouvelle position
          const displacement = new THREE.Vector3().subVectors(newPos, bonePos);
          const vel = this.boneVelocities.get(chain.bones[i]) || new THREE.Vector3();
          
          // Force de ressort
          const springForce = displacement.multiplyScalar(chain.stiffness);
          // Amortissement
          const damperForce = vel.clone().multiplyScalar(-chain.damping);
          
          const acceleration = new THREE.Vector3().addVectors(springForce, damperForce);
          vel.addScaledVector(acceleration, dt);
          
          // Clamp velocity
          const maxVel = 10;
          if (vel.length() > maxVel) vel.setLength(maxVel);
          
          this.boneVelocities.set(chain.bones[i], vel);
          
          // Appliquer déplacement
          const delta = vel.clone().multiplyScalar(dt);
          bone.position.add(delta);
        }
        currentPos.addScaledVector(toNext.normalize(), segLen);
      }

      // Backward reaching (ancrage root)
      const rootThreeBone = threeBones.get(chain.root)!;
      rootThreeBone.getWorldPosition(rootPos);
      // Le root ne bouge pas (ancré au corps)
    }

    // Appliquer limites articulaires
    this.applyJointLimits(chain, threeBones);
  }

  private applyJointLimits(chain: IKChain, threeBones: Map<BoneName, THREE.Bone>): void {
    for (const boneName of chain.bones) {
      const skelBone = this.skeleton.get(boneName);
      const threeBone = threeBones.get(boneName);
      if (!skelBone || !threeBone || !skelBone.minRotation || !skelBone.maxRotation) continue;

      const euler = new THREE.Euler().setFromQuaternion(threeBone.quaternion, 'YXZ');
      
      euler.x = THREE.MathUtils.clamp(euler.x, skelBone.minRotation.x, skelBone.maxRotation.x);
      euler.y = THREE.MathUtils.clamp(euler.y, skelBone.minRotation.y, skelBone.maxRotation.y);
      euler.z = THREE.MathUtils.clamp(euler.z, skelBone.minRotation.z, skelBone.maxRotation.z);
      
      threeBone.quaternion.setFromEuler(euler);
    }
  }

  // Interpolation lisse vers pose de repos
  relaxToRest(dt: number, threeBones: Map<BoneName, THREE.Bone>, strength = 2.0): void {
    for (const [name, bone] of this.skeleton) {
      const threeBone = threeBones.get(name);
      if (!threeBone) continue;

      const targetQuat = bone.restRotation.clone();
      const currentQuat = threeBone.quaternion;
      
      // Slerp vers pose de repos
      THREE.Quaternion.slerp(currentQuat, targetQuat, currentQuat, 1 - Math.exp(-strength * dt));
    }
  }
}

// ============================================================================
// CLASSE PRINCIPALE : RealisticCharacter
// ============================================================================

export interface CharacterSelection = BodySelection;

export class RealisticCharacter {
  readonly group = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  readonly skeleton: THREE.Skeleton;
  readonly bones: Map<BoneName, THREE.Bone>;
  readonly ikSolver: SmoothIKSolver;
  readonly pickables: THREE.Mesh[] = [];

  // État animation
  private currentState: ClimberState | null = null;
  private previousState: ClimberState | null = null;
  private interpolationAlpha = 0;
  private selection: CharacterSelection = 'leftHand';
  private readonly selectionMaterials: Map<THREE.Mesh, THREE.MeshStandardMaterial> = new Map();

  // Matériaux
  private readonly skinMaterial: THREE.MeshStandardMaterial;
  private readonly shirtMaterial: THREE.MeshStandardMaterial;
  private readonly pantsMaterial: THREE.MeshStandardMaterial;

  constructor() {
    // Créer géométrie skinnée
    const { geometry, skeleton, bones } = createSkinnedGeometry();
    this.skeleton = skeleton;
    this.bones = new Map(bones.map(b => [b.name as BoneName, b]));

    // Matériaux PBR réalistes
    this.skinMaterial = new THREE.MeshStandardMaterial({
      color: 0xe8b896,
      roughness: 0.45,
      metalness: 0.02,
      subsurfaceScattering: true,
      subsurfaceScatteringColor: new THREE.Color(0xff8844),
      subsurfaceScatteringIntensity: 0.15,
      thickness: 0.04,
      skinning: true,
    });

    this.shirtMaterial = new THREE.MeshStandardMaterial({
      color: 0xf26b4f,
      roughness: 0.4,
      metalness: 0.03,
      sheen: 0.3,
      sheenColor: new THREE.Color(0xffaa88),
      sheenRoughness: 0.6,
      skinning: true,
    });

    this.pantsMaterial = new THREE.MeshStandardMaterial({
      color: 0x2a4a6a,
      roughness: 0.65,
      metalness: 0.02,
      sheen: 0.2,
      sheenColor: new THREE.Color(0x6688aa),
      sheenRoughness: 0.5,
      skinning: true,
    });

    // Mesh principal
    this.mesh = new THREE.SkinnedMesh(geometry, this.skinMaterial);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.skeleton = this.skeleton;
    this.mesh.frustumCulled = false; // Important pour personnages

    this.group.add(this.mesh);

    // IK Solver
    const skelMap = createSkeleton();
    this.ikSolver = new SmoothIKSolver(skelMap);

    // Pickables pour sélection (boîtes invisibles sur les os principaux)
    this.createPickables();
  }

  private createPickables(): void {
    const pickableBones: { name: BoneName; size: THREE.Vector3; color: number; part: CharacterSelection }[] = [
      { name: BONE_NAMES.leftHand, size: new THREE.Vector3(0.12, 0.12, 0.12), color: 0xff6666, part: 'leftHand' },
      { name: BONE_NAMES.rightHand, size: new THREE.Vector3(0.12, 0.12, 0.12), color: 0x66ff66, part: 'rightHand' },
      { name: BONE_NAMES.leftFoot, size: new THREE.Vector3(0.14, 0.08, 0.22), color: 0x6666ff, part: 'leftFoot' },
      { name: BONE_NAMES.rightFoot, size: new THREE.Vector3(0.14, 0.08, 0.22), color: 0xffff66, part: 'rightFoot' },
      { name: BONE_NAMES.pelvis, size: new THREE.Vector3(0.35, 0.2, 0.25), color: 0xffaa00, part: 'torso' },
      { name: BONE_NAMES.spine2, size: new THREE.Vector3(0.3, 0.25, 0.2), color: 0xffaa00, part: 'torso' },
      { name: BONE_NAMES.head, size: new THREE.Vector3(0.18, 0.22, 0.18), color: 0xffaa00, part: 'torso' },
    ];

    for (const pb of pickableBones) {
      const bone = this.bones.get(pb.name);
      if (!bone) continue;

      const geo = new THREE.BoxGeometry(pb.size.x, pb.size.y, pb.size.z);
      const mat = new THREE.MeshBasicMaterial({
        color: pb.color,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.limbId = pb.part;
      mesh.userData.bodyPart = pb.part === 'torso';
      mesh.visible = false; // Invisible mais raycastable
      bone.add(mesh);
      this.pickables.push(mesh);
    }
  }

  getPickables(): readonly THREE.Mesh[] {
    return this.pickables;
  }

  setSelection(selection: CharacterSelection): void {
    this.selection = selection;
    // Émissif sur le mesh principal via vertex colors ou material override
    // Pour simplifier : on change la couleur du matériau de sélection
    for (const mesh of this.pickables) {
      const mat = mesh.material as THREE.MeshBasicMaterial;
      const isSelected = mesh.userData.limbId === selection || 
        (selection === 'torso' && mesh.userData.bodyPart);
      mat.opacity = isSelected ? 0.4 : 0;
      mat.color.set(isSelected ? 0x71e6c1 : mat.color);
    }
  }

  /**
   * Met à jour le personnage pour un frame.
   * @param state État physique courant
   * @param dt Delta time (secondes)
   * @param alpha Interpolation [0,1] entre previousState et state
   */
  update(state: ClimberState, dt: number, alpha = 1): void {
    this.currentState = state;
    this.interpolationAlpha = alpha;

    if (!this.previousState) {
      this.previousState = { ...state };
    }

    // Interpoler les cibles IK
    const interpolatedTargets = this.interpolateTargets(state, this.previousState, alpha);

    // Mettre à jour positions des os racine (bassin, épaules) depuis CoM
    this.updateRootBones(state, alpha);

    // Résoudre IK pour chaque membre
    this.ikSolver.setTarget('leftArm', interpolatedTargets.leftHand, new THREE.Vector3(-1, 0.3, 1));
    this.ikSolver.setTarget('rightArm', interpolatedTargets.rightHand, new THREE.Vector3(1, 0.3, 1));
    this.ikSolver.setTarget('leftLeg', interpolatedTargets.leftFoot, new THREE.Vector3(-0.5, -0.5, 1));
    this.ikSolver.setTarget('rightLeg', interpolatedTargets.rightFoot, new THREE.Vector3(0.5, -0.5, 1));

    this.ikSolver.solve(dt, this.bones);

    // Relaxation vers pose de repos pour les os non contrôlés
    this.ikSolver.relaxToRest(dt, this.bones, 1.5);

    // Mettre à jour squelette Three.js
    this.skeleton.update();

    // Sauvegarder état précédent pour interpolation prochaine frame
    this.previousState = this.cloneState(state);
  }

  private interpolateTargets(
    current: ClimberState,
    previous: ClimberState,
    alpha: number
  ): { leftHand: THREE.Vector3; rightHand: THREE.Vector3; leftFoot: THREE.Vector3; rightFoot: THREE.Vector3 } {
    const lerpVec = (a: Vec3, b: Vec3, t: number) => ({
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
      z: lerp(a.z, b.z, t),
    });

    return {
      leftHand: new THREE.Vector3().lerpVectors(
        new THREE.Vector3(previous.limbs.leftHand.target.x, previous.limbs.leftHand.target.y, previous.limbs.leftHand.target.z),
        new THREE.Vector3(current.limbs.leftHand.target.x, current.limbs.leftHand.target.y, current.limbs.leftHand.target.z),
        alpha
      ),
      rightHand: new THREE.Vector3().lerpVectors(
        new THREE.Vector3(previous.limbs.rightHand.target.x, previous.limbs.rightHand.target.y, previous.limbs.rightHand.target.z),
        new THREE.Vector3(current.limbs.rightHand.target.x, current.limbs.rightHand.target.y, current.limbs.rightHand.target.z),
        alpha
      ),
      leftFoot: new THREE.Vector3().lerpVectors(
        new THREE.Vector3(previous.limbs.leftFoot.target.x, previous.limbs.leftFoot.target.y, previous.limbs.leftFoot.target.z),
        new THREE.Vector3(current.limbs.leftFoot.target.x, current.limbs.leftFoot.target.y, current.limbs.leftFoot.target.z),
        alpha
      ),
      rightFoot: new THREE.Vector3().lerpVectors(
        new THREE.Vector3(previous.limbs.rightFoot.target.x, previous.limbs.rightFoot.target.y, previous.limbs.rightFoot.target.z),
        new THREE.Vector3(current.limbs.rightFoot.target.x, current.limbs.rightFoot.target.y, current.limbs.rightFoot.target.z),
        alpha
      ),
    };
  }

  private updateRootBones(state: ClimberState, alpha: number): void {
    const com = new THREE.Vector3(state.com.x, state.com.y, state.com.z);
    const prevCom = this.previousState 
      ? new THREE.Vector3(this.previousState.com.x, this.previousState.com.y, this.previousState.com.z)
      : com.clone();
    
    const interpCom = new THREE.Vector3().lerpVectors(prevCom, com, alpha);
    const hipShift = THREE.MathUtils.lerp(
      this.previousState?.hipRotation || 0,
      state.hipRotation,
      alpha
    ) * 0.06;

    // Bassin
    const pelvis = this.bones.get(BONE_NAMES.pelvis)!;
    pelvis.position.set(
      interpCom.x + hipShift,
      interpCom.y - 0.18,
      interpCom.z + 0.08
    );

    // Colonne
    const spine1 = this.bones.get(BONE_NAMES.spine1)!;
    const spine2 = this.bones.get(BONE_NAMES.spine2)!;
    const neck = this.bones.get(BONE_NAMES.neck)!;
    const head = this.bones.get(BONE_NAMES.head)!;

    spine1.position.set(
      interpCom.x - hipShift * 0.5,
      interpCom.y + 0.12,
      interpCom.z + 0.04
    );
    spine2.position.set(
      interpCom.x - hipShift * 0.5,
      interpCom.y + 0.28,
      interpCom.z + 0.04
    );
    neck.position.set(
      interpCom.x - hipShift * 0.7,
      interpCom.y + 0.48,
      interpCom.z + 0.04
    );
    head.position.set(
      interpCom.x - hipShift * 0.7,
      interpCom.y + 0.62,
      interpCom.z + 0.04
    );

    // Épaules (clavicules)
    const leftClavicle = this.bones.get(BONE_NAMES.leftClavicle)!;
    const rightClavicle = this.bones.get(BONE_NAMES.rightClavicle)!;
    
    leftClavicle.position.set(
      interpCom.x - 0.22 - hipShift * 0.5,
      interpCom.y + 0.28,
      interpCom.z + 0.04
    );
    rightClavicle.position.set(
      interpCom.x + 0.22 + hipShift * 0.5,
      interpCom.y + 0.28,
      interpCom.z + 0.04
    );

    // Hanches (cuisses)
    const leftHip = this.bones.get(BONE_NAMES.leftUpperLeg)!;
    const rightHip = this.bones.get(BONE_NAMES.rightUpperLeg)!;
    
    leftHip.position.set(
      interpCom.x - 0.16 + hipShift,
      interpCom.y - 0.14,
      interpCom.z + 0.04
    );
    rightHip.position.set(
      interpCom.x + 0.16 - hipShift,
      interpCom.y - 0.14,
      interpCom.z + 0.04
    );
  }

  private cloneState(state: ClimberState): ClimberState {
    return JSON.parse(JSON.stringify(state));
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.skinMaterial.dispose();
    this.shirtMaterial.dispose();
    this.pantsMaterial.dispose();
    for (const mesh of this.pickables) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.group.clear();
  }
}

// Export pour compatibilité avec l'ancien ClimberRig
export { RealisticCharacter as ClimberRig };