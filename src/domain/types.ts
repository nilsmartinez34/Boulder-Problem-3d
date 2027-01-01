export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type LimbId = 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot';
export type BodySelection = LimbId | 'torso';
export type BlockStyle = 'comp' | 'psycho' | 'spray';
export type GameMode = 'free' | 'competition';
export type HoldType =
  | 'bac'
  | 'reglette'
  | 'arquée'
  | 'bidoigt'
  | 'inversée'
  | 'plat'
  | 'volume'
  | 'compression';

export interface HoldDefinition {
  id: string;
  label: string;
  type: HoldType;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  depthMm: number;
  gripQuality: number;
  directionVector: Vec3;
  frictionCoeff: number;
  restFactor: number;
  chalkWear: number;
  tags: string[];
}

export interface VolumeDefinition {
  id: string;
  kind: 'dihedral' | 'arete' | 'devers' | 'macro';
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export interface WallDefinition {
  width: number;
  height: number;
  overhang: number;
  frictionCoeff: number;
}

export interface BoulderDefinition {
  schemaVersion: 1;
  id: string;
  name: string;
  style: BlockStyle;
  mode: GameMode;
  wall: WallDefinition;
  holds: HoldDefinition[];
  volumes: VolumeDefinition[];
  start: {
    hands: [string, string];
    feet: [string, string];
  };
  top: {
    hands: string[];
  };
}

export interface LimbState {
  id: LimbId;
  holdId: string | null;
  target: Vec3;
  flagging: boolean;
  smearing: boolean;
}

export type LimbStates = Record<LimbId, LimbState>;

export interface ClimberState {
  com: Vec3;
  energy: number;
  slipProgress: number;
  slipRisk: number;
  zipWindow: number;
  stable: boolean;
  falling: boolean;
  fallSpeed: number;
  hipRotation: number;
  movement: number;
  limbs: LimbStates;
  supportHull: Vec3[];
}

export interface PhysicsFrame {
  energy: number;
  slipProgress: number;
  slipRisk: number;
  zipWindow: number;
  stable: boolean;
  falling: boolean;
  supportDistance: number;
  resting: boolean;
  event: 'none' | 'slip' | 'fall' | 'rest';
}

export type TechniqueId = 'flag' | 'smear' | 'dropKnee' | 'hipRotation' | 'match';
export type ForceDirection = 'pull' | 'push';

export interface ActionResult {
  ok: boolean;
  message: string;
}

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  message: string;
  holdIds?: string[];
}

export interface ValidationReport {
  ok: boolean;
  score: number;
  issues: ValidationIssue[];
  stats: {
    holdCount: number;
    startValid: boolean;
    topReachable: boolean;
    maxReachRatio: number;
    estimatedEnergy: number;
    connectedHolds: number;
  };
}
