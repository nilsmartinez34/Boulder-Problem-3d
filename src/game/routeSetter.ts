import type { BoulderDefinition, HoldDefinition, ValidationReport, Vec3, VolumeDefinition } from '../domain/types';
import { exportBlock, readBlockFile, saveBlockLocal } from './storage';

/**
 * Callbacks requis par RouteSetterController pour communiquer avec GameController.
 * - getBlock : lecture bloc courant
 * - onChange : notification modification (maj scène)
 * - onReplace : remplacement complet (import)
 * - onValidate : demande validation worker
 * - onMessage : affichage toast/message utilisateur
 * - onClose : fermeture panneau
 */
export interface RouteSetterCallbacks {
  getBlock: () => BoulderDefinition;
  onChange: (block: BoulderDefinition) => void;
  onReplace: (block: BoulderDefinition) => void;
  onValidate: (block: BoulderDefinition) => void;
  onMessage: (message: string) => void;
  onClose: () => void;
}

/** Récupère un élément DOM par ID (throw si absent). */
function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément HTML introuvable : ${id}`);
  return element as T;
}

/**
 * Contrôleur du Route Setter (panneau d'édition des prises/volumes).
 * UI : liste sélectionnable, éditeur prise (type, label, TRS, physique, tags),
 * éditeur volume (kind, TRS), rapport validation, boutons add/delete/save/export/import.
 * Mutate directement le bloc via callbacks.getBlock() et notifie via onChange.
 *
 * @module game/routeSetter
 */
export class RouteSetterController {
  private readonly panel = byId<HTMLElement>('route-panel');
  private readonly list = byId<HTMLSelectElement>('editable-list');
  private readonly holdEditor = byId<HTMLDivElement>('hold-editor');
  private readonly volumeEditor = byId<HTMLDivElement>('volume-editor');
  private readonly report = byId<HTMLPreElement>('validation-report');
  private selectedKind: 'hold' | 'volume' = 'hold';
  private selectedId: string | null = null;

  /**
   * @param callbacks Implémentation des callbacks par GameController
   */
  constructor(private readonly callbacks: RouteSetterCallbacks) {
    byId<HTMLButtonElement>('route-close').addEventListener('click', callbacks.onClose);
    byId<HTMLButtonElement>('add-hold').addEventListener('click', () => this.addHold());
    byId<HTMLButtonElement>('add-volume').addEventListener('click', () => this.addVolume());
    byId<HTMLButtonElement>('delete-element').addEventListener('click', () => this.deleteSelected());
    byId<HTMLButtonElement>('validate-block').addEventListener('click', () => callbacks.onValidate(callbacks.getBlock()));
    byId<HTMLButtonElement>('save-block').addEventListener('click', () => {
      callbacks.onValidate(callbacks.getBlock());
      saveBlockLocal(callbacks.getBlock());
      callbacks.onMessage('Bloc sauvegardé localement.');
    });
    byId<HTMLButtonElement>('export-block').addEventListener('click', () => {
      callbacks.onValidate(callbacks.getBlock());
      exportBlock(callbacks.getBlock());
    });
    this.list.addEventListener('change', () => this.selectValue(this.list.value));
    byId<HTMLInputElement>('import-block').addEventListener('change', (event) => void this.importFile(event));
    this.bindFields();
  }

  /** Ouvre le panneau (retire classe 'hidden') et rafraîchit la liste. */
  open(): void {
    this.panel.classList.remove('hidden');
    this.refresh();
  }

  /** Ferme le panneau (ajoute classe 'hidden'). */
  close(): void {
    this.panel.classList.add('hidden');
  }

  /** Retourne true si le panneau est visible. */
  isOpen(): boolean {
    return !this.panel.classList.contains('hidden');
  }

  /**
   * Affiche le rapport de validation dans l'élément <pre>.
   * Format : statut global, score, départ/top, stats, puis liste issues.
   */
  showReport(report: ValidationReport): void {
    const lines = [
      `${report.ok ? '✓ BLOC FAISABLE' : '✕ BLOC À CORRIGER'} — score ${report.score}/100`,
      `Départ : ${report.stats.startValid ? 'valide' : 'invalide'} · Top : ${report.stats.topReachable ? 'accessible' : 'inaccessible'}`,
      `Prises : ${report.stats.holdCount} · connectées : ${report.stats.connectedHolds}`,
      `Énergie estimée : ${report.stats.estimatedEnergy}/100 · portée max : ×${report.stats.maxReachRatio}`,
      '',
      ...(report.issues.length ? report.issues.map((issue) => `[${issue.severity}] ${issue.message}`) : ['Aucune anomalie détectée.']),
    ];
    this.report.textContent = lines.join('\n');
  }

  /** Reconstruit la liste (holds + volumes) et resélectionne l'élément courant. */
  refresh(): void {
    const block = callbacksBlock(this.callbacks);
    this.list.replaceChildren();
    for (const hold of block.holds) this.addOption(`hold:${hold.id}`, `Prise · ${hold.label}`);
    for (const volume of block.volumes) this.addOption(`volume:${volume.id}`, `Volume · ${volume.id}`);
    const current = this.selectedId ? `${this.selectedKind}:${this.selectedId}` : '';
    const values = Array.from(this.list.options).map((option) => option.value);
    this.selectValue(values.includes(current) ? current : values[0] ?? '');
  }

  /** Ajoute une <option> à la liste. */
  private addOption(value: string, label: string): void {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    this.list.appendChild(option);
  }

  /**
   * Sélectionne une valeur dans la liste (format "kind:id").
   * Met à jour selectedKind/selectedId, affiche l'éditeur correspondant, remplit les champs.
   */
  private selectValue(value: string): void {
    if (!value) {
      this.selectedId = null;
      this.holdEditor.classList.add('hidden');
      this.volumeEditor.classList.add('hidden');
      return;
    }
    this.selectedKind = value.startsWith('volume:') ? 'volume' : 'hold';
    this.selectedId = value.slice(value.indexOf(':') + 1);
    this.list.value = value;
    this.holdEditor.classList.toggle('hidden', this.selectedKind !== 'hold');
    this.volumeEditor.classList.toggle('hidden', this.selectedKind !== 'volume');
    if (this.selectedKind === 'hold') this.fillHold();
    else this.fillVolume();
  }

  /** Récupère la HoldDefinition sélectionnée (ou undefined). */
  private selectedHold(): HoldDefinition | undefined {
    if (this.selectedKind !== 'hold' || !this.selectedId) return undefined;
    return callbacksBlock(this.callbacks).holds.find((hold) => hold.id === this.selectedId);
  }

  /** Récupère la VolumeDefinition sélectionnée (ou undefined). */
  private selectedVolume(): VolumeDefinition | undefined {
    if (this.selectedKind !== 'volume' || !this.selectedId) return undefined;
    return callbacksBlock(this.callbacks).volumes.find((volume) => volume.id === this.selectedId);
  }

  /** Remplit les champs de l'éditeur prise depuis l'objet sélectionné. */
  private fillHold(): void {
    const hold = this.selectedHold();
    if (!hold) return;
    setValue('hold-type', hold.type);
    setValue('hold-label', hold.label);
    setVectorValues('pos', hold.position);
    setVectorValues('rot', hold.rotation);
    setVectorValues('scale', hold.scale);
    setVectorValues('dir', hold.directionVector);
    setValue('depth-mm', hold.depthMm);
    setValue('grip-quality', hold.gripQuality);
    setValue('friction-coeff', hold.frictionCoeff);
    setValue('rest-factor', hold.restFactor);
    setValue('chalk-wear', hold.chalkWear);
  }

  /** Remplit les champs de l'éditeur volume depuis l'objet sélectionné. */
  private fillVolume(): void {
    const volume = this.selectedVolume();
    if (!volume) return;
    setValue('volume-kind', volume.kind);
    setVectorValues('vol-pos', volume.position);
    setVectorValues('vol-rot', volume.rotation);
    setVectorValues('vol-scale', volume.scale);
  }

  /** Bind les champs du formulaire vers les objets Hold/Volume (mutation directe + onChange). */
  private bindFields(): void {
    byId<HTMLSelectElement>('hold-type').addEventListener('change', (event) => {
      const hold = this.selectedHold();
      if (hold) hold.type = (event.target as HTMLSelectElement).value as HoldDefinition['type'];
      this.changed();
    });
    byId<HTMLInputElement>('hold-label').addEventListener('input', (event) => {
      const hold = this.selectedHold();
      if (hold) hold.label = (event.target as HTMLInputElement).value;
      this.changed();
    });
    byId<HTMLSelectElement>('volume-kind').addEventListener('change', (event) => {
      const volume = this.selectedVolume();
      if (volume) volume.kind = (event.target as HTMLSelectElement).value as VolumeDefinition['kind'];
      this.changed();
    });
    this.bindVector('pos', () => this.selectedHold()?.position);
    this.bindVector('rot', () => this.selectedHold()?.rotation);
    this.bindVector('scale', () => this.selectedHold()?.scale);
    this.bindVector('dir', () => this.selectedHold()?.directionVector);
    this.bindVector('vol-pos', () => this.selectedVolume()?.position);
    this.bindVector('vol-rot', () => this.selectedVolume()?.rotation);
    this.bindVector('vol-scale', () => this.selectedVolume()?.scale);
    this.bindNumber('depth-mm', (value) => { const hold = this.selectedHold(); if (hold) hold.depthMm = value; });
    this.bindNumber('grip-quality', (value) => { const hold = this.selectedHold(); if (hold) hold.gripQuality = value; });
    this.bindNumber('friction-coeff', (value) => { const hold = this.selectedHold(); if (hold) hold.frictionCoeff = value; });
    this.bindNumber('rest-factor', (value) => { const hold = this.selectedHold(); if (hold) hold.restFactor = value; });
    this.bindNumber('chalk-wear', (value) => { const hold = this.selectedHold(); if (hold) hold.chalkWear = value; });
  }

  /** Bind un vecteur (x,y,z) via 3 inputs number (prefix-x, prefix-y, prefix-z). */
  private bindVector(prefix: string, target: () => Vec3 | undefined): void {
    for (const axis of ['x', 'y', 'z'] as const) {
      this.bindNumber(`${prefix}-${axis}`, (value) => {
        const vector = target();
        if (vector) vector[axis] = value;
      });
    }
  }

  /** Bind un input number vers une callback apply(value). Ignore NaN/Inf. */
  private bindNumber(id: string, apply: (value: number) => void): void {
    byId<HTMLInputElement>(id).addEventListener('input', (event) => {
      const value = Number((event.target as HTMLInputElement).value);
      if (!Number.isFinite(value)) return;
      apply(value);
      this.changed();
    });
  }

  /** Notifie le changement via callback onChange (maj scène, validation différée). */
  private changed(): void {
    this.callbacks.onChange(this.callbacks.getBlock());
  }

  /** Ajoute une nouvelle prise (bac par défaut) à hauteur progressive, la sélectionne. */
  private addHold(): void {
    const block = callbacksBlock(this.callbacks);
    const id = `hold-${Date.now().toString(36)}`;
    const hold: HoldDefinition = {
      id,
      label: 'Nouvelle prise',
      type: 'bac',
      position: { x: 0, y: Math.min(block.wall.height - 0.3, 1.5 + block.holds.length * 0.08), z: 0.1 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 0.82, z: 0.72 },
      depthMm: 40,
      gripQuality: 0.8,
      directionVector: { x: 0, y: -1, z: 0.15 },
      frictionCoeff: 0.8,
      restFactor: 0.5,
      chalkWear: 0,
      tags: ['hand'],
    };
    block.holds.push(hold);
    this.selectedKind = 'hold';
    this.selectedId = id;
    this.callbacks.onChange(block);
    this.refresh();
    this.callbacks.onMessage('Prise ajoutée au mur.');
  }

  /** Ajoute un nouveau volume (macro par défaut), le sélectionne. */
  private addVolume(): void {
    const block = callbacksBlock(this.callbacks);
    const id = `volume-${Date.now().toString(36)}`;
    block.volumes.push({
      id,
      kind: 'macro',
      position: { x: 0, y: 1, z: 0.2 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 0.8, y: 0.8, z: 0.4 },
    });
    this.selectedKind = 'volume';
    this.selectedId = id;
    this.callbacks.onChange(block);
    this.refresh();
    this.callbacks.onMessage('Volume ajouté au mur.');
  }

  /** Supprime l'élément sélectionné (prise ou volume) et nettoie start/top. */
  private deleteSelected(): void {
    if (!this.selectedId) return;
    const block = callbacksBlock(this.callbacks);
    if (this.selectedKind === 'hold') {
      block.holds = block.holds.filter((hold) => hold.id !== this.selectedId);
      block.start.hands = block.start.hands.filter((id) => id !== this.selectedId) as [string, string];
      block.start.feet = block.start.feet.filter((id) => id !== this.selectedId) as [string, string];
      block.top.hands = block.top.hands.filter((id) => id !== this.selectedId);
    } else {
      block.volumes = block.volumes.filter((volume) => volume.id !== this.selectedId);
    }
    this.selectedId = null;
    this.callbacks.onChange(block);
    this.refresh();
    this.callbacks.onMessage('Élément supprimé. Validez à nouveau le bloc.');
  }

  /** Importe un fichier .json (File API), valide, remplace le bloc courant. */
  private async importFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const block = await readBlockFile(file);
      this.callbacks.onReplace(block);
      this.selectedId = null;
      this.refresh();
      this.callbacks.onMessage('Bloc importé. Lancez la validation.');
    } catch (error) {
      this.callbacks.onMessage(error instanceof Error ? error.message : 'Import JSON impossible.');
    } finally {
      input.value = '';
    }
  }
}

/** Helper pour accéder au bloc via callbacks. */
function callbacksBlock(callbacks: RouteSetterCallbacks): BoulderDefinition {
  return callbacks.getBlock();
}

/** Définit la valeur d'un input/select. */
function setValue(id: string, value: string | number): void {
  const element = byId<HTMLInputElement | HTMLSelectElement>(id);
  element.value = String(value);
}

/** Définit les 3 composantes d'un vecteur via prefix-x/y/z. */
function setVectorValues(prefix: string, vector: Vec3): void {
  setValue(`${prefix}-x`, vector.x);
  setValue(`${prefix}-y`, vector.y);
  setValue(`${prefix}-z`, vector.z);
}
