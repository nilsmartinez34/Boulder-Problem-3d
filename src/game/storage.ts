import type { BoulderDefinition, ClimberState, GameMode } from '../domain/types';

const BLOCK_KEY = 'boulder-problem:block';
const CHECKPOINT_KEY = 'boulder-problem:checkpoint';
const BEST_KEY = 'boulder-problem:best-times';

function isBoulderDefinition(value: unknown): value is BoulderDefinition {
  if (typeof value !== 'object' || value === null) return false;
  const block = value as Partial<BoulderDefinition>;
  return block.schemaVersion === 1 &&
    typeof block.id === 'string' &&
    typeof block.name === 'string' &&
    (block.style === 'comp' || block.style === 'psycho' || block.style === 'spray') &&
    (block.mode === 'free' || block.mode === 'competition' || block.mode === 'circuit') &&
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

function readBestTimes(): Record<string, number> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}');
    return typeof value === 'object' && value !== null ? value as Record<string, number> : {};
  } catch {
    return {};
  }
}

export function saveBlockLocal(block: BoulderDefinition): void {
  localStorage.setItem(BLOCK_KEY, JSON.stringify(block));
}

export function loadBlockLocal(): BoulderDefinition | null {
  const raw = localStorage.getItem(BLOCK_KEY);
  if (!raw) return null;
  try {
    const block: unknown = JSON.parse(raw);
    return isBoulderDefinition(block) ? block : null;
  } catch {
    return null;
  }
}

export function saveCheckpoint(state: ClimberState, block: BoulderDefinition): void {
  localStorage.setItem(CHECKPOINT_KEY, JSON.stringify({ state, blockId: block.id }));
}

export function loadCheckpoint(block: BoulderDefinition): ClimberState | null {
  const raw = localStorage.getItem(CHECKPOINT_KEY);
  if (!raw) return null;
  try {
    const checkpoint = JSON.parse(raw) as { state: ClimberState; blockId: string };
    return checkpoint.blockId === block.id ? checkpoint.state : null;
  } catch {
    return null;
  }
}

export function exportBlock(block: BoulderDefinition): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(block, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${block.id || 'bloc'}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export async function readBlockFile(file: File): Promise<BoulderDefinition> {
  const block: unknown = JSON.parse(await file.text());
  if (!isBoulderDefinition(block)) throw new Error('Format de bloc non reconnu.');
  return block;
}

export function saveBestTime(blockId: string, mode: GameMode, seconds: number): void {
  if (mode === 'free') return;
  const times = readBestTimes();
  if (!times[blockId] || seconds < times[blockId]) {
    times[blockId] = seconds;
    localStorage.setItem(BEST_KEY, JSON.stringify(times));
  }
}

export function bestTime(blockId: string): number | null {
  return readBestTimes()[blockId] ?? null;
}
