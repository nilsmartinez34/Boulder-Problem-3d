import { findHold } from '../domain/block';
import type { ActionResult, BoulderDefinition, ClimberState, LimbId, TechniqueId } from '../domain/types';
import { clamp, copyVec3 } from './math';
import { limbReach, limbRoot, rebuildSupportHull } from './physics';
import { distanceVec3 } from './math';

export function applyTechnique(
  state: ClimberState,
  block: BoulderDefinition,
  technique: TechniqueId,
  limbId: LimbId,
): ActionResult {
  if (state.falling) return { ok: false, message: 'Trop tard : le grimpeur chute.' };
  const limb = state.limbs[limbId];
  const foot = limbId === 'leftFoot' || limbId === 'rightFoot';
  const hand = limbId === 'leftHand' || limbId === 'rightHand';

  if ((technique === 'flag' || technique === 'smear' || technique === 'dropKnee') && !foot) {
    return { ok: false, message: 'Sélectionne un pied pour cette technique.' };
  }
  if (technique === 'match' && !hand) {
    return { ok: false, message: 'Le match est réservé aux mains.' };
  }

  switch (technique) {
    case 'flag': {
      const direction = limbId === 'leftFoot' ? -1 : 1;
      limb.holdId = null;
      limb.target.x += direction * 0.28;
      limb.target.z = 0.025;
      limb.flagging = true;
      limb.smearing = false;
      state.com.x -= direction * 0.12;
      state.slipProgress = clamp(state.slipProgress - 0.24, 0, 1);
      state.slipRisk *= 0.72;
      state.energy = clamp(state.energy - 1.5, 0, 100);
      state.movement = 0.25;
      rebuildSupportHull(state, block);
      return { ok: true, message: 'Drapeau : contre-poids appliqué.' };
    }
    case 'smear': {
      limb.holdId = null;
      limb.target.z = 0.025;
      limb.flagging = false;
      limb.smearing = true;
      const friction = block.wall.frictionCoeff * (1 - block.wall.overhang * 0.35);
      state.slipProgress = clamp(state.slipProgress - 0.18 * friction, 0, 1);
      state.slipRisk *= 0.82;
      state.energy = clamp(state.energy - 1, 0, 100);
      state.movement = 0.25;
      rebuildSupportHull(state, block);
      return { ok: true, message: `Adhérence : friction ${friction.toFixed(2)}.` };
    }
    case 'dropKnee': {
      const direction = limbId === 'leftFoot' ? 1 : -1;
      state.hipRotation = clamp(state.hipRotation + direction * 0.35, -1, 1);
      state.com.z = Math.max(0.16, state.com.z - 0.14);
      state.com.x += direction * 0.08;
      state.slipProgress = clamp(state.slipProgress - 0.3, 0, 1);
      state.slipRisk *= 0.65;
      state.energy = clamp(state.energy - 3, 0, 100);
      state.movement = 0.3;
      return { ok: true, message: 'Drop-knee : bassin rapproché du mur.' };
    }
    case 'hipRotation': {
      state.hipRotation = clamp(state.hipRotation + 0.22, -1, 1);
      state.com.z = Math.max(0.16, state.com.z - 0.08);
      state.slipProgress = clamp(state.slipProgress - 0.12, 0, 1);
      state.energy = clamp(state.energy - 1, 0, 100);
      return { ok: true, message: 'Rotation de bassin appliquée.' };
    }
    case 'match': {
      if (!limb.holdId) return { ok: false, message: 'Place d’abord cette main sur une prise.' };
      const other = limbId === 'leftHand' ? state.limbs.rightHand : state.limbs.leftHand;
      const hold = findHold(block, limb.holdId);
      if (!hold) return { ok: false, message: 'Prise introuvable.' };
      const otherRoot = limbRoot(state, other.id);
      if (distanceVec3(otherRoot, hold.position) > limbReach(block, other.id) * 1.12) {
        return { ok: false, message: 'L’autre main ne peut pas matcher.' };
      }
      other.holdId = hold.id;
      other.target = copyVec3(hold.position);
      other.flagging = false;
      other.smearing = false;
      state.energy = clamp(state.energy - 2, 0, 100);
      state.slipProgress = clamp(state.slipProgress + 0.06, 0, 1);
      rebuildSupportHull(state, block);
      return { ok: true, message: 'Match effectué avec pénalité d’encombrement.' };
    }
  }
}
