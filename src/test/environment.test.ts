import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import { createClimbingGymEnvironment, setupHDRIEnvironment, createProceduralEnvironment } from '../game/environment';
import type { BoulderDefinition, BlockStyle } from '../domain/types';

// Mock THREE loaders
vi.mock('three/addons/loaders/RGBELoader.js', () => ({
  RGBELoader: vi.fn().mockImplementation(() => ({
    setDataType: vi.fn(),
    loadAsync: vi.fn().mockRejectedValue(new Error('HDRI not available in test')),
  })),
}));

// Pas de contexte WebGL dans Node : on remplace seulement PMREMGenerator
vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  return {
    ...actual,
    PMREMGenerator: vi.fn().mockImplementation(() => ({
      compileEquirectangularShader: vi.fn(),
      fromScene: vi.fn(() => ({ texture: new actual.DataTexture() })),
      dispose: vi.fn(),
    })),
  };
});

const createRenderer = () => ({ dispose: vi.fn() }) as unknown as THREE.WebGLRenderer;

describe('Environment System', () => {
  describe('createClimbingGymEnvironment', () => {
    let mockBlock: BoulderDefinition;
    let environment: ReturnType<typeof createClimbingGymEnvironment>;

    beforeEach(() => {
      mockBlock = {
        schemaVersion: 1,
        id: 'test',
        name: 'Test Block',
        style: 'comp',
        mode: 'free',
        wall: { width: 4, height: 5, overhang: 0.25, frictionCoeff: 0.82 },
        holds: [],
        volumes: [],
        start: { hands: ['h1', 'h2'], feet: ['f1', 'f2'] },
        top: { hands: ['top1', 'top2'] },
      };
      
      environment = createClimbingGymEnvironment(mockBlock);
    });

    it('creates a group with all environment elements', () => {
      expect(environment.group).toBeInstanceOf(THREE.Group);
      expect(environment.group.children.length).toBeGreaterThan(10);
    });

    it('includes floor/tatami', () => {
      const floor = environment.group.children.find(c => 
        c instanceof THREE.Mesh && c.geometry instanceof THREE.PlaneGeometry
      );
      expect(floor).toBeDefined();
    });

    it('includes perimeter walls', () => {
      const walls = environment.group.children.filter(c => 
        c instanceof THREE.Mesh && c.geometry instanceof THREE.BoxGeometry
      );
      expect(walls.length).toBeGreaterThanOrEqual(4);
    });

    it('includes structural beams', () => {
      const beams = environment.group.children.filter(c => 
        c instanceof THREE.Mesh && c.geometry instanceof THREE.CylinderGeometry
      );
      expect(beams.length).toBeGreaterThan(0);
    });

    it('includes spotlights', () => {
      const lights = environment.group.children.filter(c => 
        c instanceof THREE.SpotLight
      );
      expect(lights.length).toBeGreaterThan(0);
    });

    it('includes props (crashpads, buckets, benches)', () => {
      // Les props sont des Groups
      const props = environment.group.children.filter(c => c instanceof THREE.Group);
      expect(props.length).toBeGreaterThan(5);
    });

    it('disposes cleanly', () => {
      expect(() => environment.dispose()).not.toThrow();
    });

    it('applies style-specific colors', () => {
      const compBlock = { ...mockBlock, style: 'comp' as BlockStyle };
      const psychoBlock = { ...mockBlock, style: 'psycho' as BlockStyle };
      const sprayBlock = { ...mockBlock, style: 'spray' as BlockStyle };
      
      const compEnv = createClimbingGymEnvironment(compBlock);
      const psychoEnv = createClimbingGymEnvironment(psychoBlock);
      const sprayEnv = createClimbingGymEnvironment(sprayBlock);
      
      // Tous doivent se créer sans erreur
      expect(compEnv.group).toBeDefined();
      expect(psychoEnv.group).toBeDefined();
      expect(sprayEnv.group).toBeDefined();
      
      compEnv.dispose();
      psychoEnv.dispose();
      sprayEnv.dispose();
    });
  });

  describe('setupHDRIEnvironment', () => {
    it('falls back to procedural when HDRI fails', async () => {
      const renderer = createRenderer();
      const scene = new THREE.Scene();
      
      const env = await setupHDRIEnvironment(renderer, scene, '/fake/path.hdr');
      
      expect(env.envMap).toBeDefined();
      expect(env.dispose).toBeDefined();
      
      env.dispose();
      renderer.dispose();
    });

    it('configures scene environment and background', async () => {
      const renderer = createRenderer();
      const scene = new THREE.Scene();
      
      await setupHDRIEnvironment(renderer, scene);
      
      expect(scene.environment).toBeDefined();
      expect(scene.background).toBeDefined();
      
      renderer.dispose();
    });
  });

  describe('createProceduralEnvironment', () => {
    it('creates a valid environment map', () => {
      const renderer = createRenderer();
      const scene = new THREE.Scene();
      
      const env = createProceduralEnvironment(renderer, scene);
      
      expect(env.envMap).toBeDefined();
      expect(env.dispose).toBeDefined();
      
      env.dispose();
      renderer.dispose();
    });
  });
});

describe('Environment Props', () => {
  it('crashpad has correct structure', () => {
    // Test indirect via createClimbingGymEnvironment
    const mockBlock: BoulderDefinition = {
      schemaVersion: 1,
      id: 'test',
      name: 'Test',
      style: 'comp',
      mode: 'free',
      wall: { width: 4, height: 5, overhang: 0.25, frictionCoeff: 0.82 },
      holds: [],
      volumes: [],
      start: { hands: ['h1', 'h2'], feet: ['f1', 'f2'] },
      top: { hands: ['top1', 'top2'] },
    };
    
    const env = createClimbingGymEnvironment(mockBlock);
    
    // Vérifier qu'il y a des crashpads (groups avec meshes BoxGeometry)
    const crashpads = env.group.children.filter(c => 
      c instanceof THREE.Group && 
      c.children.some(m => m instanceof THREE.Mesh && m.geometry instanceof THREE.BoxGeometry)
    );
    expect(crashpads.length).toBeGreaterThan(0);
    
    env.dispose();
  });

  it('chalk bucket has chalk visible', () => {
    const mockBlock: BoulderDefinition = {
      schemaVersion: 1,
      id: 'test',
      name: 'Test',
      style: 'comp',
      mode: 'free',
      wall: { width: 4, height: 5, overhang: 0.25, frictionCoeff: 0.82 },
      holds: [],
      volumes: [],
      start: { hands: ['h1', 'h2'], feet: ['f1', 'f2'] },
      top: { hands: ['top1', 'top2'] },
    };
    
    const env = createClimbingGymEnvironment(mockBlock);
    
    // Les buckets sont dans les props
    const buckets = env.group.children.filter(c => 
      c instanceof THREE.Group && 
      c.children.some(m => m instanceof THREE.Mesh && m.geometry instanceof THREE.CylinderGeometry)
    );
    expect(buckets.length).toBeGreaterThan(0);
    
    env.dispose();
  });
});