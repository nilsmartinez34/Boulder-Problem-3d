import { findHold } from '../domain/block';
import type {
  ActionResult,
  BoulderDefinition,
  ClimberState,
  ForceDirection,
  LimbId,
  PhysicsFrame,
  Vec3,
} from '../domain/types';
import {
  clamp,
  convexHull,
  copyVec3,
  distanceVec3,
  lerp,
  lengthVec3,
  normalizeVec3,
  scaleVec3,
  signedSupportDistance,
  subVec3,
  vec3,
} from './math';

export const LIMB_IDS: readonly LimbId[] = ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'];

const limbLabel: Record<LimbId, string> = {
  leftHand: 'Main gauche',
  rightHand: 'Main droite',
  leftFoot: 'Pied gauche',
  rightFoot: 'Pied droit',
};

function homeForLimb(limbId: LimbId): Vec3 {
  switch (limbId) {
    case 'leftHand':
      return vec3(-0.6, 1.1, 0.1);
    case 'rightHand':
      return vec3(0.6, 1.1, 0.1);
    case 'leftFoot':
      return vec3(-0.4, 0.35, 0.06);
    case 'rightFoot':
      return vec3(0.4, 0.35, 0.06);
  }
}

function initialHoldId(block: BoulderDefinition, limbId: LimbId): string | null {
  switch (limbId) {
    case 'leftHand':
      return block.start.hands[0];
    case 'rightHand':
      return block.start.hands[1];
    case 'leftFoot':
      return block.start.feet[0];
    case 'rightFoot':
      return block.start.feet[1];
  }
}

export function createPhysicsFrame(): PhysicsFrame {
  return {
    energy: 100,
    slipProgress: 0,
    slipRisk: 0,
    zipWindow: 0,
    stable: true,
    falling: false,
    supportDistance: 0,
    resting: false,
    event: 'none',
  };
}

export function rebuildSupportHull(state: ClimberState, block: BoulderDefinition): void {
  const points: Vec3[] = [];
  for (const limbId of LIMB_IDS) {
    const limb = state.limbs[limbId];
    const hold = findHold(block, limb.holdId);
    if (hold) {
      points.push(copyVec3(hold.position));
    } else if (limb.flagging || limb.smearing) {
      points.push(copyVec3(limb.target));
    }
  }
  if (points.length === 0) points.push(vec3(state.com.x, state.com.y, 0));
  state.supportHull = convexHull(points);
}

export function createClimberState(block: BoulderDefinition): ClimberState {
  const limbs = {} as ClimberState['limbs'];
  const supportPoints: Vec3[] = [];
  for (const limbId of LIMB_IDS) {
    const holdId = initialHoldId(block, limbId);
    const hold = findHold(block, holdId);
    const target = hold ? copyVec3(hold.position) : homeForLimb(limbId);
    limbs[limbId] = {
      id: limbId,
      holdId,
      target,
      flagging: false,
      smearing: false,
    };
    supportPoints.push(copyVec3(target));
  }
  const center = supportPoints.reduce(
    (sum, point) => vec3(sum.x + point.x / supportPoints.length, sum.y + point.y / supportPoints.length, sum.z + point.z / supportPoints.length),
    vec3(),
  );
  center.z = 0.48;
  const state: ClimberState = {
    com: center,
    energy: 100,
    slipProgress: 0,
    slipRisk: 0,
    zipWindow: 0,
    stable: true,
    falling: false,
    fallSpeed: 0,
    hipRotation: 0,
    movement: 0,
    limbs,
    supportHull: [],
  };
  rebuildSupportHull(state, block);
  return state;
}

export function limbRootAt(com: Vec3, limbId: LimbId): Vec3 {
  const side = limbId === 'leftHand' || limbId === 'leftFoot' ? -1 : 1;
  const hand = limbId === 'leftHand' || limbId === 'rightHand';
  return hand
    ? vec3(com.x + side * 0.22, com.y + 0.28, com.z + 0.04)
    : vec3(com.x + side * 0.14, com.y - 0.14, com.z + 0.04);
}

export function limbRoot(state: ClimberState, limbId: LimbId): Vec3 {
  return limbRootAt(state.com, limbId);
}

export function limbReach(block: BoulderDefinition, limbId: LimbId): number {
  const base = limbId === 'leftHand' || limbId === 'rightHand' ? 1.08 : 1.15;
  return base * (1 - block.wall.overhang * 0.1);
}

function shiftCoMTowardLimbs(state: ClimberState): void {
  let x = 0;
  let y = 0;
  let count = 0;
  for (const limbId of LIMB_IDS) {
    const limb = state.limbs[limbId];
    x += limb.target.x;
    y += limb.target.y;
    count += 1;
  }
  state.com.x = lerp(state.com.x, x / count, 0.28);
  state.com.y = lerp(state.com.y, y / count, 0.28);
  state.com.z = 0.48;
}

export function placeLimb(
  state: ClimberState,
  block: BoulderDefinition,
  limbId: LimbId,
  holdId: string,
): ActionResult {
  if (state.falling) return { ok: false, message: 'Le grimpeur est en chute.' };
  const hold = findHold(block, holdId);
  if (!hold) return { ok: false, message: 'Prise introuvable.' };
  const root = limbRoot(state, limbId);
  const distance = distanceVec3(root, hold.position);
  const reach = limbReach(block, limbId);
  if (distance > reach * 1.12) {
    return { ok: false, message: `${limbLabel[limbId]} hors de portée (${distance.toFixed(2)} m).` };
  }
  const cost = distance * 0.65 + (1 - hold.gripQuality) * 2.5;
  if (state.energy <= cost) return { ok: false, message: 'Énergie insuffisante pour ce mouvement.' };
  const limb = state.limbs[limbId];
  const otherHand = limbId === 'leftHand' ? state.limbs.rightHand : limbId === 'rightHand' ? state.limbs.leftHand : null;
  const matchPenalty = otherHand?.holdId === holdId ? 2.5 : 0;
  limb.holdId = holdId;
  limb.target = copyVec3(hold.position);
  limb.flagging = false;
  limb.smearing = false;
  state.energy = clamp(state.energy - cost - matchPenalty, 0, 100);
  state.movement = 0.5;
  if (matchPenalty > 0) state.slipProgress = clamp(state.slipProgress + 0.06, 0, 1);
  hold.chalkWear = clamp(hold.chalkWear + 0.035, 0, 1);
  shiftCoMTowardLimbs(state);
  rebuildSupportHull(state, block);
  return {
    ok: true,
    message: matchPenalty > 0 ? `${limbLabel[limbId]} matchée, encombrement pénalisé.` : `${limbLabel[limbId]} placée.`,
  };
}

export function releaseLimb(
  state: ClimberState,
  block: BoulderDefinition,
  limbId: LimbId,
): ActionResult {
  if (state.falling) return { ok: false, message: 'Le grimpeur est en chute.' };
  const limb = state.limbs[limbId];
  if (!limb.holdId && !limb.flagging && !limb.smearing) {
    return { ok: false, message: `${limbLabel[limbId]} n'est déjà sur aucun appui.` };
  }
  const wasOnHold = limb.holdId !== null;
  limb.holdId = null;
  limb.flagging = false;
  limb.smearing = false;
  const home = homeForLimb(limbId);
  limb.target = vec3(home.x, home.y, 0.06);
  state.energy = clamp(state.energy - 0.5, 0, 100);
  state.movement = 0.3;
  shiftCoMTowardLimbs(state);
  rebuildSupportHull(state, block);
  return {
    ok: true,
    message: wasOnHold ? `${limbLabel[limbId]} lâche son appui.` : `${limbLabel[limbId]} se détache.`,
  };
}

export function moveLimbToPoint(
  state: ClimberState,
  block: BoulderDefinition,
  limbId: LimbId,
  target: Vec3,
  technique: 'flag' | 'smear',
): ActionResult {
  if (state.falling) return { ok: false, message: 'Le grimpeur est en chute.' };
  if (limbId !== 'leftFoot' && limbId !== 'rightFoot') {
    return { ok: false, message: 'Drapeau et adhérence sont réservés aux pieds.' };
  }
  const root = limbRoot(state, limbId);
  const distance = distanceVec3(root, target);
  if (distance > limbReach(block, limbId) * 1.12) {
    return { ok: false, message: 'Pied hors de portée.' };
  }
  const limb = state.limbs[limbId];
  limb.holdId = null;
  limb.target = copyVec3(target);
  limb.target.z = 0.025;
  limb.flagging = technique === 'flag';
  limb.smearing = technique === 'smear';
  state.energy = clamp(state.energy - distance * 0.35 - 1, 0, 100);
  state.movement = 0.35;
  shiftCoMTowardLimbs(state);
  rebuildSupportHull(state, block);
  return { ok: true, message: technique === 'flag' ? 'Drapeau posé.' : 'Adhérence sur le mur.' };
}

export function moveClimberBody(state: ClimberState, block: BoulderDefinition, target: Vec3): ActionResult {
  if (state.falling) return { ok: false, message: 'Le grimpeur est en chute.' };
  const delta = subVec3(target, state.com);
  const distance = lengthVec3(delta);
  if (distance < 0.015) return { ok: true, message: 'Buste déjà positionné.' };

  const maxStep = 0.32;
  const limitedDelta = distance > maxStep ? scaleVec3(delta, maxStep / distance) : delta;
  const desired = vec3(
    clamp(state.com.x + limitedDelta.x, -block.wall.width / 2 + 0.24, block.wall.width / 2 - 0.24),
    clamp(state.com.y + limitedDelta.y, 0.35, block.wall.height - 0.25),
    clamp(state.com.z + limitedDelta.z, 0.18, 0.68),
  );
  const actualDistance = distanceVec3(state.com, desired);
  if (actualDistance < 0.005) return { ok: true, message: 'Buste déjà positionné.' };

  for (const limbId of LIMB_IDS) {
    const reachDistance = distanceVec3(limbRootAt(desired, limbId), state.limbs[limbId].target);
    if (reachDistance > limbReach(block, limbId) * 1.12) {
      return { ok: false, message: `${limbLabel[limbId]} sera hors de portée.` };
    }
  }

  const cost = actualDistance * 4.5 + 0.6;
  if (state.energy <= cost) return { ok: false, message: 'Énergie insuffisante pour déplacer le buste.' };
  const previousSupport = signedSupportDistance(state.supportHull, state.com);
  state.com.x = desired.x;
  state.com.y = desired.y;
  state.com.z = desired.z;
  const supportImprovement = signedSupportDistance(state.supportHull, state.com) - previousSupport;
  state.energy = clamp(state.energy - cost, 0, 100);
  state.movement = 0.35;
  if (supportImprovement > 0) {
    state.slipProgress = clamp(state.slipProgress - supportImprovement * 0.65, 0, 1);
    state.slipRisk *= 0.92;
  } else if (supportImprovement < 0) {
    state.slipProgress = clamp(state.slipProgress - supportImprovement * 0.25, 0, 1);
  }
  return {
    ok: true,
    message: distance > maxStep ? 'Buste déplacé à la limite de sa portée.' : 'Buste déplacé — posture recalculée.',
  };
}

export function applyLimbForce(
  state: ClimberState,
  block: BoulderDefinition,
  limbId: LimbId,
  force: ForceDirection,
): ActionResult {
  if (state.falling) return { ok: false, message: 'Le grimpeur est en chute.' };
  const limb = state.limbs[limbId];
  if (!limb.holdId && !limb.flagging && !limb.smearing) {
    return { ok: false, message: 'Placez d’abord ce membre sur un appui.' };
  }
  const root = limbRoot(state, limbId);
  const towardLimb = subVec3(limb.target, root);
  if (lengthVec3(towardLimb) < 0.05) return { ok: false, message: 'Aucun angle d’effort disponible.' };
  const direction = force === 'pull' ? normalizeVec3(towardLimb) : scaleVec3(normalizeVec3(towardLimb), -1);
  const hand = limbId === 'leftHand' || limbId === 'rightHand';
  const hold = findHold(block, limb.holdId);
  const quality = hold?.gripQuality ?? block.wall.frictionCoeff;
  const step = (hand ? 0.16 : 0.13) * (0.75 + quality * 0.35);
  const result = moveClimberBody(state, block, vec3(
    state.com.x + direction.x * step,
    state.com.y + direction.y * step,
    state.com.z + direction.z * step,
  ));
  if (!result.ok) return result;

  state.energy = clamp(state.energy - (hand ? 1.2 : 0.8), 0, 100);
  state.slipProgress = clamp(state.slipProgress - (force === 'pull' ? 0.1 : 0.07) * quality, 0, 1);
  state.slipRisk *= 0.88;
  const action = force === 'pull' ? 'Traction' : 'Poussée';
  return { ok: true, message: `${action} avec ${limbLabel[limbId].toLowerCase()}.` };
}

export function isTopCompleted(state: ClimberState, block: BoulderDefinition): boolean {
  return block.top.hands.every((holdId) =>
    state.limbs.leftHand.holdId === holdId || state.limbs.rightHand.holdId === holdId,
  );
}

function handGrip(state: ClimberState, block: BoulderDefinition): number {
  let total = 0;
  let count = 0;
  for (const limbId of ['leftHand', 'rightHand'] as const) {
    const hold = findHold(block, state.limbs[limbId].holdId);
    if (hold) {
      total += hold.gripQuality * (1 - hold.chalkWear * 0.35);
      count += 1;
    }
  }
  return count === 0 ? 0 : total / count;
}

function handRest(state: ClimberState, block: BoulderDefinition): number {
  let total = 0;
  let count = 0;
  for (const limbId of ['leftHand', 'rightHand'] as const) {
    const hold = findHold(block, state.limbs[limbId].holdId);
    if (hold) {
      total += hold.restFactor;
      count += 1;
    }
  }
  return count === 0 ? 0 : total / count;
}

export function stepPhysics(
  state: ClimberState,
  block: BoulderDefinition,
  deltaSeconds: number,
  frame: PhysicsFrame,
): void {
  const dt = clamp(deltaSeconds, 0, 0.05);
  const wasFalling = state.falling;
  const previousSlip = state.slipProgress;
  frame.event = 'none';

  if (state.falling) {
    state.fallSpeed += 9.81 * dt;
    state.com.y -= state.fallSpeed * dt;
    frame.falling = true;
    frame.energy = state.energy;
    frame.slipProgress = 1;
    frame.slipRisk = 1;
    frame.zipWindow = 0;
    frame.stable = false;
    frame.supportDistance = -1;
    frame.resting = false;
    return;
  }

  state.movement = Math.max(0, state.movement - dt);
  const supportDistance = signedSupportDistance(state.supportHull, state.com);
  const grip = handGrip(state, block);
  const rest = handRest(state, block);
  const resting = supportDistance > 0.025 && state.movement <= 0 && rest >= 0.42 && state.energy < 99.9;
  const strain = clamp(
    0.32 + Math.max(0, -supportDistance) * 2.8 + block.wall.overhang * 0.62 + (1 - grip) * 1.35,
    0,
    4,
  );

  if (resting) {
    state.energy = clamp(state.energy + (1.1 + rest * 2.8) * dt, 0, 100);
    state.slipProgress = clamp(state.slipProgress - dt * 0.38, 0, 1);
  } else {
    state.energy = clamp(state.energy - strain * dt, 0, 100);
  }

  const riskTarget = clamp(
    Math.max(0, -supportDistance) * 1.9 +
      (1 - grip) * 0.32 +
      block.wall.overhang * 0.12 +
      (state.energy < 20 ? 0.18 : 0) -
      (resting ? 0.18 : 0),
    0,
    1,
  );
  const response = riskTarget > state.slipRisk + 0.08 || state.slipProgress > 0 ? 4.5 : 1.4;
  state.slipRisk = lerp(state.slipRisk, riskTarget, clamp(dt * response, 0, 1));

  if (state.slipRisk > 0.5) {
    state.slipProgress = clamp(
      state.slipProgress + (state.slipRisk - 0.4) * dt * (1.35 + block.wall.overhang),
      0,
      1,
    );
  } else if (supportDistance > 0.08) {
    state.slipProgress = clamp(state.slipProgress - dt * 0.55, 0, 1);
  }

  state.stable = supportDistance > 0.025 && state.slipProgress < 0.3;
  state.zipWindow = state.slipProgress > 0 && state.slipProgress < 1
    ? (1 - state.slipProgress) * (0.5 + (state.energy / 100) * 1.5) * Math.max(0.25, grip)
    : 0;

  if (state.slipProgress >= 1) {
    state.falling = true;
    state.fallSpeed = 0.5;
  }

  frame.energy = state.energy;
  frame.slipProgress = state.slipProgress;
  frame.slipRisk = state.slipRisk;
  frame.zipWindow = state.zipWindow;
  frame.stable = state.stable;
  frame.falling = state.falling;
  frame.supportDistance = supportDistance;
  frame.resting = resting;
  if (!wasFalling && state.falling) frame.event = 'fall';
  else if (previousSlip <= 0 && state.slipProgress > 0) frame.event = 'slip';
  else if (resting && state.energy < 98) frame.event = 'rest';
}
