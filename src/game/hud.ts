import type { BodySelection, BoulderDefinition, BlockStyle, ForceDirection, GameMode, LimbId, PhysicsFrame, ValidationReport } from '../domain/types';

/**
 * Callbacks vers GameController pour actions HUD.
 */
export interface HudCallbacks {
  onLimbSelect: (limbId: LimbId) => void;
  onTorsoSelect: () => void;
  onPhysicsMode: () => void;
  onTechnique: (technique: 'flag' | 'smear' | 'dropKnee' | 'hipRotation' | 'match') => void;
  onForce: (force: ForceDirection) => void;
  onReadMode: () => void;
  onRouteSetter: () => void;
  onReset: () => void;
  onCheckpoint: () => void;
  onRestoreCheckpoint: () => void;
  onStyleChange: (style: BlockStyle) => void;
  onModeChange: (mode: GameMode) => void;
  onFallReset: () => void;
}

/** Récupère un élément DOM par ID (throw si absent). */
function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément HTML introuvable : ${id}`);
  return element as T;
}

/** Formate secondes en MM:SS. */
function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
}

const limbLabels: Record<LimbId, string> = {
  leftHand: 'Main G',
  rightHand: 'Main D',
  leftFoot: 'Pied G',
  rightFoot: 'Pied D',
};

/**
 * HUD (Heads-Up Display) : panneau commandes, barres énergie/glissade, lecture zip,
 * sélection membres, techniques, forces, modes, toasts, overlay chute.
 * Bind les boutons DOM vers callbacks GameController.
 * Met à jour l'affichage chaque frame via `update()`.
 *
 * @module game/hud
 */
export class Hud {
  private readonly panel = byId<HTMLElement>('hud-panel');
  private readonly panelToggle = byId<HTMLButtonElement>('hud-toggle');
  private readonly energyValue = byId<HTMLOutputElement>('energy-value');
  private readonly energyBar = byId<HTMLDivElement>('energy-bar');
  private readonly slipValue = byId<HTMLOutputElement>('slip-value');
  private readonly slipBar = byId<HTMLDivElement>('slip-bar');
  private readonly zipReadout = byId<HTMLDivElement>('zip-readout');
  private readonly vignette = byId<HTMLDivElement>('vignette');
  private readonly blockName = byId<HTMLSpanElement>('block-name');
  private readonly readTitle = byId<HTMLHeadingElement>('read-title');
  private readonly readDescription = byId<HTMLParagraphElement>('read-description');
  private readonly validationSummary = byId<HTMLDivElement>('validation-summary');
  private readonly attemptValue = byId<HTMLElement>('attempt-value');
  private readonly timerValue = byId<HTMLElement>('timer-value');
  private readonly dragState = byId<HTMLSpanElement>('drag-state');
  private readonly toastElement = byId<HTMLDivElement>('toast');
  private readonly fallOverlay = byId<HTMLDivElement>('fall-overlay');
  private readonly fallTitle = byId<HTMLSpanElement>('fall-title');
  private readonly fallMessage = byId<HTMLParagraphElement>('fall-message');
  private readonly readButton = byId<HTMLButtonElement>('read-mode');
  private readonly physicsButton = byId<HTMLButtonElement>('physics-mode');
  private readonly freeModeButton = byId<HTMLButtonElement>('free-mode');
  private readonly routeButton = byId<HTMLButtonElement>('route-setter-toggle');
  private readonly torsoButton = byId<HTMLButtonElement>('torso-select');
  private readonly physicsHelp = byId<HTMLDivElement>('physics-help');
  private readonly helpInstructions = byId<HTMLSpanElement>('help-instructions');
  private readonly styleSelect = document.getElementById('block-style') as HTMLSelectElement | null;
  private readonly modeSelect = document.getElementById('game-mode') as HTMLSelectElement | null;
  private readonly bestTimeElement = byId<HTMLDivElement>('best-time');
  private readonly limbButtons: HTMLButtonElement[];
  private readonly techniqueButtons: HTMLButtonElement[];
  private readonly forceButtons: HTMLButtonElement[];
  private toastTimeout: number | undefined;
  private physicsMode = false;

  /**
   * @param callbacks Implémentation des callbacks par GameController
   */
  constructor(callbacks: HudCallbacks) {
    this.panelToggle.addEventListener('click', () => {
      this.setPanelHidden(!this.panel.classList.contains('hidden'));
    });
    this.limbButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-limb]'));
    this.techniqueButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-technique]'));
    this.forceButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-force]'));
    this.limbButtons.forEach((button) => {
      button.addEventListener('click', () => callbacks.onLimbSelect(button.dataset.limb as LimbId));
    });
    this.torsoButton.addEventListener('click', callbacks.onTorsoSelect);
    this.physicsButton.addEventListener('click', callbacks.onPhysicsMode);
    this.freeModeButton.addEventListener('click', () => callbacks.onModeChange('free'));
    this.techniqueButtons.forEach((button) => {
      button.addEventListener('click', () => callbacks.onTechnique(button.dataset.technique as 'flag' | 'smear' | 'dropKnee' | 'hipRotation' | 'match'));
    });
    this.forceButtons.forEach((button) => {
      button.addEventListener('click', () => callbacks.onForce(button.dataset.force as ForceDirection));
    });
    this.readButton.addEventListener('click', callbacks.onReadMode);
    this.routeButton.addEventListener('click', callbacks.onRouteSetter);
    byId<HTMLButtonElement>('reset').addEventListener('click', callbacks.onReset);
    byId<HTMLButtonElement>('fall-reset').addEventListener('click', callbacks.onFallReset);
    byId<HTMLButtonElement>('checkpoint').addEventListener('click', callbacks.onCheckpoint);
    byId<HTMLButtonElement>('restore-checkpoint').addEventListener('click', callbacks.onRestoreCheckpoint);
    this.styleSelect?.addEventListener('change', () => callbacks.onStyleChange(this.styleSelect!.value as BlockStyle));
    this.modeSelect?.addEventListener('change', () => callbacks.onModeChange(this.modeSelect!.value as GameMode));
  }

  /** Masque/affiche le panneau HUD (toggle). Met à jour aria pour accessibilité. */
  private setPanelHidden(hidden: boolean): void {
    this.panel.classList.toggle('hidden', hidden);
    this.panelToggle.classList.toggle('is-hidden', hidden);
    this.panelToggle.setAttribute('aria-expanded', String(!hidden));
    this.panelToggle.setAttribute('aria-label', hidden ? 'Afficher les commandes' : 'Masquer les commandes');
    this.panelToggle.textContent = hidden ? 'Commandes' : 'Masquer';
  }

  /** Synchronise l'HUD avec le bloc courant (style, mode, nom, description lecture). */
  syncBlock(block: BoulderDefinition): void {
    if (this.styleSelect) this.styleSelect.value = block.style;
    if (this.modeSelect) this.modeSelect.value = block.mode;
    this.freeModeButton.classList.toggle('accent', block.mode === 'free');
    this.freeModeButton.setAttribute('aria-pressed', String(block.mode === 'free'));
    this.blockName.textContent = block.name;
    this.readTitle.textContent = block.name;
    this.readDescription.textContent = block.style === 'spray'
      ? 'Spraywall : un mur de test aux prises colorées pour valider le rendu 3D et le gameplay.'
      : block.style === 'psycho'
        ? 'Traversée longue : gestionez la pompe, les repos et le plouf au-dessus de l’eau.'
        : 'Orbite et zoomez pour analyser les appuis. Les flèches indiquent la traction optimale.';
  }

  /**
   * Met à jour l'affichage chaque frame.
   * Barres énergie (couleur corail si <25), glissade, texte zip (contexte: falling/slip/resting/stable),
   * vignette (active si slipRisk>0.55), timer, essai, sélection membre/buste.
   */
  update(frame: PhysicsFrame, block: BoulderDefinition, selectedPart: BodySelection, attempt: number, elapsed: number): void {
    const energy = Math.round(frame.energy);
    const slip = Math.round(frame.slipProgress * 100);
    this.energyValue.textContent = String(energy);
    this.energyValue.style.color = energy < 25 ? 'var(--coral)' : 'var(--mint)';
    this.energyBar.style.width = `${frame.energy}%`;
    this.slipValue.textContent = `${slip}%`;
    this.slipBar.style.width = `${frame.slipProgress * 100}%`;
    this.zipReadout.classList.toggle('danger', frame.slipProgress > 0 || frame.falling);
    if (frame.falling) this.zipReadout.textContent = block.style === 'psycho' ? 'Plouf — retour au départ.' : 'Chute — réessayez.';
    else if (frame.slipProgress > 0) this.zipReadout.textContent = `Rattrapage : ${frame.zipWindow.toFixed(1)} s — drapeau, bassin ou pied !`;
    else if (frame.resting) this.zipReadout.textContent = 'Repos actif — bras déchargés.';
    else if (frame.supportDistance < 0) this.zipReadout.textContent = 'CoM hors de l’enveloppe des appuis.';
    else this.zipReadout.textContent = 'Appuis stables.';
    this.vignette.classList.toggle('active', frame.slipRisk > 0.55 || frame.falling);
    this.blockName.textContent = block.name;
    this.attemptValue.textContent = String(attempt);
    this.timerValue.textContent = formatTime(elapsed);
    this.limbButtons.forEach((button) => {
      button.classList.toggle('selected', button.dataset.limb === selectedPart);
    });
    this.torsoButton.classList.toggle('selected', selectedPart === 'torso');
  }

  /** Active/désactive mode Test Physique : bascule UI, boutons, instructions aide. */
  setPhysicsMode(enabled: boolean): void {
    if (this.physicsMode === enabled) return;
    this.physicsMode = enabled;
    this.panel.classList.toggle('physics-mode', enabled);
    this.physicsButton.textContent = enabled ? '▶ Grimpe' : '⚙ Test physique';
    this.physicsButton.classList.toggle('accent', enabled);
    this.physicsHelp.classList.toggle('hidden', !enabled);
    this.readButton.classList.toggle('hidden', enabled);
    this.helpInstructions.textContent = enabled
      ? 'Glissez un membre ou le buste pour poser le bonhomme · glissez le fond pour orbiter'
      : 'Glissez un membre pour le placer · glissez le buste pour vous déplacer · glissez le fond pour orbiter';
    this.setDragState(false);
  }

  /** Active/désactive mode Lecture (bouton toggle). */
  setReadMode(enabled: boolean): void {
    this.readButton.textContent = enabled ? '▶ Grimper' : '◎ Lecture';
    this.readButton.classList.toggle('accent', enabled);
  }

  /** Ouvre/ferme Route Setter (bouton toggle). */
  setRouteSetterOpen(open: boolean): void {
    this.routeButton.textContent = open ? '▶ Fermer l’atelier' : '⚒ Route setter';
    this.routeButton.classList.toggle('accent', open);
  }

  /** Met à jour le texte d'état du drag (membre/buste/rien). */
  setDragState(active: boolean, limbId?: LimbId, body = false): void {
    if (active && body) this.dragState.textContent = 'Drag : buste — relâcher pour déplacer';
    else if (active && limbId) this.dragState.textContent = `Drag : ${limbLabels[limbId]}`;
    else this.dragState.textContent = this.physicsMode
      ? 'Sélectionnez un membre ou le buste'
      : 'Sélectionnez un membre ou glissez le buste';
  }

  /** Surligne le bouton technique active (flag/smear). */
  setTechniqueActive(technique: 'flag' | 'smear'): void {
    this.techniqueButtons.forEach((button) => {
      button.classList.toggle('active', button.dataset.technique === technique);
    });
  }

  /** Affiche un toast temporaire (2.8s). */
  toast(message: string): void {
    this.toastElement.textContent = message;
    this.toastElement.classList.add('visible');
    if (this.toastTimeout !== undefined) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => this.toastElement.classList.remove('visible'), 2800);
  }

  /** Affiche le meilleur temps local (MM:SS ou —). */
  setBestTime(seconds: number | null): void {
    this.bestTimeElement.textContent = seconds === null ? 'Meilleur temps local : —' : `Meilleur temps local : ${formatTime(seconds)}`;
  }

  /** Affiche résumé validation (score, erreurs, couleur mint/coral). */
  showValidation(report: ValidationReport): void {
    this.validationSummary.textContent = report.ok
      ? `Bloc validé · score ${report.score}/100 · ${report.stats.connectedHolds} prises connectées`
      : `Bloc à corriger · ${report.issues.filter((issue) => issue.severity === 'error').length} erreur(s)`;
    this.validationSummary.style.color = report.ok ? 'var(--mint)' : 'var(--coral)';
  }

  /** Affiche l'overlay de chute (psycho = PLOUF, comp = ZIP). */
  showFall(psycho: boolean): void {
    this.fallTitle.textContent = psycho ? 'PLOUF' : 'ZIP !';
    this.fallMessage.textContent = psycho ? 'La traversée s’arrête dans l’eau. Préparez une nouvelle tentative.' : 'Le zip a dépassé sa fenêtre de rattrapage.';
    this.fallOverlay.classList.remove('hidden');
  }

  /** Masque l'overlay de chute. */
  hideFall(): void {
    this.fallOverlay.classList.add('hidden');
  }
}
