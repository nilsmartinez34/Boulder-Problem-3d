import { describe, expect, it } from 'vitest';
import { createDemoBlock } from '../domain/block';
import {
  applyLimbForce,
  createClimberState,
  createPhysicsFrame,
  isTopCompleted,
  limbRoot,
  moveClimberBody,
  moveLimbToPoint,
  placeLimb,
  stepPhysics,
} from '../core/physics';
import { validateBlock } from '../core/validator';
import { applyTechnique } from '../core/techniques';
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

  it.each([
    { limbId: 'leftHand' as const, holdId: 'mid-left' },
    { limbId: 'rightHand' as const, holdId: 'mid-right' },
    { limbId: 'leftFoot' as const, holdId: 'start-right-foot' },
    { limbId: 'rightFoot' as const, holdId: 'start-left-foot' },
  ])('places $limbId on a reachable hold and rebuilds support', ({ limbId, holdId }) => {
    const block = createDemoBlock('comp');
    const state = createClimberState(block);
    const hold = block.holds.find((entry) => entry.id === holdId);
    const energy = state.energy;
    const result = placeLimb(state, block, limbId, holdId);
    expect(result.ok).toBe(true);
    expect(state.limbs[limbId].holdId).toBe(holdId);
    expect(state.limbs[limbId].target).toEqual(hold?.position);
    expect(state.energy).toBeLessThan(energy);
    expect(state.supportHull.length).toBeGreaterThan(0);
  });

  it('moves feet to the wall with flag or smear but rejects hands', () => {
    const block = createDemoBlock('comp');
    const state = createClimberState(block);
    const target = { x: -0.8, y: 0.5, z: 0.025 };
    const result = moveLimbToPoint(state, block, 'leftFoot', target, 'flag');
    expect(result.ok).toBe(true);
    expect(state.limbs.leftFoot.holdId).toBeNull();
    expect(state.limbs.leftFoot.flagging).toBe(true);
    expect(state.limbs.leftFoot.target).toEqual(target);
    expect(moveLimbToPoint(state, block, 'leftHand', target, 'flag').ok).toBe(false);
  });

  it('applies drop-knee and hip rotation with their mobility costs', () => {
    const block = createDemoBlock('comp');
    const state = createClimberState(block);
    state.slipProgress = 0.6;
    const initialZ = state.com.z;
    const initialEnergy = state.energy;
    expect(applyTechnique(state, block, 'dropKnee', 'leftFoot').ok).toBe(true);
    expect(state.hipRotation).toBeGreaterThan(0);
    expect(state.com.z).toBeLessThan(initialZ);
    expect(state.slipProgress).toBeLessThan(0.6);
    expect(state.energy).toBeLessThan(initialEnergy);
    const rotated = state.hipRotation;
    expect(applyTechnique(state, block, 'hipRotation', 'leftHand').ok).toBe(true);
    expect(state.hipRotation).toBeGreaterThan(rotated);
  });

  it('matches both hands on one hold and penalizes crowding', () => {
    const block = createDemoBlock('comp');
    const state = createClimberState(block);
    const hold = block.holds.find((entry) => entry.id === 'start-left-hand');
    state.limbs.leftHand.holdId = 'start-left-hand';
    state.limbs.leftHand.target = { ...hold!.position };
    const energy = state.energy;
    const result = applyTechnique(state, block, 'match', 'leftHand');
    expect(result.ok).toBe(true);
    expect(state.limbs.rightHand.holdId).toBe('start-left-hand');
    expect(state.energy).toBeLessThan(energy);
    expect(state.slipProgress).toBeGreaterThan(0);
  });

  it('rejects techniques on the wrong body part', () => {
    const block = createDemoBlock('comp');
    const state = createClimberState(block);
    expect(applyTechnique(state, block, 'flag', 'leftHand').ok).toBe(false);
    expect(applyTechnique(state, block, 'match', 'leftFoot').ok).toBe(false);
  });

  it('rejects a force when the selected limb has no support', () => {
    const block = createDemoBlock('comp');
    const state = createClimberState(block);
    state.limbs.leftHand.holdId = null;
    state.limbs.leftHand.flagging = false;
    state.limbs.leftHand.smearing = false;
    expect(applyLimbForce(state, block, 'leftHand', 'pull').ok).toBe(false);
  });

  it('rejects body movement that would exceed limb reach', () => {
    const block = createDemoBlock('comp');
    const state = createClimberState(block);
    const initial = { ...state.com };
    state.limbs.leftHand.target = { x: -1.2, y: initial.y + 0.28, z: initial.z + 0.04 };
    const result = moveClimberBody(state, block, { x: initial.x + 0.32, y: initial.y, z: initial.z });
    expect(result.ok).toBe(false);
    expect(state.com).toEqual(initial);
  });

  it('rejects placement when energy is insufficient', () => {
    const block = createDemoBlock('comp');
    const state = createClimberState(block);
    state.energy = 0;
    expect(placeLimb(state, block, 'leftHand', 'mid-left').ok).toBe(false);
  });
});
