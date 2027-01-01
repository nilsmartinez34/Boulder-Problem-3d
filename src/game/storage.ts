import type { BoulderDefinition, ClimberState, GameMode } from '../domain/types';

/**
 * Version du format de stockage localStorage.
 * Incrémenter lors de changement de structure des données persistées.
 * Actuel : v2 (ajout enveloppe versionnée pour checkpoint et best-times).
 */
export const STORAGE_VERSION = 2;

const BLOCK_KEY = 'boulder-problem:block';
const CHECKPOINT_KEY = 'boulder-problem:checkpoint';
const BEST_KEY = 'boulder-problem:best-times';

/**
 * Détecte si la valeur stockée est un enveloppe versionnée
 * `{ storageVersion: number, payload: T }`.
 * @param value Valeur parsée depuis localStorage
 * @returns true si format versionné
 */
function isVersionedEnvelope(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return 'storageVersion' in candidate && 'payload' in candidate;
}

/**
 * Extrait le payload d'un enveloppe versionnée, ou retourne la valeur elle-même
 * si elle est au format ancien (non enveloppée). Permet migration transparente.
 * @param value Valeur parsée
 * @returns Payload ou valeur originale
 */
function extractEnvelopePayload(value: unknown): unknown {
  if (isVersionedEnvelope(value)) {
    return (value as Record<string, unknown>).payload;
  }
  return value;
}

/**
 * Type guard strict pour BoulderDefinition (validation structurelle).
 * Vérifie : schemaVersion=1, champs requis, types, arrays non vides, structure holds/volumes/start/top.
 * @param value Valeur inconnue (depuis JSON.parse)
 * @returns true si BoulderDefinition valide
 */
function isBoulderDefinition(value: unknown): value is BoulderDefinition {
  if (typeof value !== 'object' || value === null) return false;
  const block = value as Partial<BoulderDefinition>;
  return block.schemaVersion === 1 &&
    typeof block.id === 'string' &&
    typeof block.name === 'string' &&
    (block.style === 'comp' || block.style === 'psycho' || block.style === 'spray') &&
    (block.mode === 'free' || block.mode === 'competition') &&
    typeof block.wall?.width === 'number' &&
    typeof block.wall?.height === 'number' &&
    typeof block.wall?.overhang === 'number' &&
    typeof block.wall?.frictionCoeff === 'number' &&
    Array.isArray(block.holds) &&
    Array.isArray(block.volumes) &&
    block.holds.every((hold) =>
      hold && typeof hold.id === 'string' &&
      typeof hold.position?.x === 'number' && typeof hold.position?.y === 'number' && typeof hold.position?.z === 'number' &&
      typeof hold.rotation?.x === 'number' && typeof hold.rotation?.y === 'number' && typeof hold.rotation?.z === 'number' &&
      typeof hold.scale?.x === 'number' && typeof hold.scale?.y === 'number' && typeof hold.scale?.z === 'number' &&
      typeof hold.directionVector?.x === 'number' && typeof hold.directionVector?.y === 'number' && typeof hold.directionVector?.z === 'number',
    ) &&
    block.volumes.every((volume) =>
      volume && typeof volume.id === 'string' &&
      typeof volume.position?.x === 'number' && typeof volume.position?.y === 'number' && typeof volume.position?.z === 'number' &&
      typeof volume.rotation?.x === 'number' && typeof volume.rotation?.y === 'number' && typeof volume.rotation?.z === 'number' &&
      typeof volume.scale?.x === 'number' && typeof volume.scale?.y === 'number' && typeof volume.scale?.z === 'number',
    ) &&
    Array.isArray(block.start?.hands) && Array.isArray(block.start?.feet) &&
    Array.isArray(block.top?.hands);
}

/** Lit les meilleurs temps (format versionné v2). */
function readBestTimes(): Record<string, number> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}');
    const payload = extractEnvelopePayload(value);
    return typeof payload === 'object' && payload !== null ? payload as Record<string, number> : {};
  } catch {
    return {};
  }
}

/**
 * Sauvegarde le bloc courant dans localStorage (clé `boulder-problem:block`).
 * Format non versionné (rétrocompatibilité), structure validée au chargement.
 * @param block Bloc à sauvegarder
 */
export function saveBlockLocal(block: BoulderDefinition): void {
  localStorage.setItem(BLOCK_KEY, JSON.stringify(block));
}

/**
 * Charge le bloc depuis localStorage.
 * Accepte format ancien (objet direct) et nouveau (enveloppe versionnée).
 * Valide structure avec `isBoulderDefinition`.
 * @returns BoulderDefinition ou null si absent/invalide
 */
export function loadBlockLocal(): BoulderDefinition | null {
  const raw = localStorage.getItem(BLOCK_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const block = extractEnvelopePayload(parsed) as BoulderDefinition | undefined;
    return isBoulderDefinition(block) ? block : null;
  } catch {
    return null;
  }
}

/**
 * Sauvegarde un checkpoint (état grimpeur + blockId) dans localStorage.
 * Format versionné v2 : `{ storageVersion: 2, payload: { state, blockId } }`.
 * Le blockId permet de rejeter le checkpoint si le bloc a changé.
 * @param state État du grimpeur
 * @param block Bloc courant (pour blockId)
 */
export function saveCheckpoint(state: ClimberState, block: BoulderDefinition): void {
  const payload = { state, blockId: block.id };
  localStorage.setItem(CHECKPOINT_KEY, JSON.stringify({ storageVersion: STORAGE_VERSION, payload }));
}

/**
 * Charge un checkpoint depuis localStorage.
 * Vérifie version, blockId (doit correspondre au bloc courant), et structure.
 * @param block Bloc courant (pour vérifier blockId)
 * @returns ClimberState ou null si absent/invalide/mismatch blockId
 */
export function loadCheckpoint(block: BoulderDefinition): ClimberState | null {
  const raw = localStorage.getItem(CHECKPOINT_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const checkpoint = extractEnvelopePayload(parsed) as { state: ClimberState; blockId: string } | undefined;
    return checkpoint?.blockId === block.id ? checkpoint.state : null;
  } catch {
    return null;
  }
}

/**
 * Exporte un bloc en fichier JSON téléchargeable (via blob + lien <a>).
 * @param block Bloc à exporter
 */
export function exportBlock(block: BoulderDefinition): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(block, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${block.id || 'bloc'}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Lit et valide un fichier .json de bloc (File API).
 * @param file Fichier sélectionné par l'utilisateur
 * @returns Promise résolue avec BoulderDefinition validée
 * @throws Error si format invalide
 */
export async function readBlockFile(file: File): Promise<BoulderDefinition> {
  const block: unknown = JSON.parse(await file.text());
  if (!isBoulderDefinition(block)) throw new Error('Format de bloc non reconnu.');
  return block;
}

/**
 * Sauvegarde un meilleur temps en mode compétition.
 * Ne fait rien en mode libre. Met à jour seulement si temps amélioré.
 * Format versionné v2 dans localStorage.
 * @param blockId ID du bloc
 * @param mode Mode de jeu (doit être 'competition')
 * @param seconds Temps en secondes
 */
export function saveBestTime(blockId: string, mode: GameMode, seconds: number): void {
  if (mode !== 'competition') return;
  const times = readBestTimes();
  if (!times[blockId] || seconds < times[blockId]) {
    times[blockId] = seconds;
    localStorage.setItem(BEST_KEY, JSON.stringify({ storageVersion: STORAGE_VERSION, payload: times }));
  }
}

/**
 * Récupère le meilleur temps enregistré pour un bloc.
 * @param blockId ID du bloc
 * @returns Temps en secondes ou null si aucun
 */
export function bestTime(blockId: string): number | null {
  return readBestTimes()[blockId] ?? null;
}
