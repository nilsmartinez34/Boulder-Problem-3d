import type { Vec3 } from './types';

/**
 * Matrice 4x4 en ordre column-major (format Three.js / WebGL).
 * Indices : [m00, m10, m20, m30, m01, m11, m21, m31, m02, m12, m22, m32, m03, m13, m23, m33]
 * Soit 16 éléments : 3x3 rotation+scale + translation (m03,m13,m23) + m33=1.
 */
export type Matrix4Array = [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
];

/**
 * Compose une matrice TRS (Translation * Rotation * Scale) en column-major.
 * Rotation : angles d'Euler XYZ (radians) convertis en quaternion, puis matrice.
 * Ordre d'application : Scale → Rotation → Translation (T * R * S).
 * Utilisé pour les prises, volumes, et rig (matrices d'instance).
 *
 * @param position Translation (Vec3, mètres)
 * @param rotation Rotation Euler XYZ (Vec3, radians)
 * @param scale Échelle (Vec3, multiplicateur)
 * @returns Matrix4Array (16 éléments, column-major, compatible Three.js Matrix4.fromArray)
 */
export function composeTRS(position: Vec3, rotation: Vec3, scale: Vec3): Matrix4Array {
  // Demi-angles pour quaternion
  const hx = rotation.x * 0.5;
  const hy = rotation.y * 0.5;
  const hz = rotation.z * 0.5;
  const sx = Math.sin(hx);
  const cx = Math.cos(hx);
  const sy = Math.sin(hy);
  const cy = Math.cos(hy);
  const sz = Math.sin(hz);
  const cz = Math.cos(hz);

  // Quaternion composée (ordre XYZ : q = qz * qy * qx)
  const qx = sx * cy * cz + cx * sy * sz;
  const qy = cx * sy * cz - sx * cy * sz;
  const qz = cx * cy * sz + sx * sy * cz;
  const qw = cx * cy * cz - sx * sy * sz;

  // Termes pour matrice de rotation (depuis quaternion)
  const xx = qx * qx;
  const yy = qy * qy;
  const zz = qz * qz;
  const xy = qx * qy;
  const xz = qx * qz;
  const yz = qy * qz;
  const wx = qw * qx;
  const wy = qw * qy;
  const wz = qw * qz;

  // Matrice 4x4 column-major : R * S + translation
  return [
    (1 - 2 * (yy + zz)) * scale.x,  // m00
    (2 * (xy + wz)) * scale.x,      // m10
    (2 * (xz - wy)) * scale.x,      // m20
    0,                               // m30
    (2 * (xy - wz)) * scale.y,      // m01
    (1 - 2 * (xx + zz)) * scale.y,  // m11
    (2 * (yz + wx)) * scale.y,      // m21
    0,                               // m31
    (2 * (xz + wy)) * scale.z,      // m02
    (2 * (yz - wx)) * scale.z,      // m12
    (1 - 2 * (xx + yy)) * scale.z,  // m22
    0,                               // m32
    position.x,                      // m03 (tx)
    position.y,                      // m13 (ty)
    position.z,                      // m23 (tz)
    1,                               // m33
  ];
}
