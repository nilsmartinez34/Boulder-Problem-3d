import * as THREE from 'three';
import { FINGERS, type Side, type Skeleton } from './skeleton';

/**
 * Peau du grimpeur : volumes anatomiques fusionnés (champ de distance), triangulés
 * par « surface nets », puis liés au squelette avec quatre influences par sommet.
 *
 * @module game/climber/mesh
 */

export type Region = 'torso' | 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot';
export const REGIONS: readonly Region[] = ['torso', 'leftHand', 'rightHand', 'leftFoot', 'rightFoot'];

const SKIN = 0xc98e6b;
const HAIR = 0x2b1d14;
const SHIRT = 0xd9543a;
const PANTS = 0x263a52;
const SHOE = 0xd8a21f;
const SOLE = 0x17191c;
const LIPS = 0x9c5a4e;

/** Capsule à rayons différents, éventuellement aplatie sur un axe. */
interface Blob {
  a: THREE.Vector3;
  b: THREE.Vector3;
  ra: number;
  rb: number;
  bone: string;
  color: number;
  squash: THREE.Vector3;
  /** Rayon de fusion avec les volumes voisins. */
  blend: number;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function distance(blob: Blob, p: THREE.Vector3): number {
  const { a, b, squash } = blob;
  const abx = (b.x - a.x) * squash.x, aby = (b.y - a.y) * squash.y, abz = (b.z - a.z) * squash.z;
  const apx = (p.x - a.x) * squash.x, apy = (p.y - a.y) * squash.y, apz = (p.z - a.z) * squash.z;
  const length = abx * abx + aby * aby + abz * abz;
  const t = length > 0 ? THREE.MathUtils.clamp((apx * abx + apy * aby + apz * abz) / length, 0, 1) : 0;
  const d = Math.hypot(apx - abx * t, apy - aby * t, apz - abz * t) - (blob.ra + (blob.rb - blob.ra) * t);
  return d / Math.max(squash.x, squash.y, squash.z);
}

/** Construit les volumes dans la pose de liaison actuelle du squelette. */
function describe(skeleton: Skeleton) {
  const at = (bone: string, x = 0, y = 0, z = 0) => skeleton.bone(bone).localToWorld(v(x, y, z));
  const make = (list: Blob[]) =>
    (bone: string, a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, color: number, squash = v(1, 1, 1), blend = 0.025) =>
      list.push({ a, b, ra, rb, bone, color, squash, blend });

  const body: Blob[] = [];
  const add = make(body);
  // Bassin et tronc en V.
  add('pelvis', at('pelvis', -0.055, -0.01, 0.015), at('pelvis', 0.055, -0.01, 0.015), 0.09, 0.09, PANTS, v(1, 1, 1.15), 0.035);
  add('lumbar', at('pelvis', 0, 0.05, 0), at('thorax', 0, -0.02, 0), 0.105, 0.105, SHIRT, v(0.88, 1, 1.25), 0.05);
  add('thorax', at('thorax', 0, 0.02, 0), at('thorax', 0, 0.15, 0.005), 0.115, 0.13, SHIRT, v(0.8, 1, 1.3), 0.05);
  add('neck', at('thorax', 0, 0.2, 0.01), at('head', 0, 0.02, 0), 0.056, 0.048, SKIN, v(1, 1, 1), 0.02);
  // Tête : crâne, mâchoire, nez, oreilles, cheveux.
  add('head', at('head', 0, 0.085, 0.004), at('head', 0, 0.115, 0.008), 0.092, 0.09, SKIN, v(1.08, 1, 0.94), 0.02);
  add('head', at('head', 0, 0.035, -0.028), at('head', 0, 0.07, -0.012), 0.046, 0.072, SKIN, v(1.05, 1, 1), 0.025);
  add('head', at('head', 0, 0.088, -0.092), at('head', 0, 0.068, -0.108), 0.011, 0.014, SKIN, v(1, 1, 1), 0.008);
  add('head', at('head', -0.028, 0.043, -0.072), at('head', 0.028, 0.043, -0.072), 0.007, 0.007, LIPS, v(1, 1, 1), 0.006);
  add('head', at('head', 0, 0.128, 0.018), at('head', 0, 0.105, 0.04), 0.094, 0.082, HAIR, v(1.04, 1, 0.96), 0.006);
  for (const s of [-1, 1]) {
    add('head', at('head', s * 0.087, 0.095, 0.008), at('head', s * 0.09, 0.068, 0.008), 0.017, 0.012, SKIN, v(1.8, 1, 1), 0.006);
    add('head', at('head', s * 0.031, 0.103, -0.086), at('head', s * 0.031, 0.103, -0.086), 0.01, 0.01, SOLE, v(1, 1.4, 1), 0.003);
  }

  for (const side of ['left', 'right'] as Side[]) {
    const s = side === 'left' ? -1 : 1;
    const clavicle = `${side}Clavicle`, shoulder = `${side}Shoulder`, elbow = `${side}Elbow`, wrist = `${side}Wrist`;
    const hip = `${side}Hip`, knee = `${side}Knee`, ankle = `${side}Ankle`, toes = `${side}Toes`;
    // Grand dorsal, trapèze, pectoral, fessier.
    add('thorax', at('lumbar', s * 0.07, 0.07, 0.025), at('thorax', s * 0.12, 0.14, 0.025), 0.05, 0.062, SHIRT, v(1, 1, 1.35), 0.045);
    add(clavicle, at('thorax', s * 0.02, 0.255, 0.015), at(shoulder, -s * 0.035, 0.012, 0.005), 0.046, 0.038, SHIRT, v(1, 1, 1.1), 0.04);
    add('thorax', at('thorax', s * 0.02, 0.135, -0.052), at('thorax', s * 0.11, 0.165, -0.04), 0.052, 0.046, SHIRT, v(1, 1, 1.25), 0.03);
    add('pelvis', at('pelvis', s * 0.065, -0.015, 0.045), at(hip, s * 0.012, -0.08, 0.035), 0.082, 0.062, PANTS, v(1, 1, 1), 0.035);
    // Bras : deltoïde, biceps, triceps, avant-bras.
    add(shoulder, at(shoulder, -s * 0.005, 0, 0), at(shoulder, s * 0.004, -0.1, 0), 0.068, 0.044, SHIRT, v(1, 1, 1), 0.035);
    add(shoulder, at(shoulder, 0, -0.07, -0.008), at(shoulder, 0, -0.29, -0.006), 0.049, 0.034, SKIN, v(1.06, 1, 1), 0.02);
    add(shoulder, at(shoulder, 0, -0.06, 0.014), at(shoulder, 0, -0.41, 0.006), 0.043, 0.033, SKIN);
    add(elbow, at(elbow, 0, -0.01, 0), at(elbow, 0, -0.13, 0), 0.038, 0.047, SKIN, v(1, 1, 1.08), 0.018);
    add(elbow, at(elbow, 0, -0.13, 0), at(wrist, 0, 0.012, 0), 0.047, 0.026, SKIN, v(1, 1, 1.18), 0.018);
    // Jambe : cuisse, mollet, pantalon, chausson.
    add(hip, at(hip, s * 0.008, -0.01, 0), at(knee, 0, 0.03, 0), 0.092, 0.055, PANTS, v(1, 1, 1), 0.03);
    add(hip, at(hip, 0, -0.14, -0.022), at(knee, 0, 0.09, -0.01), 0.07, 0.048, PANTS, v(1, 1, 1), 0.035);
    add(knee, at(knee, 0, 0.01, -0.004), at(knee, 0, -0.07, 0), 0.054, 0.05, PANTS);
    add(knee, at(knee, 0, -0.08, 0.018), at(knee, 0, -0.2, 0.022), 0.056, 0.052, PANTS, v(1, 1, 1), 0.035);
    add(knee, at(knee, 0, -0.17, 0), at(knee, 0, -0.36, 0), 0.052, 0.036, PANTS, v(1, 1, 1), 0.03);
    add(knee, at(knee, 0, -0.35, 0), at(ankle, 0, 0.02, 0), 0.032, 0.029, SKIN, v(1, 1, 1), 0.015);
    add(ankle, at(ankle, 0, -0.022, 0.028), at(ankle, 0, -0.045, -0.075), 0.044, 0.042, SHOE, v(1.05, 1.15, 1), 0.015);
    add(toes, at(toes, 0, 0.008, 0.01), at(toes, 0, -0.006, -0.042), 0.038, 0.019, SHOE, v(1, 1.35, 1), 0.012);
    add(ankle, at(ankle, 0, -0.068, 0.025), at(toes, 0, -0.018, -0.03), 0.021, 0.013, SOLE, v(0.62, 1.4, 1), 0.006);
  }

  const hands = (['left', 'right'] as Side[]).map((side) => {
    const list: Blob[] = [];
    const part = make(list);
    const wrist = `${side}Wrist`;
    const s = side === 'left' ? -1 : 1;
    part(wrist, at(wrist, 0, 0.035, 0), at(wrist, 0, -0.025, 0), 0.026, 0.027, SKIN, v(0.85, 1, 1.35), 0.012);
    for (const x of [-0.022, -0.006, 0.01, 0.025]) {
      part(wrist, at(wrist, s * x * 0.5, -0.02, 0), at(wrist, s * x, -0.083, 0), 0.015, 0.013, SKIN, v(1, 1, 1.3), 0.012);
    }
    part(wrist, at(wrist, -s * 0.012, -0.018, -0.006), at(`${side}_thumb0`), 0.017, 0.016, SKIN, v(1, 1, 1.1), 0.012);
    for (const finger of FINGERS) {
      const count = finger === 'thumb' ? 2 : 3;
      for (let i = 0; i < count; i++) {
        const bone = `${side}_${finger}${i}`;
        const next = i === count - 1 ? `${side}_${finger}Tip` : `${side}_${finger}${i + 1}`;
        const radius = (finger === 'thumb' ? 0.0135 : finger === 'little' ? 0.0085 : 0.01) - i * 0.0008;
        part(bone, at(bone), at(next), radius, radius * 0.88, SKIN, v(1, 1, 1), 0.003);
      }
    }
    return list;
  });
  return { body, hands };
}

interface Buffers {
  position: number[];
  normal: number[];
  color: number[];
  skinIndex: number[];
  skinWeight: number[];
  triangles: number[][];
}

/** Triangule un groupe de volumes et ajoute le résultat aux tampons. */
function polygonize(blobs: Blob[], voxel: number, boneIndex: Map<string, number>, out: Buffers): void {
  const min = v(Infinity, Infinity, Infinity);
  const max = v(-Infinity, -Infinity, -Infinity);
  const margins = blobs.map((blob) => {
    const pad = Math.max(blob.ra, blob.rb) / Math.min(blob.squash.x, blob.squash.y, blob.squash.z) + blob.blend + voxel * 2;
    const box = new THREE.Box3().setFromPoints([blob.a, blob.b]).expandByScalar(pad);
    min.min(box.min);
    max.max(box.max);
    return box;
  });
  const nx = Math.ceil((max.x - min.x) / voxel) + 1;
  const ny = Math.ceil((max.y - min.y) / voxel) + 1;
  const nz = Math.ceil((max.z - min.z) / voxel) + 1;
  const field = new Float32Array(nx * ny * nz).fill(1);
  const id = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  const p = new THREE.Vector3();

  // Union lisse, volume par volume, limitée à sa boîte englobante.
  blobs.forEach((blob, i) => {
    const box = margins[i];
    const lo = box.min.clone().sub(min).divideScalar(voxel).floor().max(v(0, 0, 0));
    const hi = box.max.clone().sub(min).divideScalar(voxel).ceil().min(v(nx - 1, ny - 1, nz - 1));
    for (let z = lo.z; z <= hi.z; z++) for (let y = lo.y; y <= hi.y; y++) for (let x = lo.x; x <= hi.x; x++) {
      p.set(min.x + x * voxel, min.y + y * voxel, min.z + z * voxel);
      const d = distance(blob, p);
      const old = field[id(x, y, z)];
      const h = Math.max(blob.blend - Math.abs(old - d), 0) / blob.blend;
      field[id(x, y, z)] = Math.min(old, d) - h * h * blob.blend * 0.25;
    }
  });

  const vertexOf = new Int32Array(nx * ny * nz).fill(-1);
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, (c >> 2) & 1]);
  const edges: [number, number][] = [];
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) edges.push([a, a | bit]);
  const values = new Array<number>(8);
  const color = new THREE.Color();

  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) {
      values[c] = field[id(x + corners[c][0], y + corners[c][1], z + corners[c][2])];
      if (values[c] < 0) inside++;
    }
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, count = 0;
    for (const [a, b] of edges) {
      if (values[a] < 0 === values[b] < 0) continue;
      const t = values[a] / (values[a] - values[b]);
      sx += corners[a][0] + (corners[b][0] - corners[a][0]) * t;
      sy += corners[a][1] + (corners[b][1] - corners[a][1]) * t;
      sz += corners[a][2] + (corners[b][2] - corners[a][2]) * t;
      count++;
    }
    p.set(min.x + (x + sx / count) * voxel, min.y + (y + sy / count) * voxel, min.z + (z + sz / count) * voxel);

    const gradient = v(
      values[1] + values[3] + values[5] + values[7] - values[0] - values[2] - values[4] - values[6],
      values[2] + values[3] + values[6] + values[7] - values[0] - values[1] - values[4] - values[5],
      values[4] + values[5] + values[6] + values[7] - values[0] - values[1] - values[2] - values[3],
    ).normalize();

    // Couleur du volume le plus proche ; poids d'os selon la proximité.
    let nearest = Infinity;
    const weights = new Map<number, number>();
    blobs.forEach((blob, i) => {
      if (!margins[i].containsPoint(p)) return;
      const d = distance(blob, p);
      if (d < nearest) { nearest = d; color.setHex(blob.color); }
      const bone = boneIndex.get(blob.bone)!;
      const w = Math.exp(-Math.max(d, 0) / Math.min(0.018, blob.blend * 0.7));
      weights.set(bone, Math.max(weights.get(bone) ?? 0, w));
    });
    const best = [...weights].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = best.reduce((sum, [, w]) => sum + w, 0);
    while (best.length < 4) best.push([0, 0]);

    vertexOf[id(x, y, z)] = out.position.length / 3;
    out.position.push(p.x, p.y, p.z);
    out.normal.push(gradient.x, gradient.y, gradient.z);
    out.color.push(color.r, color.g, color.b);
    out.skinIndex.push(...best.map(([bone]) => bone));
    out.skinWeight.push(...best.map(([, w]) => w / total));
  }

  // Un quadrilatère par arête de grille traversée par la surface.
  const region = (vertex: number): number => {
    const name = [...boneIndex.keys()][out.skinIndex[vertex * 4]];
    const match = /^(left|right)(Shoulder|Elbow|Wrist|_|Hip|Knee|Ankle|Toes)/.exec(name);
    if (!match) return 0;
    const foot = ['Hip', 'Knee', 'Ankle', 'Toes'].includes(match[2]);
    return REGIONS.indexOf(`${match[1]}${foot ? 'Foot' : 'Hand'}` as Region);
  };
  const step = [v(1, 0, 0), v(0, 1, 0), v(0, 0, 1)];
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const here = field[id(x, y, z)] < 0;
    for (let axis = 0; axis < 3; axis++) {
      const s = step[axis], u = step[(axis + 1) % 3], w = step[(axis + 2) % 3];
      if (here === field[id(x + s.x, y + s.y, z + s.z)] < 0) continue;
      const q = [
        vertexOf[id(x - u.x - w.x, y - u.y - w.y, z - u.z - w.z)],
        vertexOf[id(x - w.x, y - w.y, z - w.z)],
        vertexOf[id(x, y, z)],
        vertexOf[id(x - u.x, y - u.y, z - u.z)],
      ];
      if (q.some((index) => index < 0)) continue;
      if (!here) q.reverse();
      out.triangles[region(q[0])].push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  }
}

/** Géométrie skinnée, groupée par région sélectionnable (ordre de `REGIONS`). */
export function buildBodyGeometry(skeleton: Skeleton, bodyVoxel = 0.0095, handVoxel = 0.0032): THREE.BufferGeometry {
  const boneIndex = new Map([...skeleton.bones.keys()].map((name, i) => [name, i]));
  const { body, hands } = describe(skeleton);
  const out: Buffers = { position: [], normal: [], color: [], skinIndex: [], skinWeight: [], triangles: REGIONS.map(() => []) };
  polygonize(body, bodyVoxel, boneIndex, out);
  for (const hand of hands) polygonize(hand, handVoxel, boneIndex, out);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(out.position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(out.normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(out.color, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(out.skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(out.skinWeight, 4));
  let start = 0;
  out.triangles.forEach((triangles, material) => {
    geometry.addGroup(start, triangles.length, material);
    start += triangles.length;
  });
  geometry.setIndex(out.triangles.flat());
  return geometry;
}
