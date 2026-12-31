import { describe, expect, it } from 'vitest';
import { createDemoBlock } from '../domain/block';
import { composeTRS } from '../domain/matrix';
import { solveTwoBoneIK } from '../core/ik';
import {
  createClimberState,
  createPhysicsFrame,
  placeLimb,
  stepPhysics,
} from '../core/physics';
import { applyTechnique } from '../core/techniques';
import { signedSupportDistance, vec3 } from '../core/math';
import { validateBlock } from '../core/validator';

describe('domain and geometry', () => {
  it('composes a translation and scale matrix in column-major order', () => {
    const matrix = composeTRS(vec3(2, 3, 4), vec3(0, 0, 0), vec3(2, 3, 4));
    expect(matrix[0]).toBe(2);
    expect(matrix[5]).toBe(3);
    expect(matrix[10]).toBe(4);
    expect(matrix.slice(12, 15)).toEqual([2, 3, 4]);
  });

  it('measures signed distance to the support polygon', () => {
    const polygon = [vec3(0, 0), vec3(2, 0), vec3(2, 2), vec3(0, 2)];
    expect(signedSupportDistance(polygon, vec3(1, 1))).toBeGreaterThan(0);
    expect(signedSupportDistance(polygon, vec3(3, 1))).toBeLessThan(0);
  });

  it('solves a two bone IK chain without changing bone lengths', () => {
    const joint = vec3();
    const end = vec3();
    solveTwoBoneIK(vec3(0, 0, 0), vec3(1, 0, 0), 0.6, 0.6, vec3(0, 1, 0), joint, end);
    const lengthA = Math.hypot(joint.x, joint.y, joint.z);
    const lengthB = Math.hypot(end.x - joint.x, end.y - joint.y, end.z - joint.z);
    expect(lengthA).toBeCloseTo(0.6, 5);
    expect(lengthB).toBeCloseTo(0.6, 5);
  });
});

describe('climbing physics', () => {
  it('starts in a stable stance and spends energy while active', () => {
    const block = createDemoBlock();
    const state = createClimberState(block);
    const frame = createPhysicsFrame();
    expect(state.stable).toBe(true);
    stepPhysics(state, block, 0.016, frame);
    expect(frame.energy).toBeLessThan(100);
    expect(frame.falling).toBe(false);
  });

  it('places a reachable hold and applies a save technique', () => {
    const block = createDemoBlock();
    const state = createClimberState(block);
    const result = placeLimb(state, block, 'leftHand', 'mid-left');
    expect(result.ok).toBe(true);
    state.slipProgress = 0.6;
    const save = applyTechnique(state, block, 'dropKnee', 'leftFoot');
    expect(save.ok).toBe(true);
    expect(state.slipProgress).toBeLessThan(0.6);
  });

  it('opens a zip window and eventually falls when the CoM is outside', () => {
    const block = createDemoBlock();
    const state = createClimberState(block);
    const frame = createPhysicsFrame();
    state.com.x = 5;
    state.com.y = 5;
    let sawZipWindow = false;
    for (let i = 0; i < 100; i += 1) {
      stepPhysics(state, block, 0.05, frame);
      sawZipWindow ||= frame.zipWindow > 0;
    }
    expect(sawZipWindow).toBe(true);
    expect(frame.slipProgress).toBeGreaterThan(0);
    expect(state.falling).toBe(true);
  });

  it('supports flagging and smearing with feet', () => {
    const block = createDemoBlock();
    const state = createClimberState(block);
    expect(applyTechnique(state, block, 'flag', 'leftFoot').ok).toBe(true);
    expect(state.limbs.leftFoot.flagging).toBe(true);
    expect(applyTechnique(state, block, 'smear', 'rightFoot').ok).toBe(true);
    expect(state.limbs.rightFoot.smearing).toBe(true);
  });
});

describe('route validation', () => {
  it('accepts the demo comp block', () => {
    const report = validateBlock(createDemoBlock());
    expect(report.ok).toBe(true);
    expect(report.stats.startValid).toBe(true);
    expect(report.stats.topReachable).toBe(true);
  });

  it('accepts the long psycho block', () => {
    const report = validateBlock(createDemoBlock('psycho'));
    expect(report.ok).toBe(true);
    expect(report.stats.topReachable).toBe(true);
  });

  it('rejects out-of-range hold parameters', () => {
    const block = createDemoBlock();
    block.holds[0].gripQuality = 1.5;
    const report = validateBlock(block);
    expect(report.ok).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'INVALID_HOLD_PARAMETERS')).toBe(true);
  });

  it('rejects a missing start hold', () => {
    const block = createDemoBlock();
    block.start.hands[0] = 'missing';
    const report = validateBlock(block);
    expect(report.ok).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'INVALID_START')).toBe(true);
  });
});
