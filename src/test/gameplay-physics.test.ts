import { describe, expect, it } from 'vitest';
import { createDemoBlock } from '../domain/block';
import { CIRCUIT_LEVELS, createCircuitBlock, normalizeCircuitIndex } from '../domain/circuit';
import {
  applyLimbForce,
  createClimberState,
  createPhysicsFrame,
  isTopCompleted,
  moveClimberBody,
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
});

describe('circuit progression', () => {
  it('provides three distinct valid blocks', () => {
    expect(CIRCUIT_LEVELS).toHaveLength(3);
    const blocks = CIRCUIT_LEVELS.map((_, index) => createCircuitBlock(index));
    expect(new Set(blocks.map((block) => block.id)).size).toBe(3);
    for (const block of blocks) {
      expect(block.mode).toBe('circuit');
      expect(validateBlock(block).ok).toBe(true);
    }
  });

  it('wraps circuit navigation in both directions', () => {
    expect(normalizeCircuitIndex(-1)).toBe(CIRCUIT_LEVELS.length - 1);
    expect(normalizeCircuitIndex(CIRCUIT_LEVELS.length)).toBe(0);
    expect(normalizeCircuitIndex(1)).toBe(1);
  });
});
