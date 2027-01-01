import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import { PostProcessPipeline, PostProcessPresets } from '../game/postProcess';

// Mock Three.js post-processing
vi.mock('three/addons/postprocessing/EffectComposer.js', () => ({
  EffectComposer: vi.fn().mockImplementation(() => ({
    addPass: vi.fn(),
    render: vi.fn(),
    setSize: vi.fn(),
    dispose: vi.fn(),
  })),
}));

vi.mock('three/addons/postprocessing/RenderPass.js', () => ({
  RenderPass: vi.fn().mockImplementation(() => ({})),
}));

vi.mock('three/addons/postprocessing/SSAOPass.js', () => ({
  SSAOPass: vi.fn().mockImplementation(() => ({
    kernelRadius: 8,
    minDistance: 0.005,
    maxDistance: 0.1,
    ambientOnly: false,
  })),
}));

vi.mock('three/addons/postprocessing/SSRPass.js', () => ({
  SSRPass: vi.fn().mockImplementation(() => ({
    selects: [],
    maxDistance: 30,
    thickness: 0.5,
    opacity: 0.8,
    temporal: true,
    resolutionScale: 1.0,
  })),
}));

vi.mock('three/addons/postprocessing/UnrealBloomPass.js', () => ({
  UnrealBloomPass: vi.fn().mockImplementation(() => ({
    strength: 0.5,
    radius: 0.4,
    threshold: 0.85,
    resolution: new THREE.Vector2(),
  })),
}));

vi.mock('three/addons/postprocessing/OutputPass.js', () => ({
  OutputPass: vi.fn().mockImplementation(() => ({})),
}));

vi.mock('three/addons/postprocessing/VolumetricLightPass.js', () => ({
  VolumetricLightPass: vi.fn().mockImplementation(() => ({})),
}));

vi.mock('three/addons/postprocessing/ShaderPass.js', () => ({
  ShaderPass: vi.fn().mockImplementation((shader) => ({
    uniforms: shader.uniforms,
    enabled: true,
  })),
}));

describe('PostProcessPipeline', () => {
  let renderer: THREE.WebGLRenderer;
  let scene: THREE.Scene;
  let camera: THREE.Camera;
  let keyLight: THREE.Light;
  let pipeline: PostProcessPipeline;

  beforeEach(() => {
    renderer = new THREE.WebGLRenderer();
    renderer.setSize(800, 600);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(45, 800/600, 0.1, 100);
    keyLight = new THREE.DirectionalLight(0xffffff, 1);
    
    pipeline = new PostProcessPipeline(renderer, scene, camera, keyLight, {
      quality: 'high',
    });
  });

  it('creates pipeline with all passes for high quality', () => {
    const passes = pipeline.passes;
    
    expect(passes.composer).toBeDefined();
    expect(passes.renderPass).toBeDefined();
    expect(passes.ssaoPass).toBeDefined();
    expect(passes.ssrPass).toBeDefined();
    expect(passes.volumetricPass).toBeDefined();
    expect(passes.bloomPass).toBeDefined();
    expect(passes.chromaticPass).toBeDefined();
    expect(passes.vignettePass).toBeDefined();
    expect(passes.filmGrainPass).toBeDefined();
    expect(passes.dofPass).toBeDefined();
    expect(passes.outputPass).toBeDefined();
  });

  it('creates minimal pipeline for low quality', () => {
    const lowPipeline = new PostProcessPipeline(renderer, scene, camera, keyLight, {
      quality: 'low',
    });
    
    const passes = lowPipeline.passes;
    expect(passes.ssaoPass).toBeUndefined();
    expect(passes.ssrPass).toBeUndefined();
    expect(passes.volumetricPass).toBeUndefined();
    expect(passes.bloomPass).toBeUndefined();
    expect(passes.chromaticPass).toBeUndefined();
    expect(passes.filmGrainPass).toBeUndefined();
    expect(passes.dofPass).toBeUndefined();
    expect(passes.vignettePass).toBeDefined(); // Vignette toujours présente
    lowPipeline.dispose();
  });

  it('renders without error', () => {
    expect(() => pipeline.render(1/60)).not.toThrow();
  });

  it('resizes correctly', () => {
    expect(() => pipeline.resize(1024, 768)).not.toThrow();
  });

  it('sets reflective objects for SSR', () => {
    const objects = [new THREE.Mesh(), new THREE.Mesh()];
    expect(() => pipeline.setReflectiveObjects(objects)).not.toThrow();
  });

  it('controls chromatic aberration dynamically', () => {
    expect(() => pipeline.setChromaticAberration(true, 0.003)).not.toThrow();
    expect(() => pipeline.setChromaticAberration(false)).not.toThrow();
  });

  it('controls vignette intensity', () => {
    expect(() => pipeline.setVignette(0.5)).not.toThrow();
    expect(() => pipeline.setVignette(0)).not.toThrow();
    expect(() => pipeline.setVignette(1)).not.toThrow();
  });

  it('controls bloom parameters', () => {
    expect(() => pipeline.setBloom(1.0, 0.6, 0.7)).not.toThrow();
  });

  it('sets focus distance for DOF', () => {
    expect(() => pipeline.setFocusDistance(5, 3)).not.toThrow();
  });

  it('disposes cleanly', () => {
    expect(() => pipeline.dispose()).not.toThrow();
  });
});

describe('PostProcessPresets', () => {
  it('has all required presets', () => {
    expect(PostProcessPresets.performance).toBeDefined();
    expect(PostProcessPresets.balanced).toBeDefined();
    expect(PostProcessPresets.cinematic).toBeDefined();
    expect(PostProcessPresets.ultra).toBeDefined();
  });

  it('performance preset has minimal effects', () => {
    const p = PostProcessPresets.performance;
    expect(p.ssao).toBe(false);
    expect(p.ssr).toBe(false);
    expect(p.volumetric).toBe(false);
    expect(p.bloom).toBe(false);
    expect(p.chromaticAberration).toBe(false);
    expect(p.quality).toBe('low');
  });

  it('cinematic preset has all effects', () => {
    const p = PostProcessPresets.cinematic;
    expect(p.ssao).toBe(true);
    expect(p.ssr).toBe(true);
    expect(p.volumetric).toBe(true);
    expect(p.bloom).toBe(true);
    expect(p.chromaticAberration).toBe(true);
    expect(p.depthOfField).toBe(true);
    expect(p.quality).toBe('high');
  });

  it('ultra preset has maximum quality', () => {
    const p = PostProcessPresets.ultra;
    expect(p.quality).toBe('ultra');
  });
});

describe('Shader Uniforms', () => {
  it('ChromaticAberrationShader has correct uniforms', () => {
    const { ChromaticAberrationShader } = require('../game/postProcess');
    expect(ChromaticAberrationShader.uniforms.tDiffuse).toBeDefined();
    expect(ChromaticAberrationShader.uniforms.offset).toBeDefined();
    expect(ChromaticAberrationShader.uniforms.radial).toBeDefined();
  });

  it('VignetteShader has correct uniforms', () => {
    const { VignetteShader } = require('../game/postProcess');
    expect(VignetteShader.uniforms.tDiffuse).toBeDefined();
    expect(VignetteShader.uniforms.intensity).toBeDefined();
    expect(VignetteShader.uniforms.smoothness).toBeDefined();
    expect(VignetteShader.uniforms.color).toBeDefined();
  });

  it('FilmGrainShader has correct uniforms', () => {
    const { FilmGrainShader } = require('../game/postProcess');
    expect(FilmGrainShader.uniforms.tDiffuse).toBeDefined();
    expect(FilmGrainShader.uniforms.time).toBeDefined();
    expect(FilmGrainShader.uniforms.intensity).toBeDefined();
    expect(FilmGrainShader.uniforms.grayscale).toBeDefined();
  });

  it('DepthOfFieldShader has correct uniforms', () => {
    const { DepthOfFieldShader } = require('../game/postProcess');
    expect(DepthOfFieldShader.uniforms.tDiffuse).toBeDefined();
    expect(DepthOfFieldShader.uniforms.tDepth).toBeDefined();
    expect(DepthOfFieldShader.uniforms.focusDistance).toBeDefined();
    expect(DepthOfFieldShader.uniforms.focusRange).toBeDefined();
    expect(DepthOfFieldShader.uniforms.bokehScale).toBeDefined();
    expect(DepthOfFieldShader.uniforms.aperture).toBeDefined();
  });
});