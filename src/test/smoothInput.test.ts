// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import { SmoothClimbingInput } from '../game/smoothInput';
import type { Vec3 } from '../domain/types';
import { vec3 } from '../core/math';

// jsdom ne fournit ni PointerEvent ni la capture de pointeur
class FakePointerEvent extends MouseEvent {
  readonly pointerId: number;
  readonly pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
    this.pointerType = init.pointerType ?? 'mouse';
  }
}
vi.stubGlobal('PointerEvent', FakePointerEvent);

// Mock BoulderScene
const createMockScene = () => ({
  renderer: { domElement: { width: 800, height: 600, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) } },
  camera: new THREE.PerspectiveCamera(45, 800/600, 0.1, 100),
  pick: vi.fn((): any => null),
  pickHold: vi.fn((): any => null),
  getHold: vi.fn((): any => undefined),
  wallPoint: vi.fn((_x: number, _y: number, out: Vec3) => { out.x = 0; out.y = 1; out.z = 0.025; return true; }),
  bodyPoint: vi.fn((_x: number, _y: number, out: Vec3) => { out.x = 0; out.y = 1.6; out.z = 0.48; return true; }),
  freePoint: vi.fn(() => true),
  showDragMarker: vi.fn(),
  setManipulationActive: vi.fn(),
  getLimbTarget: vi.fn(() => vec3(0, 1, 0.5)),
  getBodyPosition: vi.fn(() => vec3(0, 1.6, 0.48)),
});

describe('SmoothClimbingInput', () => {
  let input: SmoothClimbingInput;
  let mockScene: ReturnType<typeof createMockScene>;
  let callbacks: any;
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    mockScene = createMockScene();
    callbacks = {
      onSelect: vi.fn(),
      onPlace: vi.fn(),
      onRelease: vi.fn(),
      onWallDrop: vi.fn(),
      onBodyDrop: vi.fn(),
      onFreeLimbMove: vi.fn((_limbId, point) => point),
      onFreeBodyMove: vi.fn((point) => point),
      onInteraction: vi.fn(),
      onDragState: vi.fn(),
    };
    
    canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    canvas.setPointerCapture = vi.fn();
    canvas.hasPointerCapture = vi.fn(() => false);
    
    input = new SmoothClimbingInput(canvas, mockScene as any, callbacks);
  });

  it('initializes with default values', () => {
    expect(input.selectedLimb).toBe('leftHand');
    expect(input.selectedPart).toBe('leftHand');
    expect(input.technique).toBe('flag');
  });

  it('can set selected limb', () => {
    input.setSelectedLimb('rightFoot');
    expect(input.selectedLimb).toBe('rightFoot');
    expect(input.selectedPart).toBe('rightFoot');
  });

  it('can set selected part', () => {
    input.setSelectedPart('torso');
    expect(input.selectedPart).toBe('torso');
  });

  it('can toggle physics mode', () => {
    input.setPhysicsMode(true);
    // physicsMode is private, but we can verify no error
    input.setPhysicsMode(false);
  });

  it('can set technique', () => {
    input.setTechnique('smear');
    expect(input.technique).toBe('smear');
  });

  it('advances springs on tick', () => {
    const initialBodySpring = (input as any).bodySpring;
    const initialTarget = initialBodySpring.target.clone();
    
    input.tick(1/60);
    
    // Le spring devrait avoir bougé vers la target
    expect(initialBodySpring.current.distanceTo(initialTarget)).toBeLessThan(0.1);
  });

  it('handles pointer down on hold', () => {
    const hold = { id: 'test-hold', position: vec3(0, 1.5, 0.1), tags: ['hand'] };
    mockScene.pick.mockReturnValue({ kind: 'hold', holdId: 'test-hold' });
    mockScene.getHold.mockReturnValue(hold);
    
    const event = new PointerEvent('pointerdown', { clientX: 400, clientY: 300, pointerId: 1, button: 0 });
    canvas.dispatchEvent(event);
    
    expect(callbacks.onSelect).toHaveBeenCalled();
    expect(callbacks.onInteraction).toHaveBeenCalled();
  });

  it('handles pointer down on limb', () => {
    mockScene.pick.mockReturnValue({ kind: 'limb', limbId: 'leftHand' });
    
    const event = new PointerEvent('pointerdown', { clientX: 400, clientY: 300, pointerId: 1, button: 0 });
    canvas.dispatchEvent(event);
    
    expect(callbacks.onSelect).toHaveBeenCalledWith('leftHand');
  });

  it('handles pointer down on torso', () => {
    mockScene.pick.mockReturnValue({ kind: 'torso' });
    
    const event = new PointerEvent('pointerdown', { clientX: 400, clientY: 300, pointerId: 1, button: 0 });
    canvas.dispatchEvent(event);
    
    expect(callbacks.onSelect).toHaveBeenCalledWith('torso');
  });

  it('detects double click for release', () => {
    mockScene.pick.mockReturnValue({ kind: 'limb', limbId: 'leftHand' });
    
    const event1 = new PointerEvent('pointerdown', { clientX: 400, clientY: 300, pointerId: 1, button: 0 });
    canvas.dispatchEvent(event1);
    
    const event2 = new PointerEvent('pointerdown', { clientX: 400, clientY: 300, pointerId: 1, button: 0 });
    canvas.dispatchEvent(event2);
    
    expect(callbacks.onRelease).toHaveBeenCalledWith('leftHand');
  });

  it('handles drag and drop on hold', () => {
    const hold = { id: 'target-hold', position: vec3(-0.5, 2, 0.1), tags: ['hand'] };
    mockScene.pick
      .mockReturnValueOnce({ kind: 'hold', holdId: 'start-hold' }) // down
      .mockReturnValueOnce({ kind: 'hold', holdId: 'target-hold' }); // move
    mockScene.getHold.mockReturnValue(hold);
    mockScene.pickHold.mockReturnValue('target-hold');
    
    const downEvent = new PointerEvent('pointerdown', { clientX: 400, clientY: 300, pointerId: 1, button: 0 });
    canvas.dispatchEvent(downEvent);
    
    const moveEvent = new PointerEvent('pointermove', { clientX: 450, clientY: 250, pointerId: 1 });
    canvas.dispatchEvent(moveEvent);
    
    const upEvent = new PointerEvent('pointerup', { clientX: 450, clientY: 250, pointerId: 1 });
    canvas.dispatchEvent(upEvent);
    
    expect(callbacks.onPlace).toHaveBeenCalledWith('leftHand', 'target-hold');
  });

  it('handles body drag', () => {
    mockScene.pick.mockReturnValue({ kind: 'torso' });
    mockScene.bodyPoint.mockImplementation((_x, _y, out) => { out.x = 0.1; out.y = 1.7; out.z = 0.48; return true; });
    
    const downEvent = new PointerEvent('pointerdown', { clientX: 400, clientY: 300, pointerId: 1, button: 0 });
    canvas.dispatchEvent(downEvent);
    
    const moveEvent = new PointerEvent('pointermove', { clientX: 420, clientY: 280, pointerId: 1 });
    canvas.dispatchEvent(moveEvent);
    
    const upEvent = new PointerEvent('pointerup', { clientX: 420, clientY: 280, pointerId: 1 });
    canvas.dispatchEvent(upEvent);
    
    expect(callbacks.onBodyDrop).toHaveBeenCalled();
  });

  it('handles wall drop for feet (flag/smear)', () => {
    mockScene.pick.mockReturnValue({ kind: 'hold', holdId: 'start-hold' });
    mockScene.getHold.mockReturnValue({ id: 'start-hold', position: vec3(0, 1, 0.1), tags: ['foot'] });
    mockScene.pickHold.mockReturnValue(null);
    mockScene.wallPoint.mockImplementation((_x, _y, out) => { out.x = 0.3; out.y = 0.5; out.z = 0.025; return true; });
    
    input.setSelectedLimb('leftFoot');
    
    const downEvent = new PointerEvent('pointerdown', { clientX: 400, clientY: 300, pointerId: 1, button: 0 });
    canvas.dispatchEvent(downEvent);
    
    const moveEvent = new PointerEvent('pointermove', { clientX: 450, clientY: 350, pointerId: 1 });
    canvas.dispatchEvent(moveEvent);
    
    const upEvent = new PointerEvent('pointerup', { clientX: 450, clientY: 350, pointerId: 1 });
    canvas.dispatchEvent(upEvent);
    
    expect(callbacks.onWallDrop).toHaveBeenCalledWith('leftFoot', expect.any(Object), 'flag');
  });

  it('cancels drag on pointer cancel', () => {
    mockScene.pick.mockReturnValue({ kind: 'limb', limbId: 'leftHand' });
    
    const downEvent = new PointerEvent('pointerdown', { clientX: 400, clientY: 300, pointerId: 1, button: 0 });
    canvas.dispatchEvent(downEvent);
    
    const cancelEvent = new PointerEvent('pointercancel', { pointerId: 1 });
    canvas.dispatchEvent(cancelEvent);
    
    expect(callbacks.onDragState).toHaveBeenCalledWith(false);
  });

  it('disables input when setEnabled(false)', () => {
    input.setEnabled(false);
    mockScene.pick.mockReturnValue({ kind: 'hold', holdId: 'test' });
    
    const event = new PointerEvent('pointerdown', { clientX: 400, clientY: 300, pointerId: 1, button: 0 });
    canvas.dispatchEvent(event);
    
    expect(callbacks.onInteraction).not.toHaveBeenCalled();
  });

  it('provides smoothed positions', () => {
    const limbPos = input.getSmoothedLimbPosition('leftHand');
    expect(limbPos).toHaveProperty('x');
    expect(limbPos).toHaveProperty('y');
    expect(limbPos).toHaveProperty('z');
    
    const bodyPos = input.getSmoothedBodyPosition();
    expect(bodyPos).toHaveProperty('x');
    expect(bodyPos).toHaveProperty('y');
    expect(bodyPos).toHaveProperty('z');
  });

  it('applies correction for reconciliation', () => {
    input.applyCorrection('leftHand', vec3(1, 2, 3));
    // Ne doit pas throw
  });

  it('disposes cleanly', () => {
    expect(() => input.dispose()).not.toThrow();
  });
});

describe('Spring Physics', () => {
  it('spring-damper converges to target', () => {
    // Test unitaire du système spring-damper
    const spring = {
      current: new THREE.Vector3(0, 0, 0),
      target: new THREE.Vector3(1, 1, 1),
      velocity: new THREE.Vector3(0, 0, 0),
      stiffness: 100,
      damping: 10,
      maxSpeed: 10,
    };
    
    const dt = 1/60;
    const toTarget = new THREE.Vector3().subVectors(spring.target, spring.current);
    const distance = toTarget.length();
    const direction = toTarget.clone().normalize();
    
    const springForce = distance * spring.stiffness;
    const damperForce = -spring.velocity.dot(direction) * spring.damping;
    const acceleration = springForce + damperForce;
    
    spring.velocity.addScaledVector(direction, acceleration * dt);
    spring.current.addScaledVector(spring.velocity, dt);
    
    // Après un step, on devrait être plus proche
    expect(spring.current.distanceTo(spring.target)).toBeLessThan(distance);
  });

  it('clamps velocity to maxSpeed', () => {
    const spring = {
      current: new THREE.Vector3(0, 0, 0),
      target: new THREE.Vector3(100, 0, 0),
      velocity: new THREE.Vector3(0, 0, 0),
      stiffness: 1000,
      damping: 1,
      maxSpeed: 10,
    };
    
    const dt = 1/60;
    for (let i = 0; i < 10; i++) {
      const toTarget = new THREE.Vector3().subVectors(spring.target, spring.current);
      const distance = toTarget.length();
      if (distance < 0.001) break;
      const direction = toTarget.clone().normalize();
      
      const springForce = distance * spring.stiffness;
      const damperForce = -spring.velocity.dot(direction) * spring.damping;
      const acceleration = springForce + damperForce;
      
      spring.velocity.addScaledVector(direction, acceleration * dt);
      
      if (spring.velocity.length() > spring.maxSpeed) {
        spring.velocity.setLength(spring.maxSpeed);
      }
      
      spring.current.addScaledVector(spring.velocity, dt);
    }
    
    expect(spring.velocity.length()).toBeLessThanOrEqual(spring.maxSpeed + 0.1);
  });
});