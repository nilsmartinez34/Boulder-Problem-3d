import { describe, expect, it } from 'vitest';
import type { LimbId, Vec3 } from '../domain/types';
import { solveTwoBoneIK } from '../core/ik';
import { createFreePoseState, moveFreeBody, moveFreeLimb } from '../core/freePose';
import { LIMB_IDS, limbRoot } from '../core/physics';
import { addVec3, lengthVec3, subVec3, vec3 } from '../core/math';

function reachableTarget(state: ReturnType<typeof createFreePoseState>, limbId: LimbId): Vec3 {
  const hand = limbId === 'leftHand' || limbId === 'rightHand';
  const side = limbId === 'leftHand' || limbId === 'leftFoot' ? -1 : 1;
  return addVec3(limbRoot(state, limbId), vec3(side * 0.2, hand ? 0.3 : -0.3, 0.25));
}

describe('climber mobilities', () => {
  it('creates a neutral airborne pose without holds or climbing supports', () => {
    const state = createFreePoseState();
    expect(state.falling).toBe(false);
    expect(state.supportHull).toEqual([]);
    for (const limbId of LIMB_IDS) {
      expect(state.limbs[limbId].holdId).toBeNull();
      expect(state.limbs[limbId].flagging).toBe(false);
      expect(state.limbs[limbId].smearing).toBe(false);
    }
  });

  it.each([...LIMB_IDS])('moves %s to a reachable 3D target without spending climbing energy', (limbId) => {
    const state = createFreePoseState();
    const target = reachableTarget(state, limbId);
    const actual = moveFreeLimb(state, limbId, target);
    expect(actual).toEqual(target);
    expect(state.limbs[limbId].target).toEqual(target);
    expect(state.limbs[limbId].holdId).toBeNull();
    expect(state.energy).toBe(100);
    expect(state.supportHull).toEqual([]);
  });

  it.each([...LIMB_IDS])('clamps %s to its anatomical reach', (limbId) => {
    const state = createFreePoseState();
    const root = limbRoot(state, limbId);
    const reach = limbId === 'leftHand' || limbId === 'rightHand' ? 1.04 : 1.16;
    const actual = moveFreeLimb(state, limbId, addVec3(root, vec3(10, 10, 10)));
    expect(lengthVec3(subVec3(actual, root))).toBeCloseTo(reach, 5);
    expect(state.energy).toBe(100);
  });

  it('moves the torso and preserves every limb offset in 3D', () => {
    const state = createFreePoseState();
    const previousTargets = LIMB_IDS.map((limbId) => ({ ...state.limbs[limbId].target }));
    const previousCom = { ...state.com };
    const target = vec3(1.2, 2.1, 0.9);
    moveFreeBody(state, target);
    const delta = subVec3(target, previousCom);
    expect(state.com).toEqual(target);
    LIMB_IDS.forEach((limbId, index) => {
      const expected = addVec3(previousTargets[index], delta);
      expect(state.limbs[limbId].target.x).toBeCloseTo(expected.x, 5);
      expect(state.limbs[limbId].target.y).toBeCloseTo(expected.y, 5);
      expect(state.limbs[limbId].target.z).toBeCloseTo(expected.z, 5);
    });
  });

  it.each([
    { limbId: 'leftHand' as const, upper: 0.52, lower: 0.52 },
    { limbId: 'rightHand' as const, upper: 0.52, lower: 0.52 },
    { limbId: 'leftFoot' as const, upper: 0.58, lower: 0.58 },
    { limbId: 'rightFoot' as const, upper: 0.58, lower: 0.58 },
  ])('solves $limbId IK without changing bone lengths or exceeding reach', ({ upper, lower }) => {
    const joint = vec3();
    const end = vec3();
    const root = vec3(0, 0, 0);
    const target = vec3(0.4, 0.2, 0.1);
    solveTwoBoneIK(root, target, upper, lower, vec3(0, 1, 0), joint, end);
    expect(lengthVec3(subVec3(end, target))).toBeLessThan(1e-8);
    expect(lengthVec3(subVec3(joint, root))).toBeCloseTo(upper, 5);
    expect(lengthVec3(subVec3(end, joint))).toBeCloseTo(lower, 5);

    solveTwoBoneIK(root, vec3(10, 0, 0), upper, lower, vec3(0, 1, 0), joint, end);
    expect(lengthVec3(end)).toBeCloseTo(upper + lower, 5);
    expect(lengthVec3(subVec3(joint, root))).toBeCloseTo(upper, 5);
    expect(lengthVec3(subVec3(end, joint))).toBeCloseTo(lower, 5);
  });
});
