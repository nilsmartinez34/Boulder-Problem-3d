import { describe, expect, it } from 'vitest';
import { createDemoBlock } from '../domain/block';
import {
  createClimberState,
  createPhysicsFrame,
  isTopCompleted,
  placeLimb,
  stepPhysics,
} from '../core/physics';
import { validateBlock } from '../core/validator';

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
});
