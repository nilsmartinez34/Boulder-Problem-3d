import * as THREE from 'three';

/**
 * Génération de textures procédurales (couleur, normale, rugosité) via bruit de valeur (value noise)
 * et FBM (Fractional Brownian Motion). Utilisé pour le mur, le sol et les prises.
 * Pas de fichiers d'image externes ; tout est généré au runtime dans des DataTexture.
 *
 * @module game/proceduralTextures
 */

/**
 * Hash déterministe 2D -> [0, 1) pour le bruit.
 * Basé sur un mélange de constantes primes et shifts (type "integer hash").
 * @param x Coordonnée grille X
 * @param y Coordonnée grille Y
 * @param seed Graine pour varier le bruit
 * @returns Valeur pseudo-aléatoire dans [0, 1)
 */
function hash(x: number, y: number, seed: number): number {
  let h = x * 374761393 + y * 668265263 + seed * 2147483647;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

/**
 * Fonction d'interpolation lisse (smoothstep) pour le bruit.
 * @param t Paramètre ∈ [0, 1]
 * @returns t²(3-2t) ∈ [0, 1] avec dérivées nulles aux bornes
 */
function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * Bruit de valeur (value noise) 2D bilinéaire avec interpolation smoothstep.
 * @param x Coordonnée continue X
 * @param y Coordonnée continue Y
 * @param seed Graine
 * @returns Valeur de bruit ∈ [0, 1]
 */
function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = smoothstep(xf);
  const v = smoothstep(yf);
  const a = hash(xi, yi, seed);
  const b = hash(xi + 1, yi, seed);
  const c = hash(xi, yi + 1, seed);
  const d = hash(xi + 1, yi + 1, seed);
  // Interpolation bilinéaire lisse
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * Fractional Brownian Motion (FBM) : somme d'octaves de valueNoise
 * avec fréquence doublée et amplitude divisée par 2 à chaque octave.
 * @param x Coordonnée X normalisée
 * @param y Coordonnée Y normalisée
 * @param seed Graine de base
 * @param octaves Nombre d'octaves (défaut 4)
 * @returns Hauteur combinée
 */
function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  for (let i = 0; i < octaves; i += 1) {
    value += amplitude * valueNoise(x * frequency, y * frequency, seed + i * 31);
    amplitude *= 0.5;
    frequency *= 2;
  }
  return value;
}

/**
 * Ensemble de 3 textures procédurales générées ensemble :
 * - map : couleur (RGBA, sRGB)
 * - normalMap : normales tangent-space (RGBA, encodées [0,1])
 * - roughnessMap : rugosité (RGBA, même valeur RGB)
 */
export interface ProceduralTextureSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

/**
 * Génère un jeu complet de textures procédurales.
 * Deux passes :
 * 1. Génère heightmap (FBM 5 octaves + détail fin 3 octaves), puis map couleur + roughness.
 * 2. Calcule normal map par différences finies sur heightmap (wrap torique).
 *
 * @param size Résolution (carrée), défaut 256
 * @param seed Graine pour le bruit
 * @param baseRoughness Rugosité de base (0-1), modulée par la hauteur
 * @param bumpScale Facteur d'amplification des normales (défaut 2.5)
 * @returns ProceduralTextureSet avec 3 DataTextures (RepeatWrapping, repeat 4x4)
 */
export function createProceduralTextureSet(
  size = 256,
  seed = 42,
  baseRoughness = 0.82,
  bumpScale = 2.5,
): ProceduralTextureSet {
  const heightData = new Float32Array(size * size);
  const colorData = new Uint8Array(size * size * 4);
  const normalData = new Uint8Array(size * size * 4);
  const roughnessData = new Uint8Array(size * size * 4);

  // Passe 1 : heightmap + couleur + roughness
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = x / size;
      const ny = y / size;
      // FBM principal (échelle 8) + détail fin (échelle 32)
      const h = fbm(nx * 8, ny * 8, seed, 5);
      const fineDetail = fbm(nx * 32, ny * 32, seed + 100, 3);
      const height = h * 0.7 + fineDetail * 0.3;
      heightData[y * size + x] = height;

      const idx = (y * size + x) * 4;
      // Couleur : variation autour d'une teinte bleutée claire selon hauteur
      const baseColor = 0.55 + height * 0.25;
      colorData[idx] = Math.floor(baseColor * 200);     // R
      colorData[idx + 1] = Math.floor(baseColor * 210); // G
      colorData[idx + 2] = Math.floor(baseColor * 220); // B
      colorData[idx + 3] = 255;                         // A

      // Rugosité : baseRoughness modulée par hauteur (plus haut = plus lisse/rugueux selon signe)
      const roughness = Math.min(1, Math.max(0, baseRoughness + (height - 0.5) * 0.3));
      const roughValue = Math.floor(roughness * 255);
      roughnessData[idx] = roughValue;
      roughnessData[idx + 1] = roughValue;
      roughnessData[idx + 2] = roughValue;
      roughnessData[idx + 3] = 255;
    }
  }

  // Passe 2 : normal map par différences finies centrales (wrap torique)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const left = heightData[y * size + ((x - 1 + size) % size)];
      const right = heightData[y * size + ((x + 1) % size)];
      const up = heightData[((y - 1 + size) % size) * size + x];
      const down = heightData[((y + 1) % size) * size + x];

      const dx = (right - left) * bumpScale;
      const dy = (down - up) * bumpScale;
      const len = Math.sqrt(dx * dx + dy * dy + 1);

      // Encodage normal tangent-space : (-dx, -dy, 1) normalisé -> [0,1]
      normalData[idx] = Math.floor((-dx / len * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.floor((-dy / len * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.floor((1 / len * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;
    }
  }

  // Création des DataTextures
  const map = new THREE.DataTexture(colorData, size, size, THREE.RGBAFormat);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 4);
  map.needsUpdate = true;
  map.colorSpace = THREE.SRGBColorSpace;

  const normalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(4, 4);
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughnessData, size, size, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(4, 4);
  roughnessMap.needsUpdate = true;

  return { map, normalMap, roughnessMap };
}

/**
 * Crée les textures pour les prises (128x128, rugosité 0.56, bumpScale 1.8).
 * @param seed Graine (défaut 123)
 */
export function createHoldTextureSet(seed = 123): ProceduralTextureSet {
  return createProceduralTextureSet(128, seed, 0.56, 1.8);
}

/**
 * Crée les textures pour le mur selon le style (256x256).
 * - comp : graine 126, roughness 0.82 (mur résine standard)
 * - psycho : graine 84, roughness 0.25 (eau/rocher lisse)
 * - spray : graine 42, roughness 0.82 (mur coloré)
 * @param style Style du bloc
 */
export function createWallTextureSet(style: 'comp' | 'psycho' | 'spray'): ProceduralTextureSet {
  const seed = style === 'spray' ? 42 : style === 'psycho' ? 84 : 126;
  const roughness = style === 'psycho' ? 0.25 : 0.82;
  return createProceduralTextureSet(256, seed, roughness, 2.5);
}
