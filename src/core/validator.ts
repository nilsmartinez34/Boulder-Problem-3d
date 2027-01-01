import { createClimberState } from './physics';
import { clamp, distanceVec3, signedSupportDistance } from './math';
import { findHold } from '../domain/block';
import type { BoulderDefinition, ValidationIssue, ValidationReport } from '../domain/types';

/**
 * Validateur de blocs d'escalade (route setter).
 * Exécuté dans un Web Worker pour ne pas bloquer le thread principal.
 * Vérifie : départ valide (4 appuis distincts), top existant, stabilité départ,
 * connectivité graphe (portée anatomique), prises isolées, espacements excessifs,
 * marge énergétique estimée, prises hors mur, paramètres invalides.
 * Retourne un ValidationReport avec score, issues (error/warning/info) et stats.
 *
 * @module core/validator
 */

const HAND_REACH = 1.08;  // Portée de référence pour le graphe de connectivité (m)

/**
 * Vérifie que toutes les valeurs d'un tableau sont uniques.
 * @param values Tableau de chaînes
 * @returns true si toutes uniques
 */
function uniqueValues(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

/**
 * Valide la configuration de départ : 2 mains + 2 pieds distincts, tous existants dans le bloc.
 * @param block Définition du bloc
 * @returns true si départ valide
 */
function startIsValid(block: BoulderDefinition): boolean {
  const handIds = block.start.hands;
  const footIds = block.start.feet;
  return (
    handIds.length === 2 &&
    footIds.length === 2 &&
    uniqueValues(handIds) &&
    uniqueValues(footIds) &&
    uniqueValues([...handIds, ...footIds]) &&
    handIds.every((id) => findHold(block, id) !== undefined) &&
    footIds.every((id) => findHold(block, id) !== undefined)
  );
}

/**
 * Construit le graphe de connectivité entre prises basé sur la portée anatomique.
 * Effectue un BFS depuis les prises de départ (mains) pour trouver les prises accessibles.
 * Calcule aussi le maxReachRatio (distance max entre prises voisines / portée).
 *
 * @param block Définition du bloc
 * @returns { visited: Set des IDs accessibles, adjacency: Map liste adjacence, maxReachRatio }
 */
function buildConnectivity(block: BoulderDefinition): {
  visited: Set<string>;
  adjacency: Map<string, string[]>;
  maxReachRatio: number;
} {
  const adjacency = new Map<string, string[]>();
  let maxReachRatio = 0;
  // Portée effective réduite par le dévers
  const reach = HAND_REACH * (1 - block.wall.overhang * 0.12);
  for (const hold of block.holds) adjacency.set(hold.id, []);
  // Crée les arêtes : deux prises connectées si distance <= portée
  for (let i = 0; i < block.holds.length; i += 1) {
    for (let j = i + 1; j < block.holds.length; j += 1) {
      const a = block.holds[i];
      const b = block.holds[j];
      const distance = distanceVec3(a.position, b.position);
      if (distance <= reach) {
        adjacency.get(a.id)?.push(b.id);
        adjacency.get(b.id)?.push(a.id);
      }
    }
  }

  // Max reach ratio = plus grand écart entre prises voisines / portée
  for (const hold of block.holds) {
    let nearest = Number.POSITIVE_INFINITY;
    for (const other of block.holds) {
      if (other.id !== hold.id) nearest = Math.min(nearest, distanceVec3(hold.position, other.position));
    }
    if (Number.isFinite(nearest)) maxReachRatio = Math.max(maxReachRatio, nearest / reach);
  }

  // BFS depuis les prises de départ (mains)
  const visited = new Set<string>();
  const queue: string[] = [];
  for (const id of block.start.hands) {
    if (adjacency.has(id)) {
      visited.add(id);
      queue.push(id);
    }
  }
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    for (const next of adjacency.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return { visited, adjacency, maxReachRatio };
}

/**
 * Valide un bloc d'escalade complet.
 * Exécuté dans le worker de validation (src/workers/validation.worker.ts).
 *
 * Vérifications (dans l'ordre) :
 * 1. **INVALID_START** (error) : départ = 2 mains + 2 pieds distincts existants
 * 2. **INVALID_TOP** (error) : top non vide, toutes prises existantes
 * 3. **START_UNSTABLE** (error) : CoM de départ dans l'enveloppe d'appuis (marge > 0.08m)
 * 4. **TOP_UNREACHABLE** (error) : au moins une prise de top accessible depuis le départ
 * 5. **ISOLATED_HOLDS** (warning) : prises non connectées au graphe
 * 6. **LONG_REACH** (warning) : maxReachRatio > 1.35 (prises très espacées)
 * 7. **LOW_ENERGY_MARGIN** (warning) : énergie estimée < 35 si top accessible
 * 8. **OUTSIDE_WALL** (error) : prises hors limites du mur (width/height)
 * 9. **INVALID_HOLD_PARAMETERS** (error) : gripQuality/restFactor/chalkWear ∈ [0,1],
 *    frictionCoeff ∈ [0,2], depthMm >= 0
 *
 * Score = f(énergie estimée, départ valide, top accessible, nb erreurs)
 *
 * @param block Définition du bloc à valider
 * @returns ValidationReport avec ok, score (0-100), issues[], stats
 */
export function validateBlock(block: BoulderDefinition): ValidationReport {
  const issues: ValidationIssue[] = [];
  const startValid = startIsValid(block);
  const topValid = block.top.hands.length > 0 && block.top.hands.every((id) => findHold(block, id) !== undefined);
  if (!startValid) {
    issues.push({
      severity: 'error',
      code: 'INVALID_START',
      message: 'Le départ doit contenir deux mains et deux pieds sur des prises existantes et distinctes.',
    });
  }
  if (!topValid) {
    issues.push({
      severity: 'error',
      code: 'INVALID_TOP',
      message: 'Le top doit contenir au moins une prise existante.',
    });
  }

  const state = createClimberState(block);
  const startDistance = signedSupportDistance(state.supportHull, state.com);
  if (startValid && startDistance < -0.08) {
    issues.push({
      severity: 'error',
      code: 'START_UNSTABLE',
      message: 'Le CoM de départ sort de l’enveloppe des appuis.',
    });
  }

  const { visited, maxReachRatio } = buildConnectivity(block);
  const topReachable = topValid && block.top.hands.some((id) => visited.has(id));
  if (startValid && !topReachable) {
    issues.push({
      severity: 'error',
      code: 'TOP_UNREACHABLE',
      message: 'Aucune chaîne de mouvements accessibles ne relie le départ au top.',
      holdIds: block.top.hands,
    });
  }

  const unreachable = block.holds.filter((hold) => !visited.has(hold.id));
  if (unreachable.length > 0) {
    issues.push({
      severity: 'warning',
      code: 'ISOLATED_HOLDS',
      message: `${unreachable.length} prise(s) sont hors du graphe de connectivité.`,
      holdIds: unreachable.map((hold) => hold.id),
    });
  }

  if (maxReachRatio > 1.35) {
    issues.push({
      severity: 'warning',
      code: 'LONG_REACH',
      message: 'Certaines prises sont très espacées ; vérifiez les mouvements de traction.',
    });
  }

  // Estimation énergie : base 100 - coût prises visitées - pénalité dévers - pénalité écart
  let energyCost = 0;
  for (const hold of block.holds) {
    if (visited.has(hold.id)) energyCost += (1 - hold.gripQuality) * 1.8;
  }
  const estimatedEnergy = clamp(
    Math.round(100 - energyCost * 3 - block.wall.overhang * 18 - Math.max(0, maxReachRatio - 1) * 12),
    0,
    100,
  );
  if (estimatedEnergy < 35 && topReachable) {
    issues.push({
      severity: 'warning',
      code: 'LOW_ENERGY_MARGIN',
      message: 'La marge d’énergie estimée est faible ; ajoutez des prises de repos.',
    });
  }

  const outside = block.holds.filter((hold) =>
    hold.position.x < -block.wall.width / 2 ||
    hold.position.x > block.wall.width / 2 ||
    hold.position.y < 0 ||
    hold.position.y > block.wall.height,
  );
  if (outside.length > 0) {
    issues.push({
      severity: 'error',
      code: 'OUTSIDE_WALL',
      message: 'Au moins une prise sort des limites du mur.',
      holdIds: outside.map((hold) => hold.id),
    });
  }

  const invalidParameters = block.holds.filter((hold) =>
    hold.gripQuality < 0 || hold.gripQuality > 1 ||
    hold.restFactor < 0 || hold.restFactor > 1 ||
    hold.chalkWear < 0 || hold.chalkWear > 1 ||
    hold.frictionCoeff < 0 || hold.frictionCoeff > 2 ||
    hold.depthMm < 0,
  );
  if (invalidParameters.length > 0) {
    issues.push({
      severity: 'error',
      code: 'INVALID_HOLD_PARAMETERS',
      message: 'Certaines prises ont des paramètres hors de leur plage valide.',
      holdIds: invalidParameters.map((hold) => hold.id),
    });
  }

  const errorCount = issues.filter((issue) => issue.severity === 'error').length;
  const score = clamp(
    Math.round(estimatedEnergy * 0.65 + (startValid ? 15 : 0) + (topReachable ? 20 : 0) - errorCount * 12),
    0,
    100,
  );
  return {
    ok: errorCount === 0,
    score,
    issues,
    stats: {
      holdCount: block.holds.length,
      startValid,
      topReachable,
      maxReachRatio: Number(maxReachRatio.toFixed(2)),
      estimatedEnergy,
      connectedHolds: visited.size,
    },
  };
}
