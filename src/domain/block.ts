import type { BoulderDefinition, BlockStyle, HoldDefinition, HoldType, Vec3 } from './types';

/**
 * Factory pour Vec3 (raccourci).
 * @param x X
 * @param y Y
 * @param z Z (défaut 0)
 */
const v = (x: number, y: number, z = 0): Vec3 => ({ x, y, z });

/**
 * Crée une HoldDefinition avec valeurs par défaut cohérentes.
 * Rotation = (0,0,0), scale = (1, 0.82, 0.72), chalkWear = 0.
 * depthMm et frictionCoeff selon type.
 * directionVector = (0, -1, 0.15) par défaut (traction vers le bas+légèrement sorti).
 * @param id Identifiant unique
 * @param label Label affiché
 * @param type Type de prise
 * @param position Position (m)
 * @param gripQuality Qualité préhension [0,1]
 * @param restFactor Facteur repos [0,1]
 * @param tags Tags sémantiques
 */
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

/** Prises du bloc compétition (5m, dévers 0.25, 14 prises). */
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

/** Extension pour bloc psicobloc (8m, dévers 0.42, +8 prises). */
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

/** Extension pour spraywall (prises colorées, tags 'color', dévers 0.18). */
const sprayExtension = (): HoldDefinition[] => [
  makeHold('spray-left-low', 'Spray corail', 'bac', v(-1.15, 1.45, 0.1), 0.82, 0.55, ['hand', 'color']),
  makeHold('spray-right-low', 'Spray jaune', 'plat', v(1.12, 1.5, 0.08), 0.88, 0.7, ['hand', 'rest', 'color']),
  makeHold('spray-left-mid', 'Spray vert', 'reglette', v(-1.05, 2.45, 0.08), 0.74, 0.3, ['hand', 'color']),
  makeHold('spray-right-mid', 'Spray bleu', 'bidoigt', v(1.08, 2.55, 0.08), 0.65, 0.2, ['hand', 'color']),
  makeHold('spray-left-high', 'Spray violet', 'arquée', v(-0.95, 3.25, 0.08), 0.76, 0.35, ['hand', 'color']),
  makeHold('spray-right-high', 'Spray orange', 'inversée', v(0.95, 3.35, 0.08), 0.72, 0.3, ['hand', 'color']),
  makeHold('spray-left-top', 'Spray rose', 'plat', v(-0.9, 4.05, 0.08), 0.9, 0.75, ['hand', 'rest', 'color']),
  makeHold('spray-right-top', 'Spray cyan', 'plat', v(0.9, 4.05, 0.08), 0.9, 0.75, ['hand', 'rest', 'color']),
];

/**
 * Crée un bloc de démonstration selon le style.
 * - comp : 4x5m, dévers 0.25, 14 prises, top à 4.2m
 * - psycho : 4x8m, dévers 0.42, 22 prises, top à 7.15m (traversée longue)
 * - spray : 4x5m, dévers 0.18, 22 prises colorées, friction 0.9
 * Inclut un volume dièdre latéral commun.
 * @param style Style du bloc ('comp' | 'psycho' | 'spray')
 * @returns BoulderDefinition complète
 */
export function createDemoBlock(style: BlockStyle = 'comp'): BoulderDefinition {
  const psycho = style === 'psycho';
  const spray = style === 'spray';
  const holds = compHolds();
  if (psycho) holds.push(...psychoExtension());
  if (spray) holds.push(...sprayExtension());
  return {
    schemaVersion: 1,
    id: psycho ? 'demo-psycho' : spray ? 'demo-spray' : 'demo-comp',
    name: psycho ? 'Psicobloc — traversée longue' : spray ? 'Spraywall — prises colorées' : 'Démo compétition',
    style,
    mode: 'free',
    wall: {
      width: 4,
      height: psycho ? 8 : 5,
      overhang: psycho ? 0.42 : spray ? 0.18 : 0.25,
      frictionCoeff: spray ? 0.9 : 0.82,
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

/**
 * Niveaux de difficulté progressifs (1 = Initiation, 5 = Expert).
 * Chaque niveau ajoute de la complexité : dévers, espacement, types de prises, endurance.
 */
export type DifficultyLevel = 1 | 2 | 3 | 4 | 5;

interface DifficultyConfig {
  level: DifficultyLevel;
  name: string;
  grade: string;           // Grade français (4C, 5A, 5B, 5C, 6A, 6B, 6C, 7A, 7B, 7C)
  description: string;
  wallHeight: number;
  overhang: number;
  frictionCoeff: number;
  holdCount: number;
  holdTypes: HoldType[];
  restFrequency: number;   // % de prises de repos
  dynamicMoves: boolean;   // Mouvements dynamiques requis
  coordination: boolean;   // Coordination main-pied complexe
}

/** Configuration par niveau de difficulté */
const DIFFICULTY_CONFIGS: Record<DifficultyLevel, DifficultyConfig> = {
  1: {
    level: 1,
    name: 'Initiation',
    grade: '4C',
    description: 'Mouvements fluides, grosses prises, dévers léger. Idéal pour débuter.',
    wallHeight: 4,
    overhang: 0.1,
    frictionCoeff: 0.9,
    holdCount: 12,
    holdTypes: ['bac', 'plat', 'volume'],
    restFrequency: 0.4,
    dynamicMoves: false,
    coordination: false,
  },
  2: {
    level: 2,
    name: 'Débutant',
    grade: '5A',
    description: 'Premières réglettes, placement de pieds précis, premiers repos actifs.',
    wallHeight: 4.5,
    overhang: 0.15,
    frictionCoeff: 0.85,
    holdCount: 16,
    holdTypes: ['bac', 'plat', 'reglette', 'volume'],
    restFrequency: 0.3,
    dynamicMoves: false,
    coordination: true,
  },
  3: {
    level: 3,
    name: 'Intermédiaire',
    grade: '5C',
    description: 'Arquées, bidoigts, dévers modéré, lecture de bloc nécessaire.',
    wallHeight: 5,
    overhang: 0.25,
    frictionCoeff: 0.8,
    holdCount: 20,
    holdTypes: ['bac', 'plat', 'reglette', 'arquée', 'bidoigt', 'inversée'],
    restFrequency: 0.2,
    dynamicMoves: true,
    coordination: true,
  },
  4: {
    level: 4,
    name: 'Avancé',
    grade: '6B',
    description: 'Prises pauvres, dévers fort, mouvements dynamiques, endurance requise.',
    wallHeight: 5.5,
    overhang: 0.35,
    frictionCoeff: 0.75,
    holdCount: 24,
    holdTypes: ['reglette', 'arquée', 'bidoigt', 'inversée', 'compression', 'plat'],
    restFrequency: 0.15,
    dynamicMoves: true,
    coordination: true,
  },
  5: {
    level: 5,
    name: 'Expert',
    grade: '7A',
    description: 'Niveau compétition. Micro-prises, gros dévers, puissance + coordination extrême.',
    wallHeight: 6,
    overhang: 0.45,
    frictionCoeff: 0.7,
    holdCount: 28,
    holdTypes: ['reglette', 'arquée', 'bidoigt', 'inversée', 'compression'],
    restFrequency: 0.1,
    dynamicMoves: true,
    coordination: true,
  },
};

/**
 * Génère un bloc procédural selon le niveau de difficulté.
 * Utilise une graine déterministe pour reproductibilité.
 * @param level Niveau 1-5
 * @param style Style visuel
 * @param seed Graine pour variation (défaut: level * 1000)
 * @returns BoulderDefinition complète
 */
export function createProgressiveBlock(
  level: DifficultyLevel,
  style: BlockStyle = 'comp',
  seed = level * 1000
): BoulderDefinition {
  const config = DIFFICULTY_CONFIGS[level];
  const holds: HoldDefinition[] = [];
  
  // Générateur pseudo-aléatoire déterministe
  let rngState = seed;
  const rand = () => {
    rngState = (rngState * 1664525 + 1013904223) % 4294967296;
    return rngState / 4294967296;
  };
  const randRange = (min: number, max: number) => min + rand() * (max - min);
  const randChoice = <T>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
  
  // Positions de départ fixes (bas du mur)
  const startHolds = [
    makeHold('start-left-foot', 'Start pied G', 'plat', v(-0.45, 0.4, 0.06), 0.85, 0.4, ['start', 'foot']),
    makeHold('start-right-foot', 'Start pied D', 'plat', v(0.45, 0.4, 0.06), 0.85, 0.4, ['start', 'foot']),
    makeHold('start-left-hand', 'Start main G', 'bac', v(-0.55, 1.1, 0.1), 0.9, 0.8, ['start', 'hand']),
    makeHold('start-right-hand', 'Start main D', 'bac', v(0.55, 1.1, 0.1), 0.9, 0.8, ['start', 'hand']),
  ];
  holds.push(...startHolds);
  
  // Générer les prises intermédiaires
  const remainingCount = config.holdCount - 4 - 2; // -4 start, -2 top
  const wallWidth = 3.5; // zone utile ±1.75m
  const wallHeight = config.wallHeight;
  const startY = 1.3;
  const topY = wallHeight - 0.5;
  const verticalSpace = topY - startY;
  
  for (let i = 0; i < remainingCount; i++) {
    const progress = (i + 1) / (remainingCount + 1);
    const y = startY + progress * verticalSpace * (0.7 + rand() * 0.3);
    const x = randRange(-wallWidth / 2, wallWidth / 2);
    const z = randRange(0.05, 0.15);
    
    // Choisir type selon niveau
    const type = randChoice(config.holdTypes);
    const isRest = rand() < config.restFrequency;
    
    // Qualité selon type et niveau
    const baseQuality = type === 'bac' ? 0.9 : type === 'plat' ? 0.85 : type === 'volume' ? 0.8 : type === 'reglette' ? 0.75 : type === 'arquée' ? 0.7 : type === 'bidoigt' ? 0.6 : type === 'inversée' ? 0.65 : 0.55;
    const quality = Math.max(0.4, baseQuality - (level - 1) * 0.08 + (rand() - 0.5) * 0.1);
    
    const restFactor = isRest ? randRange(0.6, 0.85) : randRange(0.15, 0.45);
    
    const tags = ['hand'];
    if (isRest) tags.push('rest');
    if (y > topY * 0.8) tags.push('top');
    
    holds.push(makeHold(
      `hold-${level}-${i}`,
      `${type} ${i + 1}`,
      type,
      v(x, y, z),
      quality,
      restFactor,
      tags
    ));
  }
  
  // Top holds
  const topHolds = [
    makeHold('top-left', 'Top gauche', 'plat', v(-0.35, topY, 0.1), 0.9, 0.85, ['top', 'hand']),
    makeHold('top-right', 'Top droit', 'plat', v(0.35, topY, 0.1), 0.9, 0.85, ['top', 'hand']),
  ];
  holds.push(...topHolds);
  
  // Volumes selon niveau
  const volumes = [];
  if (level >= 3) {
    volumes.push({
      id: 'volume-dihedral',
      kind: 'dihedral' as const,
      position: v(1.6, wallHeight * 0.3, 0.2),
      rotation: v(0, 0, -0.2),
      scale: v(0.6, wallHeight * 0.5, 0.4),
    });
  }
  if (level >= 4) {
    volumes.push({
      id: 'volume-arete',
      kind: 'arete' as const,
      position: v(-1.7, wallHeight * 0.4, 0.15),
      rotation: v(0, 0, 0.15),
      scale: v(0.4, wallHeight * 0.6, 0.35),
    });
  }
  
  return {
    schemaVersion: 1,
    id: `progressive-${style}-lvl${level}-${seed}`,
    name: `${config.name} — ${config.grade}`,
    style,
    mode: 'free',
    wall: {
      width: 4,
      height: config.wallHeight,
      overhang: config.overhang,
      frictionCoeff: config.frictionCoeff,
    },
    holds,
    volumes,
    start: {
      hands: ['start-left-hand', 'start-right-hand'],
      feet: ['start-left-foot', 'start-right-foot'],
    },
    top: {
      hands: ['top-left', 'top-right'],
    },
  };
}

/**
 * Retourne tous les blocs progressifs (niveaux 1 à 5) pour un style donné.
 * @param style Style des blocs
 * @returns Array de 5 BoulderDefinition
 */
export function getAllProgressiveBlocks(style: BlockStyle = 'comp'): BoulderDefinition[] {
  return [1, 2, 3, 4, 5].map(level => createProgressiveBlock(level as DifficultyLevel, style));
}

/**
 * Retourne la configuration de difficulté pour un niveau.
 */
export function getDifficultyConfig(level: DifficultyLevel): DifficultyConfig {
  return DIFFICULTY_CONFIGS[level];
}

/**
 * Liste tous les niveaux disponibles avec leurs infos.
 */
export function getAllDifficultyLevels(): DifficultyConfig[] {
  return [1, 2, 3, 4, 5].map(l => DIFFICULTY_CONFIGS[l as DifficultyLevel]);
}

/**
 * Recherche une prise par son ID dans un bloc.
 * @param block Définition du bloc
 * @param holdId ID de la prise (ou null)
 * @returns HoldDefinition ou undefined
 */
export function findHold(block: BoulderDefinition, holdId: string | null): HoldDefinition | undefined {
  if (holdId === null) return undefined;
  return block.holds.find((hold) => hold.id === holdId);
}
