# Plan d'upgrade Réalisme — Boulder Problem 3D

## Vision

Transformer le prototype en expérience visuelle **photoréaliste** et gameplay **fluide/réactif**, avec :
- **Rendu PBR complet** : HDRI, IBL, SSR, volumetric, bloom, chromatic aberration
- **Background immersif** : Salle d'escalade complète (murs périphériques, poutres, public, éclairage scénique)
- **Gameplay fluide** : IK prédictif, momentum, interpolation temporelle, input prediction
- **Feedback sensoriel** : Particules magnésie, sons spatiaux, vibration, chromatic aberration sur slip

---

## 1. Rendu — Pipeline Photorealiste

### 1.1 Environment & IBL (Image-Based Lighting)

```typescript
// Nouveaux imports
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { PMREMGenerator } from 'three/addons/environments/PMREMGenerator.js';

// Remplacer RoomEnvironment par HDRI réelle
async function setupHDRIEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene): Promise<void> {
  const pmrem = new PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  
  const rgbeLoader = new RGBELoader();
  // HDRI gratuite : https://polyhaven.com/hdri
  const hdri = await rgbeLoader.loadAsync('/hdri/climbing_gym_4k.hdr');
  const envMap = pmrem.fromEquirectangular(hdri).texture;
  
  scene.environment = envMap;
  scene.environmentIntensity = 1.0;
  scene.background = envMap; // ou garder couleur + envMap pour reflets
  
  hdri.dispose();
  pmrem.dispose();
}
```

**HDRI recommandées** (Poly Haven, 4k gratuites) :
- `climbing_gym_4k.hdr` — salle d'escalade réelle
- `warehouse_4k.hdr` — entrepôt industriel
- `studio_small_07_4k.hdr` — studio photo contrôlé

### 1.2 Screen Space Reflections (SSR)

```typescript
import { SSRPass } from 'three/addons/postprocessing/SSRPass.js';

// Dans composer
const ssrPass = new SSRPass({
  renderer,
  scene,
  camera,
  width: window.innerWidth,
  height: window.innerHeight,
  selects: [holdsMesh, wallMesh, volumesMesh], // objets réfléchissants
  maxDistance: 10,
  thickness: 0.5,
  opacity: 0.8,
  temporal: true, // TAA pour réduire le bruit
});
composer.addPass(ssrPass);
```

### 1.3 Volumetric Lighting (God Rays)

```typescript
import { VolumetricLightPass } from 'three/addons/postprocessing/VolumetricLightPass.js';

// Lumière volumétrique pour key light
const volumetricPass = new VolumetricLightPass(
  scene, camera, keyLight, 
  512, 512, // resolution
  0.3,      // density
  0.8,      // weight
  0.1       // decay
);
composer.addPass(volumetricPass);
```

### 1.4 Bloom & Chromatic Aberration

```typescript
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { ChromaticAberrationShader } from 'three/addons/shaders/ChromaticAberrationShader.js';

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.6,   // strength
  0.4,   // radius
  0.85   // threshold
);

const chromaticPass = new ShaderPass(ChromaticAberrationShader);
chromaticPass.uniforms['offset'].value = 0.0015;

// Activer chromatic aberration seulement pendant slipRisk > 0.5
function updateChromaticAberration(slipRisk: number): void {
  chromaticPass.enabled = slipRisk > 0.5;
  chromaticPass.uniforms['offset'].value = THREE.MathUtils.lerp(0, 0.003, slipRisk);
}
```

### 1.5 Pipeline Complet (Ordre)

```
RenderPass → SSRPass → SSAOPass → VolumetricLightPass → UnrealBloomPass → ChromaticAberrationPass → OutputPass
```

### 1.6 Matériaux PBR Avancés

```typescript
// Mur : matériau avec clearcoat, sheen, transmission pour résine humide
const wallMaterial = new THREE.MeshPhysicalMaterial({
  color: 0x8a9ba8,
  roughness: 0.7,
  metalness: 0.05,
  clearcoat: 0.3,
  clearcoatRoughness: 0.2,
  sheen: 0.4,
  sheenRoughness: 0.5,
  sheenColor: new THREE.Color(0xffffff),
  transmission: 0.05, // légère translucidité résine
  thickness: 0.02,
  envMapIntensity: 1.2,
  map: wallTextures.map,
  normalMap: wallTextures.normalMap,
  normalScale: new THREE.Vector2(1.2, 1.2),
  roughnessMap: wallTextures.roughnessMap,
});

// Prises : matériaux par type avec usure dynamique
function createHoldMaterial(type: HoldType, wear: number): THREE.MeshPhysicalMaterial {
  const base = HOLD_MATERIAL_PRESETS[type];
  return new THREE.MeshPhysicalMaterial({
    ...base,
    roughness: THREE.MathUtils.lerp(base.roughness, 0.9, wear * 0.5),
    clearcoat: THREE.MathUtils.lerp(base.clearcoat, 0, wear),
    envMapIntensity: 1.0 - wear * 0.3,
  });
}
```

---

## 2. Background Scene — Salle d'Escalade Complète

### 2.1 Architecture de la Salle

```typescript
class ClimbingGymEnvironment {
  private readonly group = new THREE.Group();
  
  async initialize(renderer: THREE.WebGLRenderer): Promise<void> {
    // 1. Sol complet (tatami, zone réception, public)
    this.buildFloor();
    
    // 2. Murs périphériques (panneaux bois/béton, fenêtres, portes)
    this.buildPerimeterWalls();
    
    // 3. Structure métallique (poutres IPN, tirants, éclairage suspendu)
    this.buildStructure();
    
    // 4. Zones annexes (zone repos, vestiaires, mur d'entraînement)
    this.buildAdjacentAreas();
    
    // 5. Props (crashpads, seaux magnésie, bancs, tableaux scores)
    this.buildProps();
    
    // 6. Éclairage scénique (projecteurs, spots, néons)
    this.setupStageLighting();
  }
  
  private buildFloor(): void {
    // Zone principale : tatami 20x20m
    const tatamiGeo = new THREE.PlaneGeometry(40, 40);
    const tatamiMat = new THREE.MeshStandardMaterial({
      color: 0x2d3a2d,
      roughness: 0.95,
      metalness: 0,
      normalMap: createTatamiNormalMap(),
      normalScale: new THREE.Vector2(0.3, 0.3),
    });
    const tatami = new THREE.Mesh(tatamiGeo, tatamiMat);
    tatami.rotation.x = -Math.PI / 2;
    tatami.position.y = -0.08;
    tatami.receiveShadow = true;
    this.group.add(tatami);
    
    // Zone réception : crashpads empilés
    this.buildCrashpadZone();
  }
  
  private buildPerimeterWalls(): void {
    // Murs latéraux avec texture bois/béton
    // Fenêtres avec verre (transmission + reflets)
    // Portes, issues de secours
    // Prises d'entraînement sur murs latéraux
  }
  
  private buildStructure(): void {
    // Poutres IPN (InstancedMesh pour performance)
    // Éclairage suspendu (spots mobiles, néons)
    // Système ventilation visible
  }
  
  private buildProps(): void {
    // Crashpads (géométrie souple, tissu)
    // Seaux magnésie (particules interactives)
    // Bancs, porte-gourdes, tableaux
    // Public (silhouettes low-poly animées)
  }
  
  private setupStageLighting(): void {
    // Projecteurs DMX programmables
    // Spots suiveurs sur le grimpeur
    // Ambiance colorée selon style (comp/psycho/spray)
  }
}
```

### 2.2 Skybox / HDRI Background

```typescript
// Option A : HDRI comme background (déjà fait via scene.background)
// Option B : Skybox procédurale jour/nuit
class Skybox {
  private readonly mesh: THREE.Mesh;
  
  constructor() {
    const geometry = new THREE.SphereGeometry(500, 32, 16);
    geometry.scale(-1, 1, 1); // inverser normales
    
    const material = new THREE.ShaderMaterial({
      uniforms: {
        sunPosition: { value: new THREE.Vector3() },
        time: { value: 0 },
        turbidity: { value: 2.5 },
        rayleigh: { value: 1.0 },
        mieCoefficient: { value: 0.005 },
        mieDirectionalG: { value: 0.8 },
        luminance: { value: 1.0 },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
    });
    
    this.mesh = new THREE.Mesh(geometry, material);
  }
  
  update(time: number, sunPos: THREE.Vector3): void {
    this.mesh.material.uniforms.time.value = time;
    this.mesh.material.uniforms.sunPosition.value.copy(sunPos);
  }
}
```

---

## 3. Gameplay Fluide — Physique & Contrôles

### 3.1 IK Prédictif & Lissage Temporel

```typescript
// src/core/smoothIK.ts
interface IKTarget {
  current: THREE.Vector3;
  target: THREE.Vector3;
  velocity: THREE.Vector3;
  maxSpeed: number;
  damping: number;
}

class SmoothIKSolver {
  private readonly limbTargets: Map<LimbId, IKTarget> = new Map();
  
  update(limbId: LimbId, desiredTarget: THREE.Vector3, dt: number): THREE.Vector3 {
    const ik = this.limbTargets.get(limbId) || {
      current: desiredTarget.clone(),
      target: desiredTarget.clone(),
      velocity: new THREE.Vector3(),
      maxSpeed: 8.0,  // m/s
      damping: 0.15,
    };
    
    ik.target.copy(desiredTarget);
    
    // Spring-damper system (critically damped)
    const toTarget = new THREE.Vector3().subVectors(ik.target, ik.current);
    const distance = toTarget.length();
    
    if (distance > 0.001) {
      const direction = toTarget.normalize();
      const springForce = distance * 40.0; // stiffness
      const damperForce = -ik.velocity.dot(direction) * ik.damping * 2.0;
      const acceleration = (springForce + damperForce) / 1.0; // mass = 1
      
      ik.velocity.addScaledVector(direction, acceleration * dt);
      
      // Clamp velocity
      if (ik.velocity.length() > ik.maxSpeed) {
        ik.velocity.setLength(ik.maxSpeed);
      }
      
      ik.current.addScaledVector(ik.velocity, dt);
    } else {
      ik.velocity.multiplyScalar(0.95); // friction
    }
    
    this.limbTargets.set(limbId, ik);
    return ik.current;
  }
  
  // Prédiction pour input lag compensation
  predict(limbId: LimbId, dt: number): THREE.Vector3 {
    const ik = this.limbTargets.get(limbId);
    if (!ik) return new THREE.Vector3();
    return ik.current.clone().addScaledVector(ik.velocity, dt);
  }
}
```

### 3.2 Momentum & Body Physics

```typescript
// src/core/momentum.ts
class ClimberMomentum {
  private velocity = new THREE.Vector3();
  private angularVelocity = 0;
  private readonly mass = 70; // kg
  
  applyImpulse(force: THREE.Vector3, dt: number): void {
    this.velocity.addScaledVector(force, dt / this.mass);
  }
  
  applyTorque(torque: number, dt: number): void {
    const inertia = this.mass * 0.3; // approx
    this.angularVelocity += torque * dt / inertia;
  }
  
  update(dt: number, supportHull: THREE.Vector3[]): THREE.Vector3 {
    // Frottement au sol si en contact
    const onGround = this.isGrounded(supportHull);
    if (onGround) {
      this.velocity.multiplyScalar(0.98); // frottement
      this.angularVelocity *= 0.95;
    }
    
    // Gravité
    if (!onGround) {
      this.velocity.y -= 9.81 * dt;
    }
    
    // Intégration
    const displacement = this.velocity.clone().multiplyScalar(dt);
    
    // Limiter vitesse max
    const maxSpeed = 3.0;
    if (this.velocity.length() > maxSpeed) {
      this.velocity.setLength(maxSpeed);
    }
    
    return displacement;
  }
  
  private isGrounded(hull: THREE.Vector3[]): boolean {
    // Vérifier si CoM proche du sol et dans hull
    return false; // TODO
  }
}
```

### 3.3 Input Prediction & Reconciliation

```typescript
// src/game/inputPrediction.ts
interface InputSnapshot {
  timestamp: number;
  pointer: { x: number; y: number };
  selectedLimb: LimbId;
  technique: 'flag' | 'smear';
  force: 'pull' | 'push' | null;
}

class InputPredictor {
  private history: InputSnapshot[] = [];
  private readonly maxHistory = 60; // 1 seconde à 60fps
  
  record(input: InputSnapshot): void {
    this.history.push(input);
    if (this.history.length > this.maxHistory) this.history.shift();
  }
  
  // Prédire position membre à t+dt pour affichage immédiat
  predictLimbPosition(limbId: LimbId, dt: number): THREE.Vector3 {
    if (this.history.length < 2) return new THREE.Vector3();
    
    const recent = this.history.slice(-5);
    const velocities = recent.map((s, i) => {
      if (i === 0) return new THREE.Vector3();
      const prev = recent[i - 1];
      return new THREE.Vector3()
        .subVectors(
          new THREE.Vector3(s.pointer.x, s.pointer.y, 0),
          new THREE.Vector3(prev.pointer.x, prev.pointer.y, 0)
        ).divideScalar(s.timestamp - prev.timestamp);
    });
    
    const avgVel = velocities.reduce((a, v) => a.add(v), new THREE.Vector3())
      .divideScalar(velocities.length);
    
    const last = this.history[this.history.length - 1];
    return new THREE.Vector3(last.pointer.x, last.pointer.y, 0)
      .addScaledVector(avgVel, dt * 1000);
  }
  
  // Réconciliation quand serveur/physique corrige
  reconcile(correctedState: ClimberState): void {
    // Interpoler vers état corrigé sur 100ms
  }
}
```

### 3.4 Animation Loop — Fixed Timestep + Interpolation

```typescript
// Dans GameController.animate
private readonly FIXED_DT = 1 / 120; // 120 Hz physique
private accumulator = 0;
private lastFrameTime = 0;

private animate = (now: number): void => {
  const frameDt = Math.min(0.1, (now - this.lastFrameTime) / 1000);
  this.lastFrameTime = now;
  
  this.accumulator += frameDt;
  
  // Fixed timestep physics
  while (this.accumulator >= this.FIXED_DT) {
    this.stepPhysics(this.FIXED_DT);
    this.accumulator -= this.FIXED_DT;
  }
  
  // Interpolation alpha pour rendu lisse
  const alpha = this.accumulator / this.FIXED_DT;
  this.scene.updateInterpolated(this.state, this.previousState, alpha);
  this.scene.render();
  
  requestAnimationFrame(this.animate);
};
```

---

## 4. Feedback Sensoriel Avancé

### 4.1 Particules Magnésie Dynamiques

```typescript
// src/game/chalkParticles.ts
class ChalkParticleSystem {
  private readonly particles: THREE.Points;
  private readonly geometry: THREE.BufferGeometry;
  private readonly positions: Float32Array;
  private readonly velocities: Float32Array;
  private readonly lifetimes: Float32Array;
  private readonly sizes: Float32Array;
  private readonly opacities: Float32Array;
  private count = 0;
  private readonly maxParticles = 2000;
  
  constructor() {
    this.geometry = new THREE.BufferGeometry();
    this.positions = new Float32Array(this.maxParticles * 3);
    this.velocities = new Float32Array(this.maxParticles * 3);
    this.lifetimes = new Float32Array(this.maxParticles);
    this.sizes = new Float32Array(this.maxParticles);
    this.opacities = new Float32Array(this.maxParticles);
    
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('opacity', new THREE.BufferAttribute(this.opacities, 1));
    
    const material = new THREE.PointsMaterial({
      color: 0xf4ead9,
      size: 0.02,
      transparent: true,
      vertexColors: false,
      sizeAttenuation: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    
    this.particles = new THREE.Points(this.geometry, material);
    this.particles.frustumCulled = false;
  }
  
  emit(holdPosition: THREE.Vector3, intensity: number): void {
    const num = Math.floor(intensity * 30);
    for (let i = 0; i < num && this.count < this.maxParticles; i++) {
      const idx = this.count * 3;
      // Position sur la prise + bruit
      this.positions[idx] = holdPosition.x + (Math.random() - 0.5) * 0.15;
      this.positions[idx + 1] = holdPosition.y + (Math.random() - 0.5) * 0.15;
      this.positions[idx + 2] = holdPosition.z + 0.05 + Math.random() * 0.1;
      
      // Vélocité : puff vers l'extérieur + gravité
      const dir = new THREE.Vector3(
        Math.random() - 0.5,
        Math.random() * 0.5 + 0.2,
        Math.random() - 0.5
      ).normalize().multiplyScalar(0.5 + Math.random() * 1.5);
      
      this.velocities[idx] = dir.x;
      this.velocities[idx + 1] = dir.y;
      this.velocities[idx + 2] = dir.z;
      
      this.lifetimes[this.count] = 1.5 + Math.random() * 1.0;
      this.sizes[this.count] = 0.015 + Math.random() * 0.015;
      this.opacities[this.count] = 0.8;
      this.count++;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.size.needsUpdate = true;
    this.geometry.attributes.opacity.needsUpdate = true;
  }
  
  update(dt: number): void {
    for (let i = 0; i < this.count; i++) {
      const idx = i * 3;
      // Physique
      this.velocities[idx + 1] -= 9.81 * dt * 0.3; // gravité réduite
      this.velocities[idx] *= 0.98; // drag air
      this.velocities[idx + 1] *= 0.98;
      this.velocities[idx + 2] *= 0.98;
      
      this.positions[idx] += this.velocities[idx] * dt;
      this.positions[idx + 1] += this.velocities[idx + 1] * dt;
      this.positions[idx + 2] += this.velocities[idx + 2] * dt;
      
      this.lifetimes[i] -= dt;
      this.opacities[i] = Math.max(0, this.lifetimes[i] / 2.0);
      this.sizes[i] *= 1.02; // expansion
    }
    
    // Supprimer morts
    let alive = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.lifetimes[i] > 0) {
        if (alive !== i) this.copyParticle(i, alive);
        alive++;
      }
    }
    this.count = alive;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.size.needsUpdate = true;
    this.geometry.attributes.opacity.needsUpdate = true;
  }
  
  private copyParticle(from: number, to: number): void {
    const f = from * 3, t = to * 3;
    this.positions[t] = this.positions[f];
    this.positions[t + 1] = this.positions[f + 1];
    this.positions[t + 2] = this.positions[f + 2];
    this.velocities[t] = this.velocities[f];
    this.velocities[t + 1] = this.velocities[f + 1];
    this.velocities[t + 2] = this.velocities[f + 2];
    this.lifetimes[to] = this.lifetimes[from];
    this.sizes[to] = this.sizes[from];
    this.opacities[to] = this.opacities[from];
  }
  
  getMesh(): THREE.Points { return this.particles; }
}
```

### 4.2 Audio Spatial & Réactif

```typescript
// src/game/spatialAudio.ts
class SpatialAudio {
  private readonly context: AudioContext;
  private readonly listener: THREE.AudioListener;
  private readonly sounds: Map<string, THREE.PositionalAudio> = new Map();
  private readonly reverb: THREE.Audio;
  
  constructor(camera: THREE.Camera) {
    this.listener = new THREE.AudioListener();
    camera.add(this.listener);
    this.context = this.listener.context;
    
    // Convolver pour réverbération salle
    this.setupReverb();
  }
  
  private async setupReverb(): Promise<void> {
    const response = await fetch('/audio/gym_ir.wav');
    const arrayBuffer = await response.arrayBuffer();
    const irBuffer = await this.context.decodeAudioData(arrayBuffer);
    
    const convolver = this.context.createConvolver();
    convolver.buffer = irBuffer;
    convolver.normalize = true;
    
    // Appliquer à tous les sons
  }
  
  playSlip(position: THREE.Vector3, intensity: number): void {
    const audio = this.getPooledSound('slip');
    audio.position.copy(position);
    audio.setVolume(0.3 * intensity);
    audio.playbackRate = 0.8 + Math.random() * 0.4;
    audio.play();
  }
  
  playChalk(position: THREE.Vector3): void {
    const audio = this.getPooledSound('chalk');
    audio.position.copy(position);
    audio.setVolume(0.15);
    audio.play();
  }
  
  playHoldGrab(position: THREE.Vector3, holdType: HoldType): void {
    // Son différent selon type de prise
    const sounds = {
      bac: 'grab_bac',
      reglette: 'grab_crimp',
      plat: 'grab_sloper',
      // ...
    };
    const audio = this.getPooledSound(sounds[holdType] || 'grab_generic');
    audio.position.copy(position);
    audio.play();
  }
  
  // Mettre à jour listener (caméra)
  update(): void {
    // THREE.AudioListener suit automatiquement la caméra
  }
}
```

### 4.3 Vibration & Screen Effects

```typescript
// src/game/hapticFeedback.ts
class HapticFeedback {
  private gamepad: Gamepad | null = null;
  
  update(): void {
    const pads = navigator.getGamepads();
    this.gamepad = pads[0] || null;
  }
  
  vibrateSlip(intensity: number): void {
    if (this.gamepad?.hapticActuators) {
      this.gamepad.hapticActuators[0]?.pulse(intensity, 200);
    }
    // Fallback: screen shake
    this.triggerScreenShake(intensity * 0.5);
  }
  
  vibrateGrab(): void {
    this.gamepad?.hapticActuators[0]?.pulse(0.3, 50);
  }
  
  vibrateFall(): void {
    this.gamepad?.hapticActuators[0]?.pulse(1.0, 500);
    this.triggerScreenShake(2.0);
  }
  
  private triggerScreenShake(intensity: number): void {
    // CSS transform sur canvas ou post-process
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    canvas.style.transform = `translate(${Math.random() * intensity}px, ${Math.random() * intensity}px)`;
    setTimeout(() => canvas.style.transform = '', 100);
  }
}
```

---

## 5. Architecture Technique — Intégration

### 5.1 Nouveaux Modules

```
src/
├── core/
│   ├── smoothIK.ts          # IK lissé + prédiction
│   ├── momentum.ts          # Physique momentum corps
│   └── fixedTimestep.ts     # Boucle fixed timestep
├── game/
│   ├── environment.ts       # Salle escalade complète
│   ├── skybox.ts            # Skybox procédurale/HDRI
│   ├── chalkParticles.ts    # Particules magnésie
│   ├── spatialAudio.ts      # Audio 3D + réverb
│   ├── hapticFeedback.ts    # Vibration gamepad + screen shake
│   ├── renderPipeline.ts    # Pipeline post-process complet
│   └── materials.ts         # Matériaux PBR avancés
├── app/
│   └── realismController.ts # Orchestrateur réalisme
```

### 5.2 Configuration Qualité (Scalabilité)

```typescript
// src/config/quality.ts
export const QualityPresets = {
  low: {
    ssao: false,
    ssr: false,
    volumetric: false,
    bloom: false,
    chromaticAberration: false,
    particles: 500,
    shadowMapSize: 1024,
    hdriResolution: '1k',
    fixedTimestep: 1/60,
  },
  medium: {
    ssao: true,
    ssr: false,
    volumetric: true,
    bloom: true,
    chromaticAberration: true,
    particles: 1500,
    shadowMapSize: 2048,
    hdriResolution: '2k',
    fixedTimestep: 1/90,
  },
  high: {
    ssao: true,
    ssr: true,
    volumetric: true,
    bloom: true,
    chromaticAberration: true,
    particles: 3000,
    shadowMapSize: 4096,
    hdriResolution: '4k',
    fixedTimestep: 1/120,
  },
  ultra: {
    ssao: true,
    ssr: true,
    volumetric: true,
    bloom: true,
    chromaticAberration: true,
    particles: 5000,
    shadowMapSize: 4096,
    hdriResolution: '8k',
    fixedTimestep: 1/120,
    rayTracedShadows: true, // WebGPU future
  },
} as const;

export type QualityTier = keyof typeof QualityPresets;
```

### 5.3 Chargement Progressif (Assets)

```typescript
// src/game/assetLoader.ts
class AssetLoader {
  private readonly loadingManager = new THREE.LoadingManager();
  
  async loadAll(onProgress: (progress: number) => void): Promise<Assets> {
    const assets: Assets = {};
    
    // HDRI (priorité haute pour IBL)
    assets.hdri = await this.loadHDRI('/hdri/climbing_gym_4k.hdr');
    onProgress(0.2);
    
    // Textures PBR (mur, prises, sol)
    assets.textures = await this.loadPBRTextures();
    onProgress(0.5);
    
    // Audio (IR réverb, sons)
    assets.audio = await this.loadAudio();
    onProgress(0.7);
    
    // Géométries environnement (gltf pour props complexes)
    assets.environment = await this.loadEnvironmentModels();
    onProgress(0.9);
    
    // Shaders custom
    assets.shaders = await this.loadShaders();
    onProgress(1.0);
    
    return assets;
  }
}
```

---

## 6. Plan d'Implémentation par Phases

### Phase 1 — Fondations Rendering (Semaine 1-2)
- [ ] Intégrer HDRI (Poly Haven climbing_gym_4k.hdr)
- [ ] Remplacer RoomEnvironment par PMREM + HDRI
- [ ] Ajouter SSRPass + UnrealBloomPass + ChromaticAberration
- [ ] Matériaux PBR avancés (clearcoat, sheen, transmission)
- [ ] Config qualité (low/medium/high/ultra)

### Phase 2 — Background Scene (Semaine 2-3)
- [ ] ClimbingGymEnvironment (sol, murs périphériques, structure)
- [ ] Skybox procédurale jour/nuit
- [ ] Props : crashpads, seaux, bancs, public low-poly
- [ ] Éclairage scénique programmable (DMX simulé)

### Phase 3 — Gameplay Fluide (Semaine 3-4)
- [ ] SmoothIKSolver (spring-damper)
- [ ] ClimberMomentum (vélocité, torque, gravité)
- [ ] Fixed timestep 120Hz + interpolation
- [ ] Input prediction + réconciliation

### Phase 4 — Feedback Sensoriel (Semaine 4-5)
- [ ] ChalkParticleSystem (2000 particules, additive blending)
- [ ] SpatialAudio (réverb convolution, sons positionnels)
- [ ] HapticFeedback (gamepad + screen shake)
- [ ] Chromatic aberration dynamique sur slipRisk

### Phase 5 — Polish & Performance (Semaine 5-6)
- [ ] InstancedMesh pour tous props répétitifs
- [ ] Frustum culling agressif
- [ ] LOD sur environment lointain
- [ ] Profiling + optimisation GPU/CPU
- [ ] Tests multi-navigateurs + mobile

---

## 7. Assets Requis (Gratuits / Open Source)

| Asset | Source | Licence |
|-------|--------|---------|
| HDRI climbing_gym_4k.hdr | Poly Haven | CC0 |
| HDRI warehouse_4k.hdr | Poly Haven | CC0 |
| Tatami normal map | AmbientCG | CC0 |
| Concrete/wood textures | AmbientCG | CC0 |
| Gym IR reverb | OpenAIR / Binaural | CC-BY |
| Crashpad model | Sketchfab (low-poly) | CC-BY |
| Chalk puff particles | Custom shader | - |
| UI sounds | Freesound | CC0 |

---

## 8. Métriques de Succès

| Métrique | Cible |
|----------|-------|
| FPS stable (desktop) | 60 FPS @ 1440p High |
| FPS stable (laptop) | 60 FPS @ 1080p Medium |
| Frame time (physics) | < 4ms @ 120Hz |
| Frame time (render) | < 8ms @ 60fps |
| VRAM usage | < 2GB High / < 1GB Medium |
| Load time (cold) | < 3s sur fibre |
| Input latency | < 16ms (1 frame) |

---

## 9. Risques & Mitigations

| Risque | Probabilité | Impact | Mitigation |
|--------|-------------|--------|------------|
| SSR trop coûteux mobile | Élevée | Majeur | Désactiver SSR < medium, fallback planar reflections |
| HDRI 4k trop lourde | Moyenne | Majeur | Progressive loading, fallback 1k/2k |
| Fixed timestep instable | Faible | Majeur | Clamp accumulator, max sub-steps = 5 |
| Particules GPU memory | Moyenne | Mineur | Pool recycling, max 2000, LOD distance |
| Audio context blocked | Élevée | Mineur | Unlock on first interaction, fallback silent |

---

## 10. Démo Technique Recommandée

Créer une page `/demo/realism` isolée pour tester :
- Pipeline post-process complet
- Environnement gym avec HDRI
- Particules + audio spatial
- Quality selector temps réel
- Stats GPU/CPU (stats.js)

Cette démo valide l'architecture avant intégration dans le jeu principal.