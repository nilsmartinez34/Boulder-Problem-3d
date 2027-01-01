import type { BodySelection, LimbId, Vec3 } from '../domain/types';
import { addVec3, copyVec3, subVec3, vec3 } from '../core/math';
import type { BoulderScene } from './scene';

export interface InputCallbacks {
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

export class ClimbingInput {
  selectedLimb: LimbId = 'leftHand';
  selectedPart: BodySelection = 'leftHand';
  technique: 'flag' | 'smear' = 'flag';
  private enabled = true;
  private physicsMode = false;
  private dragging = false;
  private dragBody = false;
  private dragLimb: LimbId | null = null;
  private dragHoldId: string | null = null;
  private dragPoint = vec3();
  private dragPlaneOrigin = vec3();
  private dragStartPoint = vec3();
  private activePointer: number | null = null;
  private startX = 0;
  private startY = 0;
  private moved = false;
  private limbExplicitlySelected = false;
  private lastClickTime = 0;
  private lastClickedLimb: LimbId | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly scene: BoulderScene,
    private readonly callbacks: InputCallbacks,
  ) {
    canvas.addEventListener('pointerdown', this.onPointerDown, { capture: true });
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.cancelDrag();
  }

  setSelectedLimb(limbId: LimbId): void {
    this.selectedLimb = limbId;
    this.selectedPart = limbId;
    this.limbExplicitlySelected = true;
  }

  setSelectedPart(selection: BodySelection): void {
    this.selectedPart = selection;
    if (selection !== 'torso') {
      this.selectedLimb = selection;
      this.limbExplicitlySelected = true;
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

  private readonly onContextMenu = (event: Event): void => event.preventDefault();

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (!this.enabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
    this.callbacks.onInteraction();
    const now = performance.now();
    const picked = this.scene.pick(event.clientX, event.clientY);
    if (picked?.kind === 'torso') {
      this.selectedPart = 'torso';
      this.callbacks.onSelect('torso');
      this.beginDrag(null, null, event);
      return;
    }
    if (picked?.kind === 'limb') {
      // Détecter le double-clic sur un membre
      if (this.lastClickedLimb === picked.limbId && now - this.lastClickTime < 300) {
        this.callbacks.onRelease(picked.limbId);
        this.lastClickTime = 0;
        this.lastClickedLimb = null;
        return;
      }
      this.lastClickTime = now;
      this.lastClickedLimb = picked.limbId;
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
    this.startX = event.clientX;
    this.startY = event.clientY;
    this.moved = false;
    this.scene.setManipulationActive(true);
    if (this.physicsMode) {
      const origin = this.dragBody && limbId === null
        ? this.scene.getBodyPosition()
        : this.scene.getLimbTarget(limbId ?? this.selectedLimb);
      this.dragPlaneOrigin = copyVec3(origin);
      this.dragPoint = copyVec3(origin);
      this.dragStartPoint = copyVec3(origin);
      this.scene.freePoint(event.clientX, event.clientY, this.dragPlaneOrigin, this.dragStartPoint);
      this.scene.showDragMarker(this.dragPoint, true, this.dragBody);
    } else {
      if (hold) this.dragPoint = copyVec3(hold.position);
      else if (this.dragBody) this.scene.bodyPoint(event.clientX, event.clientY, this.dragPoint);
      else this.scene.wallPoint(event.clientX, event.clientY, this.dragPoint);
      this.scene.showDragMarker(this.dragPoint, true, this.dragBody);
    }
    this.canvas.setPointerCapture(event.pointerId);
    this.callbacks.onDragState(true, this.dragBody);
    event.preventDefault();
  }

  private updateFreeDrag(event: PointerEvent): void {
    if (this.dragBody) {
      if (this.scene.freePoint(event.clientX, event.clientY, this.dragPlaneOrigin, this.dragPoint)) {
        const desired = addVec3(this.dragPlaneOrigin, subVec3(this.dragPoint, this.dragStartPoint));
        const actual = this.callbacks.onFreeBodyMove(desired);
        this.dragPoint = copyVec3(actual);
        this.scene.showDragMarker(actual, true, true);
      }
      return;
    }
    if (this.dragLimb === null) return;
    if (this.scene.freePoint(event.clientX, event.clientY, this.dragPlaneOrigin, this.dragPoint)) {
      const desired = addVec3(this.dragPlaneOrigin, subVec3(this.dragPoint, this.dragStartPoint));
      const actual = this.callbacks.onFreeLimbMove(this.dragLimb, desired);
      this.dragPoint = copyVec3(actual);
      this.scene.showDragMarker(actual, true);
    }
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.dragging || event.pointerId !== this.activePointer) return;
    if (Math.hypot(event.clientX - this.startX, event.clientY - this.startY) > 4) this.moved = true;
    if (this.physicsMode) {
      this.updateFreeDrag(event);
      event.preventDefault();
      return;
    }
    if (this.dragBody) {
      if (this.scene.bodyPoint(event.clientX, event.clientY, this.dragPoint)) {
        this.dragHoldId = null;
        this.scene.showDragMarker(this.dragPoint, true, true);
      }
      event.preventDefault();
      return;
    }
    if (this.dragLimb === null) return;
    const holdId = this.scene.pickHold(event.clientX, event.clientY);
    const hold = holdId ? this.scene.getHold(holdId) : undefined;
    const foot = this.dragLimb === 'leftFoot' || this.dragLimb === 'rightFoot';
    if (hold) {
      this.dragHoldId = hold.id;
      this.dragPoint = copyVec3(hold.position);
      this.scene.showDragMarker(this.dragPoint, true);
    } else if (this.scene.wallPoint(event.clientX, event.clientY, this.dragPoint)) {
      this.dragHoldId = null;
      this.scene.showDragMarker(this.dragPoint, foot);
    }
    event.preventDefault();
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.dragging || event.pointerId !== this.activePointer) return;
    if (this.physicsMode) {
      if (this.moved) this.updateFreeDrag(event);
      this.finishDrag(event);
      return;
    }
    if (this.dragBody) {
      if (this.moved) this.callbacks.onBodyDrop(copyVec3(this.dragPoint));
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
      this.callbacks.onWallDrop(this.dragLimb, copyVec3(this.dragPoint), this.technique);
    }
    this.finishDrag(event);
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === this.activePointer) this.cancelDrag();
  };

  private finishDrag(event: PointerEvent): void {
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    this.dragging = false;
    this.dragBody = false;
    this.dragLimb = null;
    this.dragHoldId = null;
    this.activePointer = null;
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
    this.scene.showDragMarker(null);
    this.scene.setManipulationActive(false);
    this.callbacks.onDragState(false);
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown, true);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }
}
