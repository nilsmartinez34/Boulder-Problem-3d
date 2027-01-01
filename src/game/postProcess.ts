import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { SSRPass } from 'three/addons/postprocessing/SSRPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { VolumetricLightPass } from 'three/addons/postprocessing/VolumetricLightPass.js';

/**
 * Pipeline de post-processing photoréaliste complet.
 * Ordre : Render → SSR → SSAO → Volumetric → Bloom → ChromaticAberration → Output
 *
 * @module game/postProcess
 */

// ============================================================================
// SHADERS CUSTOM
// ============================================================================

const ChromaticAberrationShader = {
  uniforms: {
    tDiffuse: { value: null },
    offset: { value: 0.0015 },
    radial: { value: false },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float offset;
    uniform bool radial;
    varying vec2 vUv;
    
    void main() {
      vec2 center = vec2(0.5);
      vec2 dir = vUv - center;
      float dist = length(dir);
      float factor = radial ? dist * 2.0 : 1.0;
      
      vec2 uvOffset = dir * offset * factor;
      
      float r = texture2D(tDiffuse, vUv + uvOffset).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - uvOffset).b;
      
      gl_FragColor = vec4(r, g, b, 1.0);
    }
  `,
};

const VignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    intensity: { value: 0.4 },
    smoothness: { value: 0.6 },
    color: { value: new THREE.Color(0x000000) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float intensity;
    uniform float smoothness;
    uniform vec3 color;
    varying vec2 vUv;
    
    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec2 center = vUv - vec2(0.5);
      float dist = length(center) * sqrt(2.0);
      float vignette = smoothstep(1.0 - smoothness, 1.0, dist);
      vignette = 1.0 - vignette * intensity;
      gl_FragColor = vec4(tex.rgb * vignette + color * (1.0 - vignette), tex.a);
    }
  `,
};

const FilmGrainShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    intensity: { value: 0.03 },
    grayscale: { value: false },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float intensity;
    uniform bool grayscale;
    varying vec2 vUv;
    
    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }
    
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      float noise = rand(vUv * 100.0 + time) * 2.0 - 1.0;
      vec3 grain = vec3(noise) * intensity;
      vec3 result = color.rgb + grain;
      if (grayscale) {
        float gray = dot(result, vec3(0.299, 0.587, 0.114));
        result = vec3(gray);
      }
      gl_FragColor = vec4(result, color.a);
    }
  `,
};

const DepthOfFieldShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    focusDistance: { value: 10.0 },
    focusRange: { value: 5.0 },
    bokehScale: { value: 1.5 },
    aperture: { value: 0.1 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform float focusDistance;
    uniform float focusRange;
    uniform float bokehScale;
    uniform float aperture;
    varying vec2 vUv;
    
    vec3 bokeh(sampler2D tex, vec2 uv, float coc) {
      vec3 color = vec3(0.0);
      float total = 0.0;
      // Hexagonal bokeh pattern
      for (int i = 0; i < 7; i++) {
        float angle = float(i) * 3.14159 * 2.0 / 7.0;
        vec2 offset = vec2(cos(angle), sin(angle)) * coc * bokehScale;
        vec3 sample = texture2D(tex, uv + offset).rgb;
        float w = 1.0 - length(offset) / (coc * bokehScale);
        color += sample * w;
        total += w;
      }
      color += texture2D(tex, uv).rgb;
      total += 1.0;
      return color / total;
    }
    
    void main() {
      float depth = texture2D(tDepth, vUv).r;
      float coc = abs(depth - focusDistance) / focusRange * aperture;
      
      if (coc < 0.005) {
        gl_FragColor = texture2D(tDiffuse, vUv);
      } else {
        vec3 color = bokeh(tDiffuse, vUv, coc);
        gl_FragColor = vec4(color, 1.0);
      }
    }
  `,
};

// ============================================================================
// POST-PROCESS PIPELINE CLASS
// ============================================================================

export interface PostProcessConfig {
  ssao: boolean;
  ssr: boolean;
  volumetric: boolean;
  bloom: boolean;
  chromaticAberration: boolean;
  vignette: boolean;
  filmGrain: boolean;
  depthOfField: boolean;
  quality: 'low' | 'medium' | 'high' | 'ultra';
}

export interface PostProcessPasses {
  composer: EffectComposer;
  renderPass: RenderPass;
  ssaoPass?: SSAOPass;
  ssrPass?: SSRPass;
  volumetricPass?: VolumetricLightPass;
  bloomPass?: UnrealBloomPass;
  chromaticPass?: ShaderPass;
  vignettePass?: ShaderPass;
  filmGrainPass?: ShaderPass;
  dofPass?: ShaderPass;
  outputPass: OutputPass;
}

export class PostProcessPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;
  private readonly keyLight: THREE.Light | null;
  
  public readonly passes: PostProcessPasses;
  private config: PostProcessConfig;
  private chromaticIntensity = 0;
  private vignetteIntensity = 0.3;
  private time = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    keyLight: THREE.Light | null = null,
    config: Partial<PostProcessConfig> = {}
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.keyLight = keyLight;

    // Config par défaut selon qualité
    const quality = config.quality || 'high';
    this.config = this.getQualityConfig(quality);
    Object.assign(this.config, config);

    this.passes = this.createPipeline();
  }

  private getQualityConfig(quality: string): PostProcessConfig {
    const configs: Record<string, PostProcessConfig> = {
      low: {
        ssao: false,
        ssr: false,
        volumetric: false,
        bloom: false,
        chromaticAberration: false,
        vignette: true,
        filmGrain: false,
        depthOfField: false,
        quality: 'low',
      },
      medium: {
        ssao: true,
        ssr: false,
        volumetric: true,
        bloom: true,
        chromaticAberration: true,
        vignette: true,
        filmGrain: true,
        depthOfField: false,
        quality: 'medium',
      },
      high: {
        ssao: true,
        ssr: true,
        volumetric: true,
        bloom: true,
        chromaticAberration: true,
        vignette: true,
        filmGrain: true,
        depthOfField: true,
        quality: 'high',
      },
      ultra: {
        ssao: true,
        ssr: true,
        volumetric: true,
        bloom: true,
        chromaticAberration: true,
        vignette: true,
        filmGrain: true,
        depthOfField: true,
        quality: 'ultra',
      },
    };
    return configs[quality] || configs.high;
  }

  private createPipeline(): PostProcessPasses {
    const composer = new EffectComposer(this.renderer);
    const passes: PostProcessPasses = {
      composer,
      renderPass: new RenderPass(this.scene, this.camera),
      outputPass: new OutputPass(),
    };

    // 1. Render Pass
    composer.addPass(passes.renderPass);

    // 2. SSR (Screen Space Reflections) - avant SSAO pour avoir les reflets dans l'AO
    if (this.config.ssr) {
      passes.ssrPass = new SSRPass({
        renderer: this.renderer,
        scene: this.scene,
        camera: this.camera,
        width: this.renderer.domElement.width,
        height: this.renderer.domElement.height,
        selects: [], // Sera rempli dynamiquement
        maxDistance: this.config.quality === 'ultra' ? 50 : 30,
        thickness: this.config.quality === 'ultra' ? 1.0 : 0.5,
        opacity: 0.8,
        temporal: true,
        resolutionScale: this.config.quality === 'low' ? 0.5 : this.config.quality === 'medium' ? 0.75 : 1.0,
      });
      composer.addPass(passes.ssrPass);
    }

    // 3. SSAO (Screen Space Ambient Occlusion)
    if (this.config.ssao) {
      const ssaoResolution = this.config.quality === 'low' ? 256 : 
                            this.config.quality === 'medium' ? 512 : 
                            this.config.quality === 'high' ? 768 : 1024;
      
      passes.ssaoPass = new SSAOPass(this.scene, this.camera, ssaoResolution, ssaoResolution);
      passes.ssaoPass.kernelRadius = this.config.quality === 'ultra' ? 16 : 12;
      passes.ssaoPass.minDistance = 0.001;
      passes.ssaoPass.maxDistance = this.config.quality === 'ultra' ? 0.5 : 0.3;
      passes.ssaoPass.ambientOnly = false;
      composer.addPass(passes.ssaoPass);
    }

    // 4. Volumetric Lighting (God Rays)
    if (this.config.volumetric && this.keyLight) {
      passes.volumetricPass = new VolumetricLightPass(
        this.scene,
        this.camera,
        this.keyLight,
        this.config.quality === 'low' ? 256 : 
        this.config.quality === 'medium' ? 512 : 768,
        this.config.quality === 'low' ? 256 : 
        this.config.quality === 'medium' ? 512 : 768,
        0.4,  // density
        0.9,  // weight
        0.15  // decay
      );
      composer.addPass(passes.volumetricPass);
    }

    // 5. Bloom (Unreal Bloom)
    if (this.config.bloom) {
      passes.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(this.renderer.domElement.width, this.renderer.domElement.height),
        0.5,   // strength
        0.4,   // radius
        0.85   // threshold
      );
      composer.addPass(passes.bloomPass);
    }

    // 6. Chromatic Aberration (dynamique, activé seulement quand nécessaire)
    if (this.config.chromaticAberration) {
      passes.chromaticPass = new ShaderPass(ChromaticAberrationShader);
      passes.chromaticPass.enabled = false; // Activé via setChromaticAberration()
      composer.addPass(passes.chromaticPass);
    }

    // 7. Vignette
    if (this.config.vignette) {
      passes.vignettePass = new ShaderPass(VignetteShader);
      composer.addPass(passes.vignettePass);
    }

    // 8. Film Grain
    if (this.config.filmGrain) {
      passes.filmGrainPass = new ShaderPass(FilmGrainShader);
      composer.addPass(passes.filmGrainPass);
    }

    // 9. Depth of Field
    if (this.config.depthOfField) {
      passes.dofPass = new ShaderPass(DepthOfFieldShader);
      passes.dofPass.enabled = false; // Optionnel, coûteux
      composer.addPass(passes.dofPass);
    }

    // 10. Output Pass (toujours en dernier)
    composer.addPass(passes.outputPass);

    return passes;
  }

  /** Render un frame complet */
  render(deltaTime: number): void {
    this.time += deltaTime;
    
    // Mettre à jour les uniforms animés
    if (this.passes.filmGrainPass) {
      this.passes.filmGrainPass.uniforms.time.value = this.time;
    }

    // Mettre à jour SSR selects (objets réfléchissants)
    if (this.passes.ssrPass) {
      // Les selects sont mis à jour via setReflectiveObjects()
    }

    this.passes.composer.render();
  }

  /** Redimensionner le pipeline */
  resize(width: number, height: number): void {
    this.passes.composer.setSize(width, height);
    
    if (this.passes.ssrPass) {
      // SSRPass n'a pas de setSize direct, recréer si nécessaire
    }
    if (this.passes.bloomPass) {
      this.passes.bloomPass.resolution.set(width, height);
    }
  }

  /** Définir les objets réfléchissants pour SSR */
  setReflectiveObjects(objects: THREE.Object3D[]): void {
    if (this.passes.ssrPass) {
      this.passes.ssrPass.selects = objects;
    }
  }

  /** Activer/désactiver l'aberration chromatique (pour slipRisk) */
  setChromaticAberration(enabled: boolean, intensity = 0.0015): void {
    if (this.passes.chromaticPass) {
      this.passes.chromaticPass.enabled = enabled;
      this.chromaticIntensity = intensity;
      this.passes.chromaticPass.uniforms.offset.value = intensity;
    }
  }

  /** Mettre à jour l'intensité de la vignette (pour slipRisk) */
  setVignette(intensity: number): void {
    if (this.passes.vignettePass) {
      this.vignetteIntensity = THREE.MathUtils.clamp(intensity, 0, 1);
      this.passes.vignettePass.uniforms.intensity.value = this.vignetteIntensity;
    }
  }

  /** Mettre à jour le bloom (pour effets spéciaux) */
  setBloom(strength: number, radius = 0.4, threshold = 0.85): void {
    if (this.passes.bloomPass) {
      this.passes.bloomPass.strength = strength;
      this.passes.bloomPass.radius = radius;
      this.passes.bloomPass.threshold = threshold;
    }
  }

  /** Mettre à jour la distance de focus pour DOF */
  setFocusDistance(distance: number, range = 5.0): void {
    if (this.passes.dofPass) {
      this.passes.dofPass.uniforms.focusDistance.value = distance;
      this.passes.dofPass.uniforms.focusRange.value = range;
    }
  }

  /** Changer la qualité à la volée */
  setQuality(quality: 'low' | 'medium' | 'high' | 'ultra'): void {
    this.config = this.getQualityConfig(quality);
    // Note: changer la qualité nécessite de recréer le pipeline
    // Pour l'instant, on met à jour les paramètres modifiables
    if (this.passes.ssaoPass) {
      this.passes.ssaoPass.kernelRadius = quality === 'ultra' ? 16 : quality === 'high' ? 12 : 8;
    }
  }

  dispose(): void {
    this.passes.composer.dispose();
    // Les passes individuelles se disposent avec le composer
  }
}

// ============================================================================
// PRESET CONFIGS
// ============================================================================

export const PostProcessPresets = {
  // Gameplay fluide, minimal
  performance: {
    ssao: false,
    ssr: false,
    volumetric: false,
    bloom: false,
    chromaticAberration: false,
    vignette: true,
    filmGrain: false,
    depthOfField: false,
    quality: 'low' as const,
  },
  
  // Équilibré
  balanced: {
    ssao: true,
    ssr: false,
    volumetric: true,
    bloom: true,
    chromaticAberration: true,
    vignette: true,
    filmGrain: true,
    depthOfField: false,
    quality: 'medium' as const,
  },
  
  // Photorealiste complet
  cinematic: {
    ssao: true,
    ssr: true,
    volumetric: true,
    bloom: true,
    chromaticAberration: true,
    vignette: true,
    filmGrain: true,
    depthOfField: true,
    quality: 'high' as const,
  },
  
  // Maximum qualité
  ultra: {
    ssao: true,
    ssr: true,
    volumetric: true,
    bloom: true,
    chromaticAberration: true,
    vignette: true,
    filmGrain: true,
    depthOfField: true,
    quality: 'ultra' as const,
  },
} as const;