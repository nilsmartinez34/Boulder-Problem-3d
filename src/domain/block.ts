import type { BoulderDefinition, BlockStyle, HoldDefinition, HoldType, Vec3 } from './types';

const v = (x: number, y: number, z = 0): Vec3 => ({ x, y, z });

function makeHold(
  id: string,
  label: string,
  type: HoldType,
  position: Vec3,
  gripQuality: number,
  restFactor: number,
  tags: string[] = [],
): HoldDefinition {
  return {
    id,
    label,
    type,
    position,
    rotation: v(0, 0, 0),
    scale: v(1, 0.82, 0.72),
    depthMm: type === 'reglette' ? 18 : type === 'bac' ? 52 : 34,
    gripQuality,
    directionVector: v(0, -1, 0.15),
    frictionCoeff: type === 'plat' ? 0.95 : 0.78,
    restFactor,
    chalkWear: 0,
    tags,
  };
}

const compHolds = (): HoldDefinition[] => [
  makeHold('start-left-foot', 'Start pied gauche', 'plat', v(-0.42, 0.35, 0.06), 0.78, 0.35, ['start', 'foot']),
  makeHold('start-right-foot', 'Start pied droit', 'plat', v(0.42, 0.35, 0.06), 0.78, 0.35, ['start', 'foot']),
  makeHold('start-left-hand', 'Start main gauche', 'bac', v(-0.62, 1.15, 0.1), 0.92, 0.78, ['start', 'hand']),
  makeHold('start-right-hand', 'Start main droite', 'bac', v(0.62, 1.15, 0.1), 0.9, 0.78, ['start', 'hand']),
  makeHold('mid-left', 'Reglette gauche', 'reglette', v(-0.82, 1.85, 0.08), 0.72, 0.28, ['hand']),
  makeHold('mid-right', 'Arquée droite', 'arquée', v(0.78, 1.95, 0.08), 0.78, 0.32, ['hand']),
  makeHold('center', 'Bidoigt central', 'bidoigt', v(0, 2.35, 0.08), 0.58, 0.18, ['hand']),
  makeHold('high-left', 'Bac haut gauche', 'bac', v(-0.55, 2.85, 0.1), 0.82, 0.62, ['hand']),
  makeHold('high-right', 'Inversée droite', 'inversée', v(0.55, 3.05, 0.08), 0.68, 0.25, ['hand']),
  makeHold('shoulder-left', 'Plat gauche', 'plat', v(-0.62, 3.55, 0.08), 0.86, 0.72, ['hand', 'rest']),
  makeHold('shoulder-right', 'Plat droit', 'plat', v(0.62, 3.55, 0.08), 0.86, 0.72, ['hand', 'rest']),
  makeHold('top-left', 'Top gauche', 'plat', v(-0.35, 4.2, 0.1), 0.9, 0.8, ['top', 'hand']),
  makeHold('top-right', 'Top droit', 'plat', v(0.35, 4.2, 0.1), 0.9, 0.8, ['top', 'hand']),
];

const psychoExtension = (): HoldDefinition[] => [
  makeHold('psycho-mid-left', 'Traversée gauche', 'bac', v(-0.75, 4.75, 0.1), 0.8, 0.58, ['hand', 'rest']),
  makeHold('psycho-mid-right', 'Traversée droite', 'reglette', v(0.72, 4.85, 0.08), 0.7, 0.3, ['hand']),
  makeHold('psycho-high-left', 'Bac psik gauche', 'bac', v(-0.48, 5.55, 0.1), 0.84, 0.65, ['hand', 'rest']),
  makeHold('psycho-high-right', 'Bidoigt psik droit', 'bidoigt', v(0.48, 5.65, 0.08), 0.62, 0.2, ['hand']),
  makeHold('psycho-shoulder-left', 'Repos psik gauche', 'plat', v(-0.55, 6.35, 0.08), 0.88, 0.78, ['hand', 'rest']),
  makeHold('psycho-shoulder-right', 'Repos psik droit', 'plat', v(0.55, 6.35, 0.08), 0.88, 0.78, ['hand', 'rest']),
  makeHold('psycho-top-left', 'Top psyk gauche', 'plat', v(-0.32, 7.15, 0.1), 0.92, 0.85, ['top', 'hand']),
  makeHold('psycho-top-right', 'Top psyk droit', 'plat', v(0.32, 7.15, 0.1), 0.92, 0.85, ['top', 'hand']),
];

export function createDemoBlock(style: BlockStyle = 'comp'): BoulderDefinition {
  const psycho = style === 'psycho';
  const holds = compHolds();
  if (psycho) holds.push(...psychoExtension());
  return {
    schemaVersion: 1,
    id: psycho ? 'demo-psycho' : 'demo-comp',
    name: psycho ? 'Psicobloc — traversée longue' : 'Démo compétition',
    style,
    mode: 'free',
    wall: {
      width: 4,
      height: psycho ? 8 : 5,
      overhang: psycho ? 0.42 : 0.25,
      frictionCoeff: 0.82,
    },
    holds,
    volumes: [
      {
        id: 'side-volume',
        kind: 'dihedral',
        position: v(1.55, 0.65, 0.18),
        rotation: v(0, 0, -0.18),
        scale: v(0.55, 1.1, 0.35),
      },
    ],
    start: {
      hands: ['start-left-hand', 'start-right-hand'],
      feet: ['start-left-foot', 'start-right-foot'],
    },
    top: {
      hands: psycho ? ['psycho-top-left', 'psycho-top-right'] : ['top-left', 'top-right'],
    },
  };
}

export function findHold(block: BoulderDefinition, holdId: string | null): HoldDefinition | undefined {
  if (holdId === null) return undefined;
  return block.holds.find((hold) => hold.id === holdId);
}
