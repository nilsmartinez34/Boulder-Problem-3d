import type { Vec3 } from '../domain/types';

/**
 * Utilitaires mathématiques pour vecteurs 3D et géométrie 2D (plan XY).
 * Toutes les fonctions sont pures, sans allocation inutile, et réutilisent des objets scratch
 * lorsque possible pour éviter la pression GC dans la boucle de rendu/physique.
 *
 * @module core/math
 */

/**
 * Borne une valeur entre un minimum et un maximum.
 * @param value Valeur à borner
 * @param min Borne inférieure (inclusive)
 * @param max Borne supérieure (inclusive)
 * @returns Valeur clampée dans [min, max]
 */
export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * Interpolation linéaire entre deux nombres.
 * @param a Valeur de départ (t = 0)
 * @param b Valeur d'arrivée (t = 1)
 * @param t Facteur d'interpolation [0, 1]
 * @returns Valeur interpolée
 */
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Crée un vecteur 3D. Factory sans allocation de classe.
 * @param x Composante X (défaut 0)
 * @param y Composante Y (défaut 0)
 * @param z Composante Z (défaut 0)
 * @returns Nouveau Vec3
 */
export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

/**
 * Copie un Vec3 (shallow clone).
 * @param source Vecteur source
 * @returns Nouveau Vec3 aux mêmes composantes
 */
export const copyVec3 = (source: Vec3): Vec3 => ({ x: source.x, y: source.y, z: source.z });

/**
 * Addition vectorielle : a + b.
 * @param a Premier vecteur
 * @param b Second vecteur
 * @returns Nouveau Vec3 somme
 */
export const addVec3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });

/**
 * Soustraction vectorielle : a - b.
 * @param a Premier vecteur
 * @param b Second vecteur
 * @returns Nouveau Vec3 différence
 */
export const subVec3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/**
 * Multiplication par un scalaire.
 * @param value Vecteur à échelonner
 * @param scalar Facteur d'échelle
 * @returns Nouveau Vec3 échelonné
 */
export const scaleVec3 = (value: Vec3, scalar: number): Vec3 => ({
  x: value.x * scalar,
  y: value.y * scalar,
  z: value.z * scalar,
});

/**
 * Produit scalaire (dot product).
 * @param a Premier vecteur
 * @param b Second vecteur
 * @returns a·b = ax*bx + ay*by + az*bz
 */
export const dotVec3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;

/**
 * Norme euclidienne (longueur) d'un vecteur.
 * @param value Vecteur
 * @returns sqrt(x² + y² + z²)
 */
export const lengthVec3 = (value: Vec3): number => Math.hypot(value.x, value.y, value.z);

/**
 * Distance euclidienne entre deux points.
 * @param a Point A
 * @param b Point B
 * @returns ||a - b||
 */
export const distanceVec3 = (a: Vec3, b: Vec3): number => lengthVec3(subVec3(a, b));

/**
 * Normalise un vecteur (longueur = 1).
 * Retourne (0, 0, 1) si le vecteur est quasi-nul pour éviter NaN.
 * @param value Vecteur à normaliser
 * @returns Vecteur unitaire ou (0, 0, 1) par défaut
 */
export function normalizeVec3(value: Vec3): Vec3 {
  const length = lengthVec3(value);
  return length > 1e-8 ? scaleVec3(value, 1 / length) : vec3(0, 0, 1);
}

/**
 * Centroïde (moyenne arithmétique) d'un ensemble de points.
 * @param points Tableau de Vec3 (lecture seule)
 * @returns Centroïde, ou (0, 0, 0) si tableau vide
 */
export function centroid(points: readonly Vec3[]): Vec3 {
  if (points.length === 0) return vec3();
  const result = vec3();
  for (const point of points) {
    result.x += point.x;
    result.y += point.y;
    result.z += point.z;
  }
  return scaleVec3(result, 1 / points.length);
}

/**
 * Produit vectoriel 2D (z-component) pour trois points dans le plan XY.
 * Utilisé par l'algorithme de l'enveloppe convexe (Monotone Chain).
 * @param a Point A
 * @param b Point B
 * @param c Point C
 * @returns (b-a) × (c-a) en 2D = (bx-ax)*(cy-ay) - (by-ay)*(cx-ax)
 */
function cross2d(a: Vec3, b: Vec3, c: Vec3): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/**
 * Calcule l'enveloppe convexe d'un ensemble de points 2D (plan XY) via l'algorithme
 * de la chaîne monotone (Andrew's Monotone Chain) en O(n log n).
 * Les points sont triés par x puis y ; l'enveloppe est retournée dans le sens anti-horaire
 * sans duplication du premier point à la fin.
 *
 * @param points Points d'entrée (seules x et y sont utilisées)
 * @returns Sommets de l'enveloppe convexe en ordre CCW, ou copie des points si ≤ 2
 */
export function convexHull(points: readonly Vec3[]): Vec3[] {
  if (points.length <= 2) return points.map((point) => copyVec3(point));
  const sorted = points
    .map((point) => copyVec3(point))
    .sort((a, b) => a.x - b.x || a.y - b.y);
  const lower: Vec3[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross2d(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) {
      lower.pop();
    }
    lower.push(point);
  }
  const upper: Vec3[] = [];
  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const point = sorted[index];
    while (upper.length >= 2 && cross2d(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) {
      upper.pop();
    }
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Test point-dans-polygone (ray casting) pour polygone convexe ou concave.
 * Ne considère que les coordonnées X et Y (plan du mur).
 * @param polygon Sommets du polygone en ordre (CW ou CCW), au moins 3
 * @param point Point à tester
 * @returns true si le point est strictement à l'intérieur
 */
export function pointInPolygon(polygon: readonly Vec3[], point: Vec3): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses = a.y > point.y !== b.y > point.y;
    if (crosses && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Distance au carré d'un point à un segment [a, b] dans le plan XY.
 * @param point Point à tester
 * @param a Extrémité A du segment
 * @param b Extrémité B du segment
 * @returns Distance² minimale
 */
function distanceToSegmentSquared(point: Vec3, a: Vec3, b: Vec3): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return (point.x - a.x) ** 2 + (point.y - a.y) ** 2;
  const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared, 0, 1);
  const x = a.x + t * dx;
  const y = a.y + t * dy;
  return (point.x - x) ** 2 + (point.y - y) ** 2;
}

/**
 * Distance signée du CoM à l'enveloppe d'appuis (support polygon).
 * - Positif : CoM à l'intérieur, distance au bord le plus proche (marge de stabilité).
 * - Négatif : CoM à l'extérieur, distance au bord (pénétration).
 * - Pour 0 ou 1 point : toujours négatif (instable).
 * - Pour 2 points (segment) : toujours négatif (distance au segment).
 *
 * Utilisé par `stepPhysics` pour calculer `supportDistance`, `slipRisk` et `zipWindow`.
 *
 * @param polygon Enveloppe convexe des appuis (sortie de `convexHull`)
 * @param point Position du CoM (projetée sur XY)
 * @returns Distance signée (mètres)
 */
export function signedSupportDistance(polygon: readonly Vec3[], point: Vec3): number {
  if (polygon.length === 0) return -1;
  if (polygon.length === 1) return -Math.hypot(point.x - polygon[0].x, point.y - polygon[0].y);
  let minimum = Number.POSITIVE_INFINITY;
  for (let i = 0; i < polygon.length; i += 1) {
    const next = polygon[(i + 1) % polygon.length];
    minimum = Math.min(minimum, distanceToSegmentSquared(point, polygon[i], next));
  }
  const distance = Math.sqrt(minimum);
  if (polygon.length === 2) return -distance;
  return pointInPolygon(polygon, point) ? distance : -distance;
}

/**
 * Ratio de portée : distance / portée maximale.
 * @param from Point de départ (racine du membre)
 * @param to Point cible (prise ou point mur)
 * @param reach Portée anatomique maximale du membre
 * @returns Ratio ∈ [0, ∞) ; ≤ 1 = atteignable
 */
export function reachRatio(from: Vec3, to: Vec3, reach: number): number {
  return distanceVec3(from, to) / reach;
}
