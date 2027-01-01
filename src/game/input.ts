import type { BodySelection, LimbId, Vec3 } from '../domain/types';
import { addVec3, copyVec3, subVec3, vec3 } from '../core/math';
import type { BoulderScene } from './scene';

/**
 * Callbacks appelés par ClimbingInput pour notifier les actions utilisateur.
 * Implémentés par GameController pour connecter l'input à la physique/état.
 */
export interface InputCallbacks {
  /** Membre ou torse sélectionné (pour surlignage rig) */
  onSelect: (selection: BodySelection) => void;
  /** Placement d'un membre sur une prise */
  onPlace: (limbId: LimbId, holdId: string) => void;
  /** Relâchement d'un membre (retour à home) */
  onRelease: (limbId: LimbId) => void;
  /** Drag pied sur le mur (flag/smear) sans prise */
  onWallDrop: (limbId: LimbId, point: Vec3, technique: 'flag' | 'smear') => void;
  /** Drag du buste (CoM) */
  onBodyDrop: (point: Vec3) => void;
  /** Drag membre en mode libre (test physique) - retourne position clampée */
  onFreeLimbMove: (limbId: LimbId, point: Vec3) => Vec3;
  /** Drag buste en mode libre - retourne position clampée */
  onFreeBodyMove: (point: Vec3) => Vec3;
  /** Toute interaction pointeur (pour reset timers, etc.) */
  onInteraction: () => void;
  /** Début/fin de drag (pour UI, désactivation OrbitControls) */
  onDragState: (active: boolean, body?: boolean) => void;
}

/**
 * Gestionnaire d'entrée unifié (souris + tactile + stylet) via Pointer Events.
 * Gère : sélection (clic), drag (glisser-déposer), double-clic relâchement,
 * modes : Grimpe (physique), Test Physique (libre), Lecture, Route Setter.
 * Utilise BoulderScene pour raycast (pick, wallPoint, bodyPoint, freePoint)
 * et affichage marqueurs de drag.
 *
 * États de drag :
 * - dragBody=true : déplacement du CoM (plan bodyPlane Z=-comZ)
 * - dragBody=false + dragLimb : déplacement membre vers prise ou point mur
 * - physicsMode=true : drag sur plan orienté caméra (freePoint), delta appliqué
 *
 * @module game/input
 */
export class ClimbingInput {
  /** Membre actuellement sélectionné par défaut (pour boutons HUD) */
  selectedLimb: LimbId = 'leftHand';
  /** Partie sélectionnée (membre ou torse) */
  selectedPart: BodySelection = 'leftHand';
  /** Technique active pour les pieds (flag/smear) */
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

  /**
   * @param canvas Canvas Three.js (renderer.domElement)
   * @param scene Instance BoulderScene pour raycast et marqueurs
   * @param callbacks Callbacks vers GameController
   */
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

  /** Active/désactive l'écoute des événements. Annule tout drag en cours si désactivé. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.cancelDrag();
  }

  /** Définit le membre sélectionné via bouton HUD (marque comme explicite). */
  setSelectedLimb(limbId: LimbId): void {
    this.selectedLimb = limbId;
    this.selectedPart = limbId;
    this.limbExplicitlySelected = true;
  }

  /** Définit la partie sélectionnée (membre ou torse). Si membre, marque comme explicite. */
  setSelectedPart(selection: BodySelection): void {
    this.selectedPart = selection;
    if (selection !== 'torso') {
      this.selectedLimb = selection;
      this.limbExplicitlySelected = true;
    }
  }

  /** Active/désactive le mode Test Physique. Annule tout drag. */
  setPhysicsMode(enabled: boolean): void {
    if (this.physicsMode === enabled) return;
    this.cancelDrag();
    this.physicsMode = enabled;
  }

  /** Définit la technique pied active (flag/smear). */
  setTechnique(technique: 'flag' | 'smear'): void {
    this.technique = technique;
  }

  /** Empêche le menu contextuel (clic droit) sur le canvas. */
  private readonly onContextMenu = (event: Event): void => event.preventDefault();

  /**
   * Pointer down : détermine la cible (torso, limb, hold, rien) et initie le drag.
   * - Torso : sélectionne torso, dragBody=true
   * - Limb : sélectionne limb, double-clic = relâchement, dragLimb=limb
   * - Hold (mode grimpe) : choisit limb approprié (chooseLimb), drag vers hold
   * Capture le pointeur, active manipulation (désactive OrbitControls).
   */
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
      // Double-clic sur un membre = relâchement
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

  /**
   * Choisit le membre approprié pour une prise si non sélectionné explicitement.
   * Logique : côté (x<0 = gauche), tags foot/hand, hauteur (y<0.8 = pied).
   * @returns LimbId choisi
   */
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

  /**
   * Initialise un drag (membre, buste, ou vers prise).
   * Mode physique : plan orienté caméra (freePoint), origine = position actuelle.
   * Mode grimpe : wallPoint/bodyPoint ou position de la prise.
   * Affiche dragMarker, capture pointeur, notifie onDragState.
   */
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

  /**
   * Met à jour le drag en mode libre (physicsMode).
   * Calcule delta depuis dragStartPoint sur le plan caméra, appelle callback
   * (onFreeBodyMove/onFreeLimbMove) qui clamp à la portée, met à jour dragMarker.
   */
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

  /**
   * Pointer move : met à jour dragMarker selon mode.
   * - Physique : updateFreeDrag (delta sur plan caméra)
   * - Grimpe + body : bodyPoint (plan CoM)
   * - Grimpe + limb : pickHold (prise) ou wallPoint (mur), valide = pied sur mur
   * Seuil moved > 4px pour éviter clics accidentels.
   */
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

  /**
   * Pointer up : finalise l'action selon ce qui a été dragué.
   * - Physique : si moved, updateFreeDrag final, puis finishDrag
   * - Grimpe + body : si moved, onBodyDrop(position), finishDrag
   * - Grimpe + limb : si sur prise -> onPlace, sinon si moved + pied -> onWallDrop(flag/smear), finishDrag
   * Libère capture pointeur, masque dragMarker, réactive OrbitControls.
   */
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

  /** Pointer cancel (sortie écran, appel système) : annule le drag en cours. */
  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === this.activePointer) this.cancelDrag();
  };

  /** Nettoyage fin de drag : releasePointerCapture, reset état, callbacks. */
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

  /** Annulation forcée (désactivation, escape, etc.) : même nettoyage que finishDrag sans événement. */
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

  /** Supprime tous les event listeners (cleanup à la destruction). */
  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown, true);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }
}
