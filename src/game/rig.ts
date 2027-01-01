import * as THREE from 'three';
import { solveTwoBoneIK } from '../core/ik';
import type { BodySelection, ClimberState, LimbId, Vec3 } from '../domain/types';
import { vec3 } from '../core/math';

/**
 * Représentation visuelle d'un membre (bras/jambe) pour le rig.
 * Contient les meshes Three.js (upper, lower, joint, end) et les positions calculées par l'IK.
 */
interface LimbVisual {
  upper: THREE.Mesh;        // Segment proximal (bras/cuisse)
  lower: THREE.Mesh;        // Segment distal (avant-bras/tibia)
  joint: THREE.Mesh;        // Sphère au joint (coude/genou)
  end: THREE.Mesh;          // Main (sphère aplatie) ou pied (box)
  root: Vec3;               // Position de la racine (épaule/hanche) relative au CoM
  jointPosition: Vec3;      // Position calculée du joint (sortie IK)
  endPosition: Vec3;        // Position calculée de l'extrémité (sortie IK)
  bend: Vec3;               // Hint de pliage pour l'IK (orientation du plan de pliage)
}

const limbIds: readonly LimbId[] = ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'];
const up = new THREE.Vector3(0, 1, 0);
const segmentStart = new THREE.Vector3();
const segmentEnd = new THREE.Vector3();
const segmentDirection = new THREE.Vector3();

/**
 * Positionne et oriente un mesh capsule entre deux points.
 * Centre le mesh au milieu, l'aligne sur le vecteur direction, l'étire à la longueur.
 * @param mesh Mesh capsule à positionner
 * @param a Point de départ (Vec3)
 * @param b Point d'arrivée (Vec3)
 * @param thickness Épaisseur du capsule (rayon)
 */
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

/** Définit les composantes d'un Vec3 (mutate). */
function setVec3(target: Vec3, x: number, y: number, z: number): void {
  target.x = x;
  target.y = y;
  target.z = z;
}

/** Positionne et échelle une sphère. */
function placeSphere(mesh: THREE.Mesh, position: Vec3, radius: number): void {
  mesh.position.set(position.x, position.y, position.z);
  mesh.scale.setScalar(radius);
}

/** Positionne et échelle un ellipsoïde (sphère non-uniforme). */
function placeEllipsoid(mesh: THREE.Mesh, position: Vec3, x: number, y: number, z: number): void {
  mesh.position.set(position.x, position.y, position.z);
  mesh.scale.set(x, y, z);
}

/** Crée la géométrie capsule pour un membre (main ou pied). */
function createLimbGeometry(hand: boolean): THREE.CapsuleGeometry {
  if (hand) {
    return new THREE.CapsuleGeometry(0.048, 0.92, 8, 16);  // rayon, hauteur, radialSegments, heightSegments
  }
  return new THREE.CapsuleGeometry(0.062, 0.88, 8, 16);
}

/** Géométrie pour la main (sphère unitaire, sera scalée). */
function createHandGeometry(): THREE.SphereGeometry {
  return new THREE.SphereGeometry(1, 24, 16);
}

/** Géométrie pour le pied (box aplatie, origine décalée). */
function createFootGeometry(): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(0.11, 0.07, 0.22);
  geo.translate(0, -0.02, 0.06);
  return geo;
}

/** Géométrie du torse (capsule). */
function createTorsoGeometry(): THREE.CapsuleGeometry {
  return new THREE.CapsuleGeometry(0.14, 0.72, 8, 24);
}

/** Géométrie de la tête (sphère légèrement ovale). */
function createHeadGeometry(): THREE.SphereGeometry {
  const geo = new THREE.SphereGeometry(0.13, 32, 24);
  geo.scale(1, 1.1, 0.95);
  return geo;
}

/**
 * Rig visuel du grimpeur : torse, bassin, poitrine, tête, cheveux, nez, yeux,
 * et 4 membres (IK 2 os résolu chaque frame).
 * Chaque partie pickable (torse, bassin, poitrine, membres) a son propre matériau
 * pour permettre le surlignage emissif individuel lors de la sélection.
 * Les meshes sont ajoutés au groupe `group` et exposés via `getPickables()` pour le raycast.
 *
 * @module game/rig
 */
export class ClimberRig {
  /** Groupe racine Three.js contenant tout le rig. */
  readonly group = new THREE.Group();
  /** Liste des meshes pickables (pour raycast) : torse, bassin, poitrine, 4 membres x 4 parties. */
  private readonly pickables: THREE.Mesh[] = [];
  private readonly limbs: Record<LimbId, LimbVisual>;
  private readonly torso: THREE.Mesh;
  private readonly pelvis: THREE.Mesh;
  private readonly chest: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly hair: THREE.Mesh;
  private readonly nose: THREE.Mesh;
  private readonly eyes: THREE.Mesh[] = [];
  private readonly pelvisPosition = vec3();
  private readonly chestPosition = vec3();
  private readonly headPosition = vec3();
  private selection: BodySelection = 'leftHand';

  constructor() {
    // Matériaux
    const skin = new THREE.MeshStandardMaterial({ color: 0xe8b896, roughness: 0.55, metalness: 0.02 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0xf26b4f, roughness: 0.45, metalness: 0.05 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x2a4a6a, roughness: 0.7, metalness: 0.02 });
    const shoe = new THREE.MeshStandardMaterial({ color: 0x1a2530, roughness: 0.5, metalness: 0.1 });
    const hairMaterial = new THREE.MeshStandardMaterial({ color: 0x2a1f18, roughness: 0.85 });
    const eyeMaterial = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.2 });

    // Géométries partagées
    const sphereGeometry = new THREE.SphereGeometry(1, 24, 16);
    const armGeometry = createLimbGeometry(true);
    const legGeometry = createLimbGeometry(false);
    const torsoGeometry = createTorsoGeometry();
    const headGeometry = createHeadGeometry();

    // Torse, bassin, poitrine
    this.torso = new THREE.Mesh(torsoGeometry, shirt);
    this.pelvis = new THREE.Mesh(sphereGeometry, pants);
    this.chest = new THREE.Mesh(sphereGeometry, shirt);

    // Tête, cheveux, nez
    this.head = new THREE.Mesh(headGeometry, skin);
    this.hair = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.2),  // hémisphère
      hairMaterial,
    );
    this.nose = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.05, 8), skin);
    this.nose.rotation.x = Math.PI / 2;

    // Yeux
    const eyeGeo = new THREE.SphereGeometry(0.018, 12, 8);
    const leftEye = new THREE.Mesh(eyeGeo, eyeMaterial);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMaterial);
    this.eyes.push(leftEye, rightEye);

    // Ajoute au groupe, active ombres
    this.group.add(this.torso, this.pelvis, this.chest, this.head, this.hair, this.nose, leftEye, rightEye);
    for (const mesh of [this.torso, this.pelvis, this.chest, this.head, this.hair, this.nose, ...this.eyes]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }

    // Torse, bassin, poitrine = pickables pour sélection "torso"
    for (const mesh of [this.torso, this.pelvis, this.chest]) {
      mesh.material = (mesh.material as THREE.MeshStandardMaterial).clone();
      mesh.userData.bodyPart = true;
      this.pickables.push(mesh);
    }

    // Factory pour créer les 4 membres
    const makeLimb = (id: LimbId, hand: boolean, side: number): LimbVisual => {
      const material = hand ? skin : pants;
      const geometry = hand ? armGeometry : legGeometry;
      const upper = new THREE.Mesh(geometry, material);
      const lower = new THREE.Mesh(geometry, material);
      const joint = new THREE.Mesh(sphereGeometry, material);
      const end = hand
        ? new THREE.Mesh(createHandGeometry(), skin)
        : new THREE.Mesh(createFootGeometry(), shoe);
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

  /**
   * Définit la sélection courante (membre ou torse) et met à jour l'emissif des matériaux.
   * - selection === 'torso' : surligne torse, bassin, poitrine
   * - selection === limbId : surligne les 4 meshes du membre (upper, lower, joint, end)
   * Couleur emissif = 0x71e6c1 (vert clair), intensité = 0.65.
   * @param selection 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot' | 'torso'
   */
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

  /** Retourne la liste des meshes pickables pour le raycast (lecture seule). */
  getPickables(): readonly THREE.Mesh[] {
    return this.pickables;
  }

  /**
   * Met à jour tout le rig pour un frame : positions torse/bassin/poitrine/tête selon CoM + hipRotation,
   * puis résout l'IK 2 os pour chaque membre vers sa cible (state.limbs[id].target).
   * Utilise `solveTwoBoneIK` avec contraintes anatomiques (via limbId).
   * @param state État du grimpeur (CoM, hipRotation, limbs[].target)
   */
  update(state: ClimberState): void {
    const com = state.com;
    const hipShift = state.hipRotation * 0.06;

    // Positions torse/bassin/poitrine/tête (suivent le CoM avec décalage hipRotation)
    setVec3(this.pelvisPosition, com.x + hipShift, com.y - 0.18, com.z + 0.08);
    setVec3(this.chestPosition, com.x - hipShift * 0.5, com.y + 0.25, com.z + 0.04);
    setVec3(this.headPosition, com.x - hipShift * 0.7, com.y + 0.52, com.z + 0.04);
    setSegment(this.torso, this.pelvisPosition, this.chestPosition);
    placeEllipsoid(this.pelvis, this.pelvisPosition, 0.16, 0.12, 0.13);
    placeEllipsoid(this.chest, this.chestPosition, 0.17, 0.15, 0.13);

    // Tête
    this.head.position.set(this.headPosition.x, this.headPosition.y, this.headPosition.z);
    this.head.scale.set(1, 1, 1);

    // Cheveux (hémisphère sur le dessus)
    this.hair.position.set(this.headPosition.x, this.headPosition.y + 0.08, this.headPosition.z - 0.02);
    this.hair.scale.set(0.14, 0.1, 0.14);
    this.hair.rotation.z = -state.hipRotation * 0.12;

    // Nez
    this.nose.position.set(this.headPosition.x, this.headPosition.y - 0.01, this.headPosition.z + 0.13);
    this.nose.rotation.z = -state.hipRotation * 0.12;

    // Yeux
    const eyeOffsetX = 0.045;
    const eyeOffsetY = 0.03;
    const eyeOffsetZ = 0.115;
    this.eyes[0].position.set(
      this.headPosition.x - eyeOffsetX,
      this.headPosition.y + eyeOffsetY,
      this.headPosition.z + eyeOffsetZ,
    );
    this.eyes[1].position.set(
      this.headPosition.x + eyeOffsetX,
      this.headPosition.y + eyeOffsetY,
      this.headPosition.z + eyeOffsetZ,
    );

    // Membres : IK 2 os vers cible
    for (const id of limbIds) {
      const visual = this.limbs[id];
      const hand = id === 'leftHand' || id === 'rightHand';
      const side = id === 'leftHand' || id === 'leftFoot' ? -1 : 1;

      // Racine du membre (épaule/hanche) suit le CoM + hipShift
      setVec3(
        visual.root,
        com.x + side * (hand ? 0.22 : 0.14) + (hand ? -hipShift * 0.5 : hipShift),
        com.y + (hand ? 0.28 : -0.14),
        com.z + 0.04,
      );

      // Résout IK : root -> target, longueurs segments 0.52/0.58, hint bend, contraintes anatomiques
      solveTwoBoneIK(
        visual.root,
        state.limbs[id].target,
        hand ? 0.52 : 0.58,
        hand ? 0.52 : 0.58,
        visual.bend,
        visual.jointPosition,
        visual.endPosition,
        id,
      );

      // Positionne capsules upper/lower
      setSegment(visual.upper, visual.root, visual.jointPosition);
      setSegment(visual.lower, visual.jointPosition, visual.endPosition);

      // Joint (sphère)
      placeSphere(visual.joint, visual.jointPosition, hand ? 0.052 : 0.068);

      // Extrémité (main/pied)
      visual.end.position.set(visual.endPosition.x, visual.endPosition.y, visual.endPosition.z);
      if (hand) {
        visual.end.scale.set(0.07, 0.085, 0.05);  // main aplatie
        visual.end.quaternion.setFromUnitVectors(up, segmentDirection);
      } else {
        visual.end.position.z += 0.045;  // pied légèrement en avant
        visual.end.quaternion.identity();
      }
    }
  }
}
