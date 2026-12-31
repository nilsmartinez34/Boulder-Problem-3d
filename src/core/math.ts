import type { Vec3 } from '../domain/types';

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

export const copyVec3 = (source: Vec3): Vec3 => ({ x: source.x, y: source.y, z: source.z });

export const addVec3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });

export const subVec3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

export const scaleVec3 = (value: Vec3, scalar: number): Vec3 => ({
  x: value.x * scalar,
  y: value.y * scalar,
  z: value.z * scalar,
});

export const dotVec3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;

export const lengthVec3 = (value: Vec3): number => Math.hypot(value.x, value.y, value.z);

export const distanceVec3 = (a: Vec3, b: Vec3): number => lengthVec3(subVec3(a, b));

export function normalizeVec3(value: Vec3): Vec3 {
  const length = lengthVec3(value);
  return length > 1e-8 ? scaleVec3(value, 1 / length) : vec3(0, 0, 1);
}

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

function cross2d(a: Vec3, b: Vec3, c: Vec3): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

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

export function reachRatio(from: Vec3, to: Vec3, reach: number): number {
  return distanceVec3(from, to) / reach;
}
