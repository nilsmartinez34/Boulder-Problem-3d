import { createDemoBlock } from './block';
import type { BlockStyle, BoulderDefinition } from './types';

export interface CircuitLevel {
  id: string;
  name: string;
  style: BlockStyle;
  description: string;
  timeLimit: number;
}

export const CIRCUIT_LEVELS: readonly CircuitLevel[] = [
  {
    id: 'circuit-initiation',
    name: 'Premiers appuis',
    style: 'comp',
    description: 'Un bloc court pour installer les appuis et gagner en confiance.',
    timeLimit: 60,
  },
  {
    id: 'circuit-traversee',
    name: 'Traversée colorée',
    style: 'spray',
    description: 'Une traversée large qui demande de bien répartir le poids.',
    timeLimit: 75,
  },
  {
    id: 'circuit-psicobloc',
    name: 'Psicobloc',
    style: 'psycho',
    description: 'La longue traversée finale : gérez votre énergie jusqu’au top.',
    timeLimit: 90,
  },
];

export function normalizeCircuitIndex(index: number): number {
  if (!Number.isFinite(index)) return 0;
  const length = CIRCUIT_LEVELS.length;
  return ((Math.trunc(index) % length) + length) % length;
}

export function circuitIndexForStyle(style: BlockStyle): number {
  return CIRCUIT_LEVELS.findIndex((level) => level.style === style);
}

export function createCircuitBlock(index: number): BoulderDefinition {
  const normalized = normalizeCircuitIndex(index);
  const level = CIRCUIT_LEVELS[normalized];
  const block = createDemoBlock(level.style);
  block.id = level.id;
  block.name = level.name;
  block.mode = 'circuit';
  block.wall = { ...block.wall };

  if (normalized === 0) {
    block.wall.overhang = 0.16;
  } else if (normalized === 1) {
    block.wall.width = 5;
    block.wall.overhang = 0.12;
    block.holds = block.holds.map((hold) => ({
      ...hold,
      position: { ...hold.position, x: hold.position.x * 1.12 },
    }));
  }

  return block;
}
