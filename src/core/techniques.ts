import { findHold } from '../domain/block';
import type { ActionResult, BoulderDefinition, ClimberState, LimbId, TechniqueId } from '../domain/types';
import { clamp, copyVec3 } from './math';
import { limbReach, limbRoot, rebuildSupportHull } from './physics';
import { distanceVec3 } from './math';

/**
 * Techniques d'escalade avancées : drapeau, adhérence, drop-knee, rotation de bassin, match.
 * Chaque technique modifie l'état du grimpeur (CoM, slipProgress, slipRisk, énergie, hipRotation)
 * et reconstruit l'enveloppe d'appuis si la géométrie des appuis change.
 * Appelées via HUD ou raccourcis quand le membre approprié est sélectionné.
 *
 * @module core/techniques
 */

/**
 * Applique une technique d'escalade avec le membre spécifié.
 * Vérifie : pas en chute, bon type de membre (pied pour flag/smear/dropKnee, main pour match).
 * Mutate `state` et retourne un ActionResult avec message pour l'HUD.
 *
 * Techniques :
 * - **flag** (pied) : Contre-poids latéral. Décale le pied latéralement (+/-0.28m), ramène CoM vers l'intérieur,
 *   réduit slipProgress (-0.24) et slipRisk (*0.72). Coût 1.5 énergie.
 * - **smear** (pied) : Adhérence sur le mur sans prise. Utilise friction mur * (1 - overhang*0.35).
 *   Réduit slipProgress proportionnellement, slipRisk *0.82. Coût 1 énergie.
 * - **dropKnee** (pied) : Rotation du bassin vers le mur. Modifie hipRotation, abaisse CoM.z (-0.14m),
 *   décale CoM.x. Forte réduction slipProgress (-0.3) et slipRisk (*0.65). Coût 3 énergie.
 * - **hipRotation** (buste) : Rotation douce du bassin. Abaisse CoM.z (-0.08m), augmente hipRotation.
 *   Réduit slipProgress (-0.12). Coût 1 énergie.
 * - **match** (main) : Place l'autre main sur la même prise. Vérifie portée de l'autre main.
 *   Pénalité énergie -2, slipProgress +0.06 (encombrement). Reconstruit supportHull.
 *
 * @param state État du grimpeur (muté)
 * @param block Définition du bloc (mur, prises)
 * @param technique Technique à appliquer ('flag' | 'smear' | 'dropKnee' | 'hipRotation' | 'match')
 * @param limbId Membre actif (doit correspondre au type de technique)
 * @returns ActionResult (ok + message descriptif, ou erreur)
 */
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
      // Drapeau : pied écarté latéralement comme contre-poids
      // direction : pied gauche -> -1 (gauche), pied droit -> +1 (droite)
      const direction = limbId === 'leftFoot' ? -1 : 1;
      limb.holdId = null;
      limb.target.x += direction * 0.28;
      limb.target.z = 0.025;
      limb.flagging = true;
      limb.smearing = false;
      // CoM se décale vers l'intérieur (opposé au pied drapeau)
      state.com.x -= direction * 0.12;
      state.slipProgress = clamp(state.slipProgress - 0.24, 0, 1);
      state.slipRisk *= 0.72;
      state.energy = clamp(state.energy - 1.5, 0, 100);
      state.movement = 0.25;
      rebuildSupportHull(state, block);
      return { ok: true, message: 'Drapeau : contre-poids appliqué.' };
    }
    case 'smear': {
      // Adhérence : pied plaqué au mur sans prise, utilise la friction du mur
      limb.holdId = null;
      limb.target.z = 0.025;
      limb.flagging = false;
      limb.smearing = true;
      // Friction effective réduite par le dévers
      const friction = block.wall.frictionCoeff * (1 - block.wall.overhang * 0.35);
      state.slipProgress = clamp(state.slipProgress - 0.18 * friction, 0, 1);
      state.slipRisk *= 0.82;
      state.energy = clamp(state.energy - 1, 0, 100);
      state.movement = 0.25;
      rebuildSupportHull(state, block);
      return { ok: true, message: `Adhérence : friction ${friction.toFixed(2)}.` };
    }
    case 'dropKnee': {
      // Drop-knee : genou rentré, bassin tourné et rapproché du mur
      // direction : pied gauche -> +1 (bassin vers droite), pied droit -> -1 (bassin vers gauche)
      const direction = limbId === 'leftFoot' ? 1 : -1;
      state.hipRotation = clamp(state.hipRotation + direction * 0.35, -1, 1);
      state.com.z = Math.max(0.16, state.com.z - 0.14);  // Rapproche du mur (min 0.16m)
      state.com.x += direction * 0.08;
      state.slipProgress = clamp(state.slipProgress - 0.3, 0, 1);
      state.slipRisk *= 0.65;
      state.energy = clamp(state.energy - 3, 0, 100);
      state.movement = 0.3;
      return { ok: true, message: 'Drop-knee : bassin rapproché du mur.' };
    }
    case 'hipRotation': {
      // Rotation de bassin douce (sans drop-knee complet)
      state.hipRotation = clamp(state.hipRotation + 0.22, -1, 1);
      state.com.z = Math.max(0.16, state.com.z - 0.08);
      state.slipProgress = clamp(state.slipProgress - 0.12, 0, 1);
      state.energy = clamp(state.energy - 1, 0, 100);
      return { ok: true, message: 'Rotation de bassin appliquée.' };
    }
    case 'match': {
      // Match : les deux mains sur la même prise
      if (!limb.holdId) return { ok: false, message: 'Place d’abord cette main sur une prise.' };
      const other = limbId === 'leftHand' ? state.limbs.rightHand : state.limbs.leftHand;
      const hold = findHold(block, limb.holdId);
      if (!hold) return { ok: false, message: 'Prise introuvable.' };
      // Vérifie que l'autre main peut atteindre la prise
      const otherRoot = limbRoot(state, other.id);
      if (distanceVec3(otherRoot, hold.position) > limbReach(block, other.id) * 1.12) {
        return { ok: false, message: 'L’autre main ne peut pas matcher.' };
      }
      other.holdId = hold.id;
      other.target = copyVec3(hold.position);
      other.flagging = false;
      other.smearing = false;
      state.energy = clamp(state.energy - 2, 0, 100);
      state.slipProgress = clamp(state.slipProgress + 0.06, 0, 1);  // Pénalité encombrement
      rebuildSupportHull(state, block);
      return { ok: true, message: 'Match effectué avec pénalité d’encombrement.' };
    }
  }
}
