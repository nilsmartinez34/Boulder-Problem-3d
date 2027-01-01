import type { LimbId, Vec3 } from '../domain/types';
import { clamp } from './math';

export interface JointLimits {
  minAngle: number;
  maxAngle: number;
  twistLimit: number;
}

export const JOINT_LIMITS: Record<LimbId, JointLimits> = {
  leftHand: { minAngle: 0.1, maxAngle: Math.PI * 0.95, twistLimit: 0.4 },
  rightHand: { minAngle: 0.1, maxAngle: Math.PI * 0.95, twistLimit: 0.4 },
  leftFoot: { minAngle: 0.05, maxAngle: Math.PI * 0.85, twistLimit: 0.3 },
  rightFoot: { minAngle: 0.05, maxAngle: Math.PI * 0.85, twistLimit: 0.3 },
};

export const SHOULDER_LIMITS = {
  minElevation: -0.3,
  maxElevation: Math.PI * 0.55,
  minAbduction: 0.1,
  maxAbduction: Math.PI * 0.5,
  maxFlexion: Math.PI * 0.5,
};

export const HIP_LIMITS = {
  minFlexion: -0.2,
  maxFlexion: Math.PI * 0.55,
  minAbduction: -0.1,
  maxAbduction: Math.PI * 0.45,
  maxExtension: Math.PI * 0.3,
};

export function clampJointAngle(angle: number, limits: JointLimits): number {
  return clamp(angle, limits.minAngle, limits.maxAngle);
}

export function applyJointConstraints(
  root: Vec3,
  joint: Vec3,
  end: Vec3,
  limbId: LimbId,
  lowerLength: number,
): { joint: Vec3; end: Vec3 } {
  const limits = JOINT_LIMITS[limbId];
  const hand = limbId === 'leftHand' || limbId === 'rightHand';

  const upperDx = joint.x - root.x;
  const upperDy = joint.y - root.y;
  const upperDz = joint.z - root.z;
  const lowerDx = end.x - joint.x;
  const lowerDy = end.y - joint.y;
  const lowerDz = end.z - joint.z;

  const upperLen = Math.hypot(upperDx, upperDy, upperDz) || 1;
  const lowerLen = Math.hypot(lowerDx, lowerDy, lowerDz) || 1;

  const ux = upperDx / upperLen;
  const uy = upperDy / upperLen;
  const uz = upperDz / upperLen;
  const lx = lowerDx / lowerLen;
  const ly = lowerDy / lowerLen;
  const lz = lowerDz / lowerLen;

  const dot = clamp(ux * lx + uy * ly + uz * lz, -1, 1);
  let angle = Math.acos(dot);

  const constrainedAngle = clampJointAngle(angle, limits);
  if (Math.abs(constrainedAngle - angle) > 0.001) {
    const t = constrainedAngle / angle;
    const newLowerX = ux + (lx - ux) * t;
    const newLowerY = uy + (ly - uy) * t;
    const newLowerZ = uz + (lz - uz) * t;
    const newLen = Math.hypot(newLowerX, newLowerY, newLowerZ) || 1;
    end.x = joint.x + (newLowerX / newLen) * lowerLength;
    end.y = joint.y + (newLowerY / newLen) * lowerLength;
    end.z = joint.z + (newLowerZ / newLen) * lowerLength;
  }

  if (hand) {
    const minY = root.y - 0.35;
    const maxY = root.y + 0.45;
    end.y = clamp(end.y, minY, maxY);
    const minX = root.x - 0.5;
    const maxX = root.x + 0.5;
    end.x = clamp(end.x, minX, maxX);
  } else {
    const minY = root.y - 0.55;
    const maxY = root.y + 0.25;
    end.y = clamp(end.y, minY, maxY);
  }

  return { joint, end };
}
