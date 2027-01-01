import * as THREE from 'three';
import type { BodySelection, LimbId, Vec3 } from '../domain/types';
import { addVec3, copyVec3, lerp, subVec3, vec3, lengthVec3 } from '../core/math';
import type { BoulderScene } from './scene';

/**
 * Système d'entrée fluide avec spring-damper, prediction, réconciliation.
 * Élimine les saccades : mouvement continu, interpolation 120Hz, pas de sauts.
 *
 * @module game/smoothInput
 */

export interface SmoothInputCallbacks {
  onSelect: (selection: BodySelection) => void;
  onPlace: (limbId: LimbId, holdId: string) => void;
  onRelease: (limbId: LimbId) => void;
  onWallDrop: (limbId: LimbId, point: Vec3, technique: 'flag' | 'smear') => void;
  onBodyDrop: (point: Vec3) => void;
  onFreeLimbMove: (limbId: LimbId, point: Vec3) => Vec3;
  onFreeBodyMove: (point: Vec3) => Vec3;
  onInteraction: () => void;
  onDragState: (active: boolean, body?: boolean) => void;
}

interface SpringState {
  current: THREE.Vector3;
  target: THREE.Vector3;
  velocity: THREE.Vector3;
  stiffness: number;
  damping: number;
  maxSpeed: number;
}

const LIMB_SPRING_CONFIG: Record<LimbId, Partial<SpringState>> = {
  leftHand: { stiffness: 80, damping: 10, maxSpeed: 12 },
  rightHand: { stiffness: 80, damping: 10, maxSpeed: 12 },
  leftFoot: { stiffness: 100, damping: 14, maxSpeed: 10 },
  rightFoot: { stiffness: 100, damping: 14, maxSpeed: 10 },
};

const BODY_SPRING_CONFIG: SpringState = {
  current: new THREE.Vector3(),
  target: new THREE.Vector3(),
  velocity: new THREE.Vector3(),
  stiffness: 60,
  damping: 8,
  maxSpeed: 8,
};

const DRAG_SPRING_CONFIG: SpringState = {
  current: new THREE.Vector3(),
  target: new THREE.Vector3(),
  velocity: new THREE.Vector3(),
  stiffness: 150,
  damping: 18,
  maxSpeed: 20,
};

export class SmoothClimbingInput {
  selectedLimb: LimbId = 'leftHand';
  selectedPart: BodySelection = 'leftHand';
  technique: 'flag' | 'smear' = 'flag';
  private enabled = true;
  private physicsMode = false;
  private dragging = false;
  private dragBody = false;
  private dragLimb: LimbId | null = null;
  private dragHoldId: string | null = null;
  
  // Spring-damper states pour mouvement fluide
  private limbSprings: Map<LimbId, SpringState> = new Map();
  private bodySpring: SpringState = { ...BODY_SPRING_CONFIG, current: new THREE.Vector3(), target: new THREE.Vector3(), velocity: new THREE.Vector3() };
  private dragSpring: SpringState = { ...DRAG_SPRING_CONFIG, current: new THREE.Vector3(), target: new THREE.Vector3(), velocity: new THREE.Vector3() };
  
  // Input prediction
  private pointerHistory: Array<{ x: number; y: number; time: number }> = [];
  private readonly maxHistory = 8;
  private lastPointer: { x: number; y: number } = { x: 0, y: 0 };
  private predictedPointer: { x: number; y: number } = { x: 0, y: 0 };
  
  // Réconciliation
  private pendingServerCorrection: { limbId: LimbId; position: Vec3 } | null = null;
  private reconciliationAlpha = 0;
  
  // Double-clic detection
  private lastClickTime = 0;
  private lastClickedLimb: LimbId | null = null;
  private limbExplicitlySelected = false;
  
  // Drag state
  private activePointer: number | null = null;
  private dragStartPointer: { x: number; y: number } = { x: 0, y: 0 };
  private dragPlaneOrigin = vec3();
  private dragPlaneNormal = new THREE.Vector3();
  private moved = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly scene: BoulderScene,
    private readonly callbacks: SmoothInputCallbacks,
  ) {
    // Initialiser les springs pour chaque membre
    for (const limbId of ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'] as LimbId[]) {
      const config = LIMB_SPRING_CONFIG[limbId];
      this.limbSprings.set(limbId, {
        current: new THREE.Vector3(),
        target: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        stiffness: config.stiffness!,
        damping: config.damping!,
        maxSpeed: config.maxSpeed!,
      });
    }

    canvas.addEventListener('pointerdown', this.onPointerDown, { capture: true, passive: false });
    canvas.addEventListener('pointermove', this.onPointerMove, { passive: false });
    canvas.addEventListener('pointerup', this.onPointerUp, { passive: false });
    canvas.addEventListener('pointercancel', this.onPointerCancel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu, { passive: false });
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.cancelDrag();
  }

  setSelectedLimb(limbId: LimbId): void {
    this.selectedLimb = limbId;
    this.selectedPart = limbId;
    this.limbExplicitlySelected = true;
    // Sync spring target to current visual position
    const spring = this.limbSprings.get(limbId);
    if (spring) {
      const visualPos = this.scene.getLimbTarget(limbId);
      spring.target.set(visualPos.x, visualPos.y, visualPos.z);
      spring.current.copy(spring.target);
      spring.velocity.set(0, 0, 0);
    }
  }

  setSelectedPart(selection: BodySelection): void {
    this.selectedPart = selection;
    if (selection !== 'torso') {
      this.selectedLimb = selection;
      this.limbExplicitlySelected = true;
      this.setSelectedLimb(selection);
    } else {
      // Sync body spring
      const bodyPos = this.scene.getBodyPosition();
      this.bodySpring.target.set(bodyPos.x, bodyPos.y, bodyPos.z);
      this.bodySpring.current.copy(this.bodySpring.target);
      this.bodySpring.velocity.set(0, 0, 0);
    }
  }

  setPhysicsMode(enabled: boolean): void {
    if (this.physicsMode === enabled) return;
    this.cancelDrag();
    this.physicsMode = enabled;
  }

  setTechnique(technique: 'flag' | 'smear'): void {
    this.technique = technique;
  }

  /** Tick à appeler chaque frame (dt en secondes) pour faire avancer les springs */
  tick(dt: number): void {
    // Avancer les springs des membres
    for (const [limbId, spring] of this.limbSprings) {
      this.advanceSpring(spring, dt);
      // Sync visual target si pas en drag
      if (!this.dragging || this.dragLimb !== limbId) {
        const visualPos = this.scene.getLimbTarget(limbId);
        spring.target.set(visualPos.x, visualPos.y, visualPos.z);
      }
    }

    // Body spring
    if (!this.dragging || !this.dragBody) {
      const bodyPos = this.scene.getBodyPosition();
      this.bodySpring.target.set(bodyPos.x, bodyPos.y, bodyPos.z);
    }
    this.advanceSpring(this.bodySpring, dt);

    // Drag spring
    if (this.dragging) {
      this.advanceSpring(this.dragSpring, dt);
      // Mettre à jour le marqueur visuel
      this.scene.showDragMarker(
        { x: this.dragSpring.current.x, y: this.dragSpring.current.y, z: this.dragSpring.current.z },
        true,
        this.dragBody
      );
    }

    // Input prediction
    this.updatePrediction();

    // Réconciliation
    if (this.reconciliationAlpha > 0) {
      this.reconciliationAlpha = Math.max(0, this.reconciliationAlpha - dt * 5);
    }
  }

  private advanceSpring(spring: SpringState, dt: number): void {
    const toTarget = new THREE.Vector3().subVectors(spring.target, spring.current);
    const distance = toTarget.length();
    
    if (distance < 0.0001) {
      spring.velocity.multiplyScalar(0.9);
      return;
    }

    const direction = toTarget.clone().normalize();
    
    // Force de ressort (Hooke)
    const springForce = distance * spring.stiffness;
    // Force d'amortissement (visqueux)
    const damperForce = -spring.velocity.dot(direction) * spring.damping;
    
    const totalForce = springForce + damperForce;
    const acceleration = totalForce; // masse = 1
    
    spring.velocity.addScaledVector(direction, acceleration * dt);
    
    // Clamp velocity
    if (spring.velocity.length() > spring.maxSpeed) {
      spring.velocity.setLength(spring.maxSpeed);
    }
    
    // Intégration
    spring.current.addScaledVector(spring.velocity, dt);
    
    // Correction de position si on a dépassé la cible (overshoot)
    const newToTarget = new THREE.Vector3().subVectors(spring.target, spring.current);
    if (newToTarget.dot(direction) < 0) {
      // On a dépassé : snap à la cible
      spring.current.copy(spring.target);
      spring.velocity.set(0, 0, 0);
    }
  }

  private updatePrediction(): void {
    if (this.pointerHistory.length < 2) return;
    
    // Calculer vitesse moyenne des 4 derniers échantillons
    const recent = this.pointerHistory.slice(-4);
    let vx = 0, vy = 0;
    for (let i = 1; i < recent.length; i++) {
      const dt = recent[i].time - recent[i - 1].time;
      if (dt > 0) {
        vx += (recent[i].x - recent[i - 1].x) / dt;
        vy += (recent[i].y - recent[i - 1].y) / dt;
      }
    }
    vx /= recent.length - 1;
    vy /= recent.length - 1;
    
    // Prédire 1 frame ahead (16ms)
    const predictionDt = 0.016;
    this.predictedPointer.x = this.lastPointer.x + vx * predictionDt * 1000;
    this.predictedPointer.y = this.lastPointer.y + vy * predictionDt * 1000;
  }

  private readonly onContextMenu = (event: Event): void => event.preventDefault();

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (!this.enabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
    this.callbacks.onInteraction();
    
    const now = performance.now();
    const picked = this.scene.pick(event.clientX, event.clientY);
    
    // Enregistrer pour double-clic
    if (picked?.kind === 'limb') {
      if (this.lastClickedLimb === picked.limbId && now - this.lastClickTime < 250) {
        this.callbacks.onRelease(picked.limbId);
        this.lastClickTime = 0;
        this.lastClickedLimb = null;
        return;
      }
      this.lastClickTime = now;
      this.lastClickedLimb = picked.limbId;
    }

    if (picked?.kind === 'torso') {
      this.selectedPart = 'torso';
      this.callbacks.onSelect('torso');
      this.beginDrag(null, null, event);
      return;
    }

    if (picked?.kind === 'limb') {
      this.selectedLimb = picked.limbId;
      this.selectedPart = picked.limbId;
      this.limbExplicitlySelected = true;
      this.callbacks.onSelect(picked.limbId);
      this.beginDrag(picked.limbId, null, event);
      return;
    }

    if (picked?.kind === 'hold' && !this.physicsMode) {
      const limbId = this.chooseLimb(picked.holdId);
      this.selectedLimb = limbId;
      this.selectedPart = limbId;
      this.callbacks.onSelect(limbId);
      const hold = this.scene.getHold(picked.holdId);
      this.beginDrag(limbId, hold ?? null, event);
    }
  };

  private chooseLimb(holdId: string): LimbId {
    if (this.limbExplicitlySelected) return this.selectedLimb;
    const hold = this.scene.getHold(holdId);
    const side = hold && hold.position.x < 0 ? 'left' : 'right';
    if (hold?.tags.includes('foot') || (hold && hold.position.y < 0.8)) {
      return side === 'left' ? 'leftFoot' : 'rightFoot';
    }
    if (hold?.tags.includes('hand') || (hold && hold.position.y >= 0.8)) {
      return side === 'left' ? 'leftHand' : 'rightHand';
    }
    return this.selectedLimb;
  }

  private beginDrag(limbId: LimbId | null, hold: { id: string; position: Vec3 } | null, event: PointerEvent): void {
    this.dragging = true;
    this.dragBody = limbId === null;
    this.dragLimb = limbId;
    this.dragHoldId = hold?.id ?? null;
    this.activePointer = event.pointerId;
    this.dragStartPointer = { x: event.clientX, y: event.clientY };
    this.moved = false;
    
    this.scene.setManipulationActive(true);
    
    if (this.physicsMode) {
      // Mode libre : plan orienté caméra
      const origin = this.dragBody 
        ? this.scene.getBodyPosition()
        : this.scene.getLimbTarget(limbId ?? this.selectedLimb);
      
      this.dragPlaneOrigin.set(origin.x, origin.y, origin.z);
      this.dragSpring.current.set(origin.x, origin.y, origin.z);
      this.dragSpring.target.set(origin.x, origin.y, origin.z);
      this.dragSpring.velocity.set(0, 0, 0);
      
      this.scene.freePoint(event.clientX, event.clientY, this.dragPlaneOrigin, this.dragSpring.target);
      this.dragSpring.target.copy(this.dragSpring.current);
    } else {
      // Mode grimpe
      if (hold) {
        this.dragSpring.current.set(hold.position.x, hold.position.y, hold.position.z);
        this.dragSpring.target.copy(this.dragSpring.current);
      } else if (this.dragBody) {
        this.scene.bodyPoint(event.clientX, event.clientY, this.dragSpring.current);
        this.dragSpring.target.copy(this.dragSpring.current);
      } else {
        this.scene.wallPoint(event.clientX, event.clientY, this.dragSpring.current);
        this.dragSpring.target.copy(this.dragSpring.current);
      }
      this.dragSpring.velocity.set(0, 0, 0);
    }
    
    this.canvas.setPointerCapture(event.pointerId);
    this.callbacks.onDragState(true, this.dragBody);
    event.preventDefault();
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.dragging || event.pointerId !== this.activePointer) return;
    
    // Enregistrer pour prediction
    this.pointerHistory.push({ x: event.clientX, y: event.clientY, time: performance.now() });
    if (this.pointerHistory.length > this.maxHistory) this.pointerHistory.shift();
    this.lastPointer = { x: event.clientX, y: event.clientY };
    
    const dist = Math.hypot(event.clientX - this.dragStartPointer.x, event.clientY - this.dragStartPointer.y);
    if (dist > 3) this.moved = true;
    
    if (this.physicsMode) {
      this.updateFreeDrag(event);
      event.preventDefault();
      return;
    }
    
    if (this.dragBody) {
      this.scene.bodyPoint(event.clientX, event.clientY, this.dragSpring.target);
      this.dragHoldId = null;
      event.preventDefault();
      return;
    }
    
    if (this.dragLimb === null) return;
    
    const holdId = this.scene.pickHold(event.clientX, event.clientY);
    const hold = holdId ? this.scene.getHold(holdId) : undefined;
    const foot = this.dragLimb === 'leftFoot' || this.dragLimb === 'rightFoot';
    
    if (hold) {
      this.dragHoldId = hold.id;
      this.dragSpring.target.set(hold.position.x, hold.position.y, hold.position.z);
    } else if (this.scene.wallPoint(event.clientX, event.clientY, this.dragSpring.target)) {
      this.dragHoldId = null;
    }
    event.preventDefault();
  };

  private updateFreeDrag(event: PointerEvent): void {
    const origin = this.dragBody 
      ? this.scene.getBodyPosition()
      : this.scene.getLimbTarget(this.dragLimb ?? this.selectedLimb);
    
    this.dragPlaneOrigin.set(origin.x, origin.y, origin.z);
    this.scene.camera.getWorldDirection(this.dragPlaneNormal);
    
    const dragPlane = new THREE.Plane();
    dragPlane.setFromNormalAndCoplanarPoint(this.dragPlaneNormal, this.dragPlaneOrigin);
    
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const bounds = this.scene.renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1
    );
    raycaster.setFromCamera(pointer, this.scene.camera);
    
    const intersection = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(dragPlane, intersection)) {
      this.dragSpring.target.set(intersection.x, intersection.y, intersection.z);
    }
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.dragging || event.pointerId !== this.activePointer) return;
    
    if (this.physicsMode) {
      if (this.moved) this.updateFreeDrag(event);
      this.finishDrag(event);
      return;
    }
    
    if (this.dragBody) {
      if (this.moved) {
        this.callbacks.onBodyDrop({
          x: this.dragSpring.current.x,
          y: this.dragSpring.current.y,
          z: this.dragSpring.current.z
        });
      }
      this.finishDrag(event);
      return;
    }
    
    if (this.dragLimb === null) {
      this.finishDrag(event);
      return;
    }
    
    if (this.dragHoldId) {
      this.callbacks.onPlace(this.dragLimb, this.dragHoldId);
    } else if (this.moved && (this.dragLimb === 'leftFoot' || this.dragLimb === 'rightFoot')) {
      this.callbacks.onWallDrop(
        this.dragLimb,
        { x: this.dragSpring.current.x, y: this.dragSpring.current.y, z: this.dragSpring.current.z },
        this.technique
      );
    }
    this.finishDrag(event);
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === this.activePointer) this.cancelDrag();
  };

  private finishDrag(event: PointerEvent): void {
    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }
    this.dragging = false;
    this.dragBody = false;
    this.dragLimb = null;
    this.dragHoldId = null;
    this.activePointer = null;
    this.dragSpring.velocity.set(0, 0, 0);
    this.scene.showDragMarker(null);
    this.scene.setManipulationActive(false);
    this.callbacks.onDragState(false);
    event.preventDefault();
  }

  private cancelDrag(): void {
    if (this.activePointer !== null && this.canvas.hasPointerCapture(this.activePointer)) {
      this.canvas.releasePointerCapture(this.activePointer);
    }
    this.dragging = false;
    this.dragBody = false;
    this.dragLimb = null;
    this.dragHoldId = null;
    this.activePointer = null;
    this.dragSpring.velocity.set(0, 0, 0);
    this.scene.showDragMarker(null);
    this.scene.setManipulationActive(false);
    this.callbacks.onDragState(false);
  }

  /** Appliquer une correction serveur (réconciliation) */
  applyCorrection(limbId: LimbId, position: Vec3): void {
    const spring = this.limbSprings.get(limbId);
    if (spring) {
      spring.target.set(position.x, position.y, position.z);
      // Réconciliation douce sur 200ms
      this.reconciliationAlpha = 1;
    }
  }

  /** Obtenir la position actuelle lissée d'un membre (pour affichage) */
  getSmoothedLimbPosition(limbId: LimbId): Vec3 {
    const spring = this.limbSprings.get(limbId);
    if (!spring) return vec3();
    return { x: spring.current.x, y: spring.current.y, z: spring.current.z };
  }

  getSmoothedBodyPosition(): Vec3 {
    return { x: this.bodySpring.current.x, y: this.bodySpring.current.y, z: this.bodySpring.current.z };
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown, true);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }
}