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

/**
 * Moteur de physique de gameplay pour l'escalade de bloc.
 * Modèle lisible (pas un solveur de contacts rigide) centré sur :
 * - Enveloppe convexe d'appuis (support hull) et distance signée du CoM
 * - Énergie, repos, risque de glissade avec hystérésis
 * - Fenêtre zip (rattrapage) et chute contrôlée
 * - Portée anatomique, coût énergétique, techniques (drapeau, adhérence, drop-knee, bassin, match)
 *
 * Toutes les fonctions mutent `ClimberState` in-place. `PhysicsFrame` est un objet de sortie
 * réutilisé (scratch) pour éviter les allocations dans la boucle d'animation.
 *
 * @module core/physics
 */

export const LIMB_IDS: readonly LimbId[] = ['leftHand', 'rightHand', 'leftFoot', 'rightFoot'];

const limbLabel: Record<LimbId, string> = {
  leftHand: 'Main gauche',
  rightHand: 'Main droite',
  leftFoot: 'Pied gauche',
  rightFoot: 'Pied droit',
};

/**
 * Position de repos (home) d'un membre quand il n'est sur aucune prise.
 * Utilisé pour l'initialisation et quand un membre est relâché.
 * @param limbId Identifiant du membre
 * @returns Position Vec3 en mètres (repère mur XY, Z sortant)
 */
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

/**
 * Identifiant de la prise de départ pour un membre selon la définition du bloc.
 * @param block Définition du bloc (contient start.hands/feet)
 * @param limbId Membre concerné
 * @returns ID de la prise de départ ou null
 */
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

/**
 * Crée un objet PhysicsFrame initialisé (scratch object pour la boucle de physique).
 * Réutilisé à chaque frame pour éviter la pression GC.
 * @returns PhysicsFrame avec valeurs par défaut (énergie=100, stable=true)
 */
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

/**
 * Reconstruit l'enveloppe convexe des appuis (support hull) à partir des membres actifs.
 * Inclut : prises tenues, points de drapeau/adérence. Si aucun appui, utilise le CoM projeté au sol.
 * Mutate `state.supportHull`.
 * @param state État du grimpeur (muté)
 * @param block Définition du bloc pour retrouver les positions des prises
 */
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

/**
 * Crée l'état initial du grimpeur pour un bloc donné.
 * Place les 4 membres sur les prises de départ (ou home), calcule le CoM initial
 * comme centroïde des appuis, et construit l'enveloppe de support.
 * @param block Définition du bloc (mur, prises, départ)
 * @returns Nouveau ClimberState prêt à jouer
 */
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
  // Centroïde des 4 points d'appui initiaux
  const center = supportPoints.reduce(
    (sum, point) => vec3(sum.x + point.x / supportPoints.length, sum.y + point.y / supportPoints.length, sum.z + point.z / supportPoints.length),
    vec3(),
  );
  center.z = 0.48; // Hauteur typique du CoM au départ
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

/**
 * Calcule la position de la racine articulaire (épaule/hanche) d'un membre
 * relativement au CoM du grimpeur.
 * @param com Centre de masse du grimpeur
 * @param limbId Membre concerné
 * @returns Position de la racine en mètres
 */
export function limbRootAt(com: Vec3, limbId: LimbId): Vec3 {
  const side = limbId === 'leftHand' || limbId === 'leftFoot' ? -1 : 1;
  const hand = limbId === 'leftHand' || limbId === 'rightHand';
  return hand
    ? vec3(com.x + side * 0.22, com.y + 0.28, com.z + 0.04)   // Épaules : écart 0.44m, hauteur +0.28m
    : vec3(com.x + side * 0.14, com.y - 0.14, com.z + 0.04);   // Hanches : écart 0.28m, hauteur -0.14m
}

/**
 * Racine du membre pour l'état courant (raccourci vers `limbRootAt(state.com, ...)`).
 * @param state État du grimpeur
 * @param limbId Membre
 * @returns Position de la racine
 */
export function limbRoot(state: ClimberState, limbId: LimbId): Vec3 {
  return limbRootAt(state.com, limbId);
}

/**
 * Portée anatomique maximale d'un membre pour ce bloc.
 * Base : mains 1.08m, pieds 1.15m. Réduite par le dévers du mur (overhang).
 * @param block Définition du bloc (contient wall.overhang)
 * @param limbId Membre
 * @returns Portée en mètres
 */
export function limbReach(block: BoulderDefinition, limbId: LimbId): number {
  const base = limbId === 'leftHand' || limbId === 'rightHand' ? 1.08 : 1.15;
  return base * (1 - block.wall.overhang * 0.1);
}

/**
 * Déplace le CoM vers le centroïde des cibles des 4 membres (interpolation douce).
 * Appelé après chaque placement/relâchement/déplacement pour recalculer la posture.
 * @param state État du grimpeur (muté)
 */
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

/**
 * Place un membre sur une prise.
 * Vérifie : pas en chute, prise existe, portée anatomique (avec marge 12%), énergie suffisante.
 * Applique coût énergétique (distance + qualité de prise), pénalité match si deux mains sur même prise.
 * Met à jour chalkWear de la prise, recalcule CoM et support hull.
 * @param state État du grimpeur (muté)
 * @param block Définition du bloc
 * @param limbId Membre à placer
 * @param holdId ID de la prise cible
 * @returns ActionResult (ok + message, ou erreur)
 */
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

/**
 * Relâche un membre (retire de la prise, annule drapeau/adérence, ramène à home).
 * Coût énergétique faible (0.5). Recalcule CoM et support hull.
 * @param state État du grimpeur (muté)
 * @param block Définition du bloc
 * @param limbId Membre à relâcher
 * @returns ActionResult
 */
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

/**
 * Place un pied en drapeau (flag) ou en adhérence (smear) sur un point du mur.
 * Réservé aux pieds. Pas de prise (holdId = null). Z cible = 0.025m (collé au mur).
 * Coût : distance * 0.35 + 1. Recalcule CoM et support hull.
 * @param state État du grimpeur (muté)
 * @param block Définition du bloc
 * @param limbId Pied concerné (leftFoot/rightFoot)
 * @param target Point cible sur le mur (XY), Z ignoré
 * @param technique 'flag' ou 'smear'
 * @returns ActionResult
 */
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

/**
 * Déplace le buste (CoM) par drag du joueur.
 * Vérifie : pas en chute, distance > seuil, limite maxStep (0.32m), bornes dans le mur,
 * tous les membres restent à portée après déplacement.
 * Coût : distance * 4.5 + 0.6. Met à jour slipProgress/slipRisk selon amélioration/détérioration du support.
 * @param state État du grimpeur (muté)
 * @param block Définition du bloc
 * @param target Position cible du CoM (sera clampée)
 * @returns ActionResult
 */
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

  // Vérifie que tous les membres restent à portée après le déplacement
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

/**
 * Applique une force de traction (pull) ou poussée (push) avec un membre.
 * Direction = vecteur racine→cible (pull) ou opposé (push). Amplitude modulée par qualité de prise.
 * Délègue le déplacement du CoM à `moveClimberBody`. Réduit slipProgress et slipRisk.
 * @param state État du grimpeur (muté)
 * @param block Définition du bloc
 * @param limbId Membre actif
 * @param force 'pull' (tirer) ou 'push' (pousser)
 * @returns ActionResult
 */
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

/**
 * Vérifie si le top est validé : les deux mains sur les prises de top (ou une main sur chaque).
 * @param state État du grimpeur
 * @param block Définition du bloc (contient top.hands)
 * @returns true si top complété
 */
export function isTopCompleted(state: ClimberState, block: BoulderDefinition): boolean {
  return block.top.hands.every((holdId) =>
    state.limbs.leftHand.holdId === holdId || state.limbs.rightHand.holdId === holdId,
  );
}

/**
 * Qualité de préhension moyenne des mains (pondérée par usure magnésie).
 * @param state État du grimpeur
 * @param block Définition du bloc
 * @returns Moyenne gripQuality * (1 - chalkWear * 0.35) sur les mains en prise, 0 si aucune
 */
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

/**
 * Facteur de repos moyen des mains.
 * @param state État du grimpeur
 * @param block Définition du bloc
 * @returns Moyenne restFactor sur les mains en prise, 0 si aucune
 */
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

/**
 * Pas de simulation physique principal (appelé chaque frame).
 * Met à jour : énergie, slipProgress, slipRisk, zipWindow, stable, falling, fallSpeed.
 * Remplit `frame` (objet scratch) avec les valeurs courantes pour l'HUD.
 *
 * Logique :
 * - Si falling : chute libre (g=9.81), frame reflecte état de chute
 * - Sinon : calcule supportDistance, grip, rest, resting
 *   - resting : CoM bien dans hull + pas de mouvement + bon restFactor + énergie < 99.9
 *   - strain : dépense de base + instabilité + dévers + mauvaise prise
 *   - énergie : récupère si resting, sinon dépense strain*dt
 *   - slipRisk : cible basée sur instabilité, grip, dévers, énergie faible, repos
 *     réponse rapide (4.5) si risque élevé ou slip en cours, lente (1.4) sinon
 *   - slipProgress : augmente si slipRisk > 0.5, diminue si bien supporté (>0.08)
 *   - stable : supportDistance > 0.025 ET slipProgress < 0.3
 *   - zipWindow : ouverte si 0 < slipProgress < 1, amplitude = f(slipProgress, énergie, grip)
 *   - falling : déclenché si slipProgress >= 1
 * - frame.event : 'fall' | 'slip' | 'rest' | 'none' pour feedback HUD
 *
 * @param state État du grimpeur (muté)
 * @param block Définition du bloc
 * @param deltaSeconds Temps écoulé depuis dernier frame (clampé à 50ms max)
 * @param frame Objet PhysicsFrame pré-alloué (muté pour sortie)
 */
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
