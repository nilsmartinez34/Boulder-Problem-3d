import type { ClimberState, LimbId, Vec3 } from '../domain/types';
import { LIMB_IDS, limbRoot } from './physics';
import { addVec3, copyVec3, lengthVec3, scaleVec3, subVec3, vec3 } from './math';

/**
 * Posture libre (mode "Test physique") : le grimpeur flotte en l'air sans gravité,
 * sans énergie, sans glissade, sans chute. Les membres sont limités par leur
 * portée anatomique. Le déplacement du buste emmène tous les membres avec lui.
 * Utilisé pour tester les mobilités et l'IK visuel sans contraintes de gameplay.
 *
 * @module core/freePose
 */

const handReach = 1.04;  // Portée main en mode libre (m)
const footReach = 1.16;  // Portée pied en mode libre (m)

/**
 * Crée l'état initial pour le mode Test Physique.
 * Grimpeur centré face au mur (x=0), CoM à y=1.6m, z=0.6m.
 * Membres en position naturelle écartée, sans prise (holdId=null).
 * Énergie=100 mais non utilisée, stable=true, pas de supportHull.
 * @returns ClimberState initialisé pour le mode libre
 */
export function createFreePoseState(): ClimberState {
  const com = vec3(0, 1.6, 0.6);
  const state: ClimberState = {
    com,
    energy: 100,
    slipProgress: 0,
    slipRisk: 0,
    zipWindow: 0,
    stable: true,
    falling: false,
    fallSpeed: 0,
    hipRotation: 0,
    movement: 0,
    limbs: {} as ClimberState['limbs'],
    supportHull: [],
  };
  const targets: Record<LimbId, Vec3> = {
    leftHand: vec3(-0.45, 1.95, 0.65),
    rightHand: vec3(0.45, 1.95, 0.65),
    leftFoot: vec3(-0.25, 1.05, 0.65),
    rightFoot: vec3(0.25, 1.05, 0.65),
  };
  for (const limbId of LIMB_IDS) {
    state.limbs[limbId] = {
      id: limbId,
      holdId: null,
      target: targets[limbId],
      flagging: false,
      smearing: false,
    };
  }
  return state;
}

/**
 * Déplace un membre en mode libre vers une cible, clampé à sa portée anatomique.
 * Pas de prise (holdId=null), pas de drapeau/adérence. Met à jour movement pour feedback visuel.
 * @param state État du grimpeur (muté)
 * @param limbId Membre à déplacer
 * @param target Position cible demandée (sera clampée à la portée)
 * @returns Position finale du membre (après clamp)
 */
export function moveFreeLimb(state: ClimberState, limbId: LimbId, target: Vec3): Vec3 {
  const root = limbRoot(state, limbId);
  const offset = subVec3(target, root);
  const distance = lengthVec3(offset);
  const reach = limbId === 'leftHand' || limbId === 'rightHand' ? handReach : footReach;
  const clamped = distance > reach ? addVec3(root, scaleVec3(offset, reach / distance)) : copyVec3(target);
  const limb = state.limbs[limbId];
  limb.holdId = null;
  limb.target = clamped;
  limb.flagging = false;
  limb.smearing = false;
  state.movement = 0.2;
  return copyVec3(clamped);
}

/**
 * Déplace le buste (CoM) en mode libre et emmène tous les membres avec lui
 * (translation rigide de toute la posture). Utilisé pour drag du torse en mode test.
 * @param state État du grimpeur (muté)
 * @param target Nouvelle position du CoM
 * @returns Nouveau CoM (copie)
 */
export function moveFreeBody(state: ClimberState, target: Vec3): Vec3 {
  const delta = subVec3(target, state.com);
  state.com = copyVec3(target);
  for (const limbId of LIMB_IDS) {
    state.limbs[limbId].target = addVec3(state.limbs[limbId].target, delta);
  }
  state.movement = 0.2;
  return copyVec3(state.com);
}
