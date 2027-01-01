import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import { RealisticCharacter, createSkinnedGeometry } from '../game/character';
import { SmoothIKSolver } from '../game/character';
import type { ClimberState, LimbId, Vec3 } from '../domain/types';
import { vec3 } from '../core/math';

// Mock THREE pour les tests
vi.mock('three', () => {
  const actual = vi.importActual('three');
  return {
    ...actual,
    SkinnedMesh: vi.fn().mockImplementation(() => ({
      skeleton: { update: vi.fn() },
      geometry: { dispose: vi.fn() },
      material: { dispose: vi.fn() },
      castShadow: true,
      receiveShadow: true,
      frustumCulled: false,
    })),
    Skeleton: vi.fn().mockImplementation(() => ({ update: vi.fn() })),
    Bone: vi.fn().mockImplementation(() => ({
      name: '',
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      parent: null,
      children: [],
      add: vi.fn(),
      getWorldPosition: vi.fn((v) => v.set(0, 0, 0)),
      getWorldQuaternion: vi.fn((q) => q.set(0, 0, 0, 1)),
      updateWorldMatrix: vi.fn(),
    })),
    Vector3: THREE.Vector3,
    Quaternion: THREE.Quaternion,
    Euler: THREE.Euler,
    Matrix4: THREE.Matrix4,
    BoxGeometry: THREE.BoxGeometry,
    CapsuleGeometry: THREE.CapsuleGeometry,
    SphereGeometry: THREE.SphereGeometry,
    CylinderGeometry: THREE.CylinderGeometry,
    BufferGeometry: THREE.BufferGeometry,
    Float32BufferAttribute: THREE.Float32BufferAttribute,
    Uint16BufferAttribute: THREE.Uint16BufferAttribute,
    MeshBasicMaterial: THREE.MeshBasicMaterial,
    MeshStandardMaterial: THREE.MeshStandardMaterial,
    Mesh: THREE.Mesh,
    Group: THREE.Group,
    DataTexture: THREE.DataTexture,
    RepeatWrapping: THREE.RepeatWrapping,
    SRGBColorSpace: THREE.SRGBColorSpace,
    Color: THREE.Color,
    MathUtils: THREE.MathUtils,
  };
});

describe('Character System', () => {
  describe('createSkinnedGeometry', () => {
    it('creates a valid skinned geometry with skeleton', () => {
      const { geometry, skeleton, bones } = createSkinnedGeometry();
      
      expect(geometry).toBeDefined();
      expect(skeleton).toBeDefined();
      expect(bones).toBeDefined();
      expect(bones.length).toBeGreaterThan(50); // ~60 bones with fingers
      
      // Vérifier attributs skinning
      expect(geometry.attributes.skinIndex).toBeDefined();
      expect(geometry.attributes.skinWeight).toBeDefined();
      expect(geometry.index).toBeDefined();
    });

    it('has correct bone hierarchy', () => {
      const { bones } = createSkinnedGeometry();
      const boneNames = bones.map(b => b.name);
      
      // Os principaux présents
      expect(boneNames).toContain('root');
      expect(boneNames).toContain('pelvis');
      expect(boneNames).toContain('spine1');
      expect(boneNames).toContain('spine2');
      expect(boneNames).toContain('neck');
      expect(boneNames).toContain('head');
      expect(boneNames).toContain('leftUpperArm');
      expect(boneNames).toContain('rightUpperArm');
      expect(boneNames).toContain('leftUpperLeg');
      expect(boneNames).toContain('rightUpperLeg');
    });
  });

  describe('RealisticCharacter', () => {
    let character: RealisticCharacter;

    beforeEach(() => {
      character = new RealisticCharacter();
    });

    it('initializes with mesh and skeleton', () => {
      expect(character.mesh).toBeDefined();
      expect(character.skeleton).toBeDefined();
      expect(character.bones.size).toBeGreaterThan(50);
      expect(character.group).toBeDefined();
    });

    it('has pickables for all limbs and torso', () => {
      const pickables = character.getPickables();
      expect(pickables.length).toBeGreaterThanOrEqual(7); // 4 limbs + 3 torso parts
    });

    it('can set selection', () => {
      character.setSelection('leftHand');
      character.setSelection('torso');
      character.setSelection('rightFoot');
      // Ne doit pas throw
    });

    it('updates without error', () => {
      const state: ClimberState = {
        com: vec3(0, 1.6, 0.5),
        energy: 100,
        slipProgress: 0,
        slipRisk: 0,
        zipWindow: 0,
        stable: true,
        falling: false,
        fallSpeed: 0,
        hipRotation: 0,
        movement: 0,
        limbs: {
          leftHand: { id: 'leftHand', holdId: null, target: vec3(-0.4, 1.8, 0.5), flagging: false, smearing: false },
          rightHand: { id: 'rightHand', holdId: null, target: vec3(0.4, 1.8, 0.5), flagging: false, smearing: false },
          leftFoot: { id: 'leftFoot', holdId: null, target: vec3(-0.2, 1.0, 0.5), flagging: false, smearing: false },
          rightFoot: { id: 'rightFoot', holdId: null, target: vec3(0.2, 1.0, 0.5), flagging: false, smearing: false },
        },
        supportHull: [],
      };
      
      expect(() => character.update(state, 1/60)).not.toThrow();
    });

    it('disposes cleanly', () => {
      expect(() => character.dispose()).not.toThrow();
    });
  });

  describe('SmoothIKSolver', () => {
    it('creates chains for all four limbs', () => {
      const { bones: threeBones } = createSkinnedGeometry();
      const boneMap = new Map(threeBones.map(b => [b.name, b]));
      const skelMap = new Map(); // Simplified for test
      
      const solver = new SmoothIKSolver(skelMap);
      
      // Vérifier que les chaînes sont définies
      expect((solver as any).chains.size).toBe(4);
      expect((solver as any).chains.has('leftArm')).toBe(true);
      expect((solver as any).chains.has('rightArm')).toBe(true);
      expect((solver as any).chains.has('leftLeg')).toBe(true);
      expect((solver as any).chains.has('rightLeg')).toBe(true);
    });

    it('can set targets', () => {
      const { bones: threeBones } = createSkinnedGeometry();
      const skelMap = new Map();
      const solver = new SmoothIKSolver(skelMap);
      
      const target = new THREE.Vector3(1, 2, 3);
      expect(() => solver.setTarget('leftArm', target)).not.toThrow();
    });
  });
});

describe('Character Proportions', () => {
  it('has anthropometrically correct ratios', () => {
    // Vérifier les proportions de base
    const { upperArm, lowerArm, upperLeg, lowerLeg } = require('../game/character').BONE_LENGTHS;
    
    // Bras : upperArm ~ lowerArm (légèrement plus long)
    expect(upperArm / lowerArm).toBeGreaterThan(1.0);
    expect(upperArm / lowerArm).toBeLessThan(1.5);
    
    // Jambes : upperLeg ~ lowerLeg
    expect(upperLeg / lowerLeg).toBeGreaterThan(0.9);
    expect(upperLeg / lowerLeg).toBeLessThan(1.2);
    
    // Ratio bras/jambes réaliste
    expect((upperArm + lowerArm) / (upperLeg + lowerLeg)).toBeLessThan(1.0);
  });
});