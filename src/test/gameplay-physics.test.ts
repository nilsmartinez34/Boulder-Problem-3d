import { describe, expect, it } from 'vitest';
import { createDemoBlock } from '../domain/block';
import {
  applyLimbForce,
  createClimberState,
  createPhysicsFrame,
  isTopCompleted,
  limbRoot,
  moveClimberBody,
  placeLimb,
  stepPhysics,
} from '../core/physics';
import { validateBlock } from '../core/validator';
import { createFreePoseState, moveFreeBody, moveFreeLimb } from '../core/freePose';

describe('gameplay physics engine', () => {
  it('regenerates energy while resting in a stable posture', () => {
    const block = createDemoBlock('spray');
    const state = createClimberState(block);
    const frame = createPhysicsFrame();
    state.energy = 50;
    state.movement = 0;
    stepPhysics(state, block, 0.05, frame);
    expect(frame.resting).toBe(true);
    expect(state.energy).toBeGreaterThan(50);
  });

  it('rejects an unreachable hold without spending energy', () => {
    const block = createDemoBlock('spray');
    const state = createClimberState(block);
    const energy = state.energy;
    const result = placeLimb(state, block, 'leftHand', 'top-left');
    expect(result.ok).toBe(false);
    expect(state.energy).toBe(energy);
  });

  it('moves the torso within reach and spends energy', () => {
    const block = createDemoBlock('spray');
    const state = createClimberState(block);
    const initial = { ...state.com };
    const energy = state.energy;
    const result = moveClimberBody(state, block, {
      x: initial.x + 0.12,
      y: initial.y + 0.08,
      z: initial.z,
    });
    expect(result.ok).toBe(true);
    expect(state.com.x).toBeCloseTo(initial.x + 0.12, 5);
    expect(state.com.y).toBeCloseTo(initial.y + 0.08, 5);
    expect(state.energy).toBeLessThan(energy);
  });

  it('pushes the body away from a foot hold', () => {
    const block = createDemoBlock('spray');
    const state = createClimberState(block);
    const initialY = state.com.y;
    const result = applyLimbForce(state, block, 'leftFoot', 'push');
    expect(result.ok).toBe(true);
    expect(state.com.y).toBeGreaterThan(initialY);
  });

  it('requires both top holds for a completed top', () => {
    const block = createDemoBlock('spray');
    const state = createClimberState(block);
    state.limbs.leftHand.holdId = 'top-left';
    state.limbs.rightHand.holdId = 'top-right';
    expect(isTopCompleted(state, block)).toBe(true);
    state.limbs.rightHand.holdId = 'mid-right';
    expect(isTopCompleted(state, block)).toBe(false);
  });

  it('keeps the spraywall feasible', () => {
    const report = validateBlock(createDemoBlock('spray'));
    expect(report.ok).toBe(true);
    expect(report.stats.topReachable).toBe(true);
  });

  it('poses a free limb without climbing energy or supports', () => {
    const state = createFreePoseState();
    const target = moveFreeLimb(state, 'leftHand', { x: -2, y: 2, z: 0.6 });
    expect(state.limbs.leftHand.holdId).toBeNull();
    expect(state.limbs.leftHand.target).toEqual(target);
    expect(state.energy).toBe(100);
    expect(state.supportHull).toEqual([]);
    const root = limbRoot(state, 'leftHand');
    expect(Math.hypot(target.x - root.x, target.y - root.y, target.z - root.z)).toBeCloseTo(1.04, 5);
  });

  it('moves the whole free body while preserving limb offsets', () => {
    const state = createFreePoseState();
    const handOffset = state.limbs.leftHand.target.x - state.com.x;
    moveFreeBody(state, { x: 1, y: 2, z: 0.9 });
    expect(state.com).toEqual({ x: 1, y: 2, z: 0.9 });
    expect(state.limbs.leftHand.target.x - state.com.x).toBeCloseTo(handOffset, 5);
  });
});
