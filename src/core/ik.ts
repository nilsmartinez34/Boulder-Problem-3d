import type { LimbId, Vec3 } from '../domain/types';
import { clamp } from './math';
import { applyJointConstraints } from './anatomy';

export function solveTwoBoneIK(
  root: Vec3,
  target: Vec3,
  upperLength: number,
  lowerLength: number,
  bendHint: Vec3,
  outJoint: Vec3,
  outEnd: Vec3,
  limbId?: LimbId,
): void {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const dz = target.z - root.z;
  const rawDistance = Math.hypot(dx, dy, dz);
  const maxReach = upperLength + lowerLength;
  const minReach = Math.abs(upperLength - lowerLength);
  const distance = clamp(rawDistance, Math.max(minReach, 0.001), maxReach);
  const ux = rawDistance > 1e-8 ? dx / rawDistance : 1;
  const uy = rawDistance > 1e-8 ? dy / rawDistance : 0;
  const uz = rawDistance > 1e-8 ? dz / rawDistance : 0;

  outEnd.x = root.x + ux * distance;
  outEnd.y = root.y + uy * distance;
  outEnd.z = root.z + uz * distance;

  const along = (upperLength * upperLength - lowerLength * lowerLength + distance * distance) / (2 * distance);
  const height = Math.sqrt(Math.max(0, upperLength * upperLength - along * along));
  const middleX = root.x + ux * along;
  const middleY = root.y + uy * along;
  const middleZ = root.z + uz * along;

  const hintProjection = bendHint.x * ux + bendHint.y * uy + bendHint.z * uz;
  let px = bendHint.x - ux * hintProjection;
  let py = bendHint.y - uy * hintProjection;
  let pz = bendHint.z - uz * hintProjection;
  const perpendicularLength = Math.hypot(px, py, pz);
  if (perpendicularLength < 1e-8) {
    px = -uy;
    py = ux;
    pz = 0;
  } else {
    px /= perpendicularLength;
    py /= perpendicularLength;
    pz /= perpendicularLength;
  }

  outJoint.x = middleX + px * height;
  outJoint.y = middleY + py * height;
  outJoint.z = middleZ + pz * height;

  if (limbId) {
    const constrained = applyJointConstraints(root, outJoint, outEnd, limbId, lowerLength);
    outJoint.x = constrained.joint.x;
    outJoint.y = constrained.joint.y;
    outJoint.z = constrained.joint.z;
    outEnd.x = constrained.end.x;
    outEnd.y = constrained.end.y;
    outEnd.z = constrained.end.z;
  }
}
