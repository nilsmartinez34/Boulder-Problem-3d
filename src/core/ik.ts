import type { LimbId, Vec3 } from '../domain/types';
import { clamp } from './math';
import { applyJointConstraints } from './anatomy';

/**
 * Inverse Kinematics à deux os (two-bone IK) pour les membres du grimpeur.
 * Résout la position du joint (coude/genou) et de l'extrémité (main/pied)
 * pour atteindre une cible depuis une racine (épaule/hanche), en conservant
 * les longueurs des segments osseux.
 *
 * Utilise la méthode analytique classique (loi des cosinus) avec un hint de pliage
 * pour choisir l'orientation du joint (devant/derrière, gauche/droite).
 * Optionnellement applique des contraintes anatomiques articulaires.
 *
 * @module core/ik
 */

/**
 * Résout une chaîne IK à deux segments.
 *
 * Algorithme :
 * 1. Calcule la distance racine→cible, la borne entre [minReach, maxReach]
 * 2. Place l'extrémité (end) sur la ligne racine→cible à la distance clampée
 * 3. Calcule la position du joint via la loi des cosinus (along, height)
 * 4. Utilise `bendHint` pour orienter le plan de pliage (devant/derrière le membre)
 * 5. Si `limbId` fourni, applique les contraintes anatomiques (amplitudes articulaires)
 *
 * Les sorties `outJoint` et `outEnd` sont mutées in-place pour éviter les allocations
 * dans la boucle de rendu/physique (pattern scratch object).
 *
 * @param root Position de la racine du membre (épaule ou hanche) en mètres
 * @param target Position cible à atteindre (prise ou point mur) en mètres
 * @param upperLength Longueur du segment proximal (bras/cuisse) en mètres
 * @param lowerLength Longueur du segment distal (avant-bras/tibia) en mètres
 * @param bendHint Vecteur indicateur de direction de pliage (non normalisé).
 *                 Détermine de quel côté du plan racine-cible le joint se place.
 *                 Ex: (0, 1, 0) = pliage vers l'avant, (1, 0, 0) = vers la droite.
 * @param outJoint Objet Vec3 pré-alloué pour recevoir la position du joint (muté)
 * @param outEnd Objet Vec3 pré-alloué pour recevoir la position de l'extrémité (muté)
 * @param limbId Identifiant du membre (optionnel). Si fourni, applique
 *               `applyJointConstraints` pour respecter les amplitudes physiologiques.
 * @returns void (sorties via mutation de outJoint/outEnd)
 */
export function solveTwoBoneIK(
  root: Vec3,
  target: Vec3,
  upperLength: number,
  lowerLength: number,
  bendHint: Vec3,
  outJoint: Vec3,
  outEnd: Vec3,
  limbId?: LimbId,
): void {
  // Vecteur racine→cible et distance brute
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const dz = target.z - root.z;
  const rawDistance = Math.hypot(dx, dy, dz);

  // Bornes de portée : max = somme des longueurs, min = différence absolue
  const maxReach = upperLength + lowerLength;
  const minReach = Math.abs(upperLength - lowerLength);
  // Clampe la distance atteignable (évite division par zéro avec 0.001)
  const distance = clamp(rawDistance, Math.max(minReach, 0.001), maxReach);

  // Direction unitaire racine→cible (fallback sur X si distance quasi-nulle)
  const ux = rawDistance > 1e-8 ? dx / rawDistance : 1;
  const uy = rawDistance > 1e-8 ? dy / rawDistance : 0;
  const uz = rawDistance > 1e-8 ? dz / rawDistance : 0;

  // Place l'extrémité sur la ligne à la distance clampée
  outEnd.x = root.x + ux * distance;
  outEnd.y = root.y + uy * distance;
  outEnd.z = root.z + uz * distance;

  // Loi des cosinus : distance racine→joint le long de l'axe (along)
  // along = (upper² - lower² + distance²) / (2 * distance)
  const along = (upperLength * upperLength - lowerLength * lowerLength + distance * distance) / (2 * distance);
  // Hauteur du triangle (distance perpendiculaire joint→axe)
  const height = Math.sqrt(Math.max(0, upperLength * upperLength - along * along));

  // Position du milieu du triangle sur l'axe
  const middleX = root.x + ux * along;
  const middleY = root.y + uy * along;
  const middleZ = root.z + uz * along;

  // Projection du hint sur l'axe pour en extraire la composante perpendiculaire
  const hintProjection = bendHint.x * ux + bendHint.y * uy + bendHint.z * uz;
  let px = bendHint.x - ux * hintProjection;
  let py = bendHint.y - uy * hintProjection;
  let pz = bendHint.z - uz * hintProjection;
  const perpendicularLength = Math.hypot(px, py, pz);

  // Si hint colinéaire à l'axe, choisit un plan par défaut (XY : -uy, ux)
  if (perpendicularLength < 1e-8) {
    px = -uy;
    py = ux;
    pz = 0;
  } else {
    // Normalise le vecteur perpendiculaire
    px /= perpendicularLength;
    py /= perpendicularLength;
    pz /= perpendicularLength;
  }

  // Position finale du joint = milieu + perpendiculaire * hauteur
  outJoint.x = middleX + px * height;
  outJoint.y = middleY + py * height;
  outJoint.z = middleZ + pz * height;

  // Contraintes anatomiques optionnelles (amplitudes articulaires)
  if (limbId) {
    const constrained = applyJointConstraints(root, outJoint, outEnd, limbId, lowerLength);
    outJoint.x = constrained.joint.x;
    outJoint.y = constrained.joint.y;
    outJoint.z = constrained.joint.z;
    outEnd.x = constrained.end.x;
    outEnd.y = constrained.end.y;
    outEnd.z = constrained.end.z;
  }
}
