/**
 * Contrats de types du domaine (pure TypeScript, sans dépendance Three.js).
 * Utilisés par la physique, le validateur, le route setter, et le jeu.
 * Versionnés via `schemaVersion` dans BoulderDefinition.
 *
 * @module domain/types
 */

/**
 * Vecteur 3D simple (x, y, z en mètres).
 * Repère : mur dans plan XY (Z=0), Z positif sort du mur, Y vertical.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Identifiant des 4 membres du grimpeur. */
export type LimbId = 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot';
/** Sélection UI : un membre ou le torse. */
export type BodySelection = LimbId | 'torso';
/** Style visuel/physique du bloc. */
export type BlockStyle = 'comp' | 'psycho' | 'spray';
/** Mode de jeu. */
export type GameMode = 'free' | 'competition';
/** Typologie des prises d'escalade. */
export type HoldType =
  | 'bac'           // Grande prise plate, préhension aisée
  | 'reglette'      // Prise fine, doigts à plat
  | 'arquée'        // Prise courbe, doigts arqués
  | 'bidoigt'       // Prise pour 2 doigts
  | 'inversée'      // Prise orientée vers le bas
  | 'plat'          // Prise plate, adhérence
  | 'volume'        // Volume/macro
  | 'compression';  // Prise par compression (dièdre, arête)

/**
 * Définition complète d'une prise.
 * - `position` + `rotation` (Euler XYZ radians) + `scale` composent la matrice TRS (T*R*S, column-major).
 * - `depthMm` : profondeur physique d'encastrement (mm), ne remplace pas scale.
 * - `gripQuality` ∈ [0,1] : qualité de préhension intrinsèque.
 * - `directionVector` : vecteur de traction optimal (normalisé à l'usage).
 * - `frictionCoeff` ∈ [0,2] : coefficient de frottement local.
 * - `restFactor` ∈ [0,1] : capacité de récupération d'énergie.
 * - `chalkWear` ∈ [0,1] : usure de magnésie (augmente au fil des utilisations).
 * - `tags` : marqueurs sémantiques ('start', 'top', 'hand', 'foot', 'rest', etc.).
 */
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

/**
 * Définition d'un volume/macro (dièdre, arête, dévers, macro).
 * Même transform TRS que les prises. Pas de paramètres physiques propres.
 */
export interface VolumeDefinition {
  id: string;
  kind: 'dihedral' | 'arete' | 'devers' | 'macro';
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

/**
 * Paramètres du mur.
 * - `width`/`height` en mètres (bornes du mur dans le plan XY).
 * - `overhang` ∈ [0, ~1] : dévers (0 = vertical, >0 = déversant).
 * - `frictionCoeff` : frottement de base du mur (pour smearing).
 */
export interface WallDefinition {
  width: number;
  height: number;
  overhang: number;
  frictionCoeff: number;
}

/**
 * Définition complète d'un bloc (boulder problem).
 * `schemaVersion` = 1 (incrémenter si format change).
 * Contient mur, prises, volumes, départ (4 appuis), top (mains).
 */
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
    hands: [string, string];  // IDs des 2 prises de départ mains
    feet: [string, string];   // IDs des 2 prises de départ pieds
  };
  top: {
    hands: string[];          // IDs des prises de top (sortie)
  };
}

/**
 * État d'un membre à un instant donné.
 * - `holdId` : null si pas sur prise (flag/smear/libre)
 * - `target` : position cible (prise ou point mur)
 * - `flagging` : true si drapeau (pied latéral sans prise)
 * - `smearing` : true si adhérence (pied plaqué au mur)
 */
export interface LimbState {
  id: LimbId;
  holdId: string | null;
  target: Vec3;
  flagging: boolean;
  smearing: boolean;
}

/** Mapping des 4 membres par leur ID. */
export type LimbStates = Record<LimbId, LimbState>;

/**
 * État complet du grimpeur (mutable, mis à jour par stepPhysics).
 * - `com` : centre de masse (m)
 * - `energy` ∈ [0, 100] : énergie restante
 * - `slipProgress` ∈ [0, 1] : progression vers la glissade/chute (1 = chute)
 * - `slipRisk` ∈ [0, 1] : risque instantané de glissade
 * - `zipWindow` ∈ [0, ∞) : fenêtre de rattrapage (secondes équivalent), >0 si slipProgress∈(0,1)
 * - `stable` : CoM bien dans enveloppe d'appuis ET slipProgress < 0.3
 * - `falling` / `fallSpeed` : état de chute libre
 * - `hipRotation` ∈ [-1, 1] : rotation du bassin (drop-knee, etc.)
 * - `movement` : amortissement visuel récent (décroît avec dt)
 * - `limbs` : état des 4 membres
 * - `supportHull` : enveloppe convexe des appuis (XY), mise à jour par rebuildSupportHull
 */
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

/**
 * Frame de sortie de stepPhysics (objet scratch réutilisé pour éviter GC).
 * Contient les valeurs courantes pour l'HUD et la logique de jeu.
 * `event` : 'none' | 'slip' | 'fall' | 'rest' pour déclencher feedbacks.
 */
export interface PhysicsFrame {
  energy: number;
  slipProgress: number;
  slipRisk: number;
  zipWindow: number;
  stable: boolean;
  falling: boolean;
  supportDistance: number;  // Distance signée CoM→enveloppe (m)
  resting: boolean;         // En repos (récupération énergie)
  event: 'none' | 'slip' | 'fall' | 'rest';
}

/** Techniques d'escalade disponibles. */
export type TechniqueId = 'flag' | 'smear' | 'dropKnee' | 'hipRotation' | 'match';
/** Direction de force appliquée par un membre. */
export type ForceDirection = 'pull' | 'push';

/** Résultat d'une action (placement, technique, force, etc.). */
export interface ActionResult {
  ok: boolean;
  message: string;
}

/** Sévérité d'un problème de validation. */
export type ValidationSeverity = 'error' | 'warning' | 'info';

/** Problème détecté lors de la validation d'un bloc. */
export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;           // Code machine (ex: 'INVALID_START', 'TOP_UNREACHABLE')
  message: string;        // Message lisible
  holdIds?: string[];     // IDs des prises concernées (optionnel)
}

/** Rapport complet de validation d'un bloc. */
export interface ValidationReport {
  ok: boolean;            // true si aucune erreur
  score: number;          // Score 0-100 (énergie estimée + bonus départ/top - pénalités erreurs)
  issues: ValidationIssue[];
  stats: {
    holdCount: number;        // Nombre total de prises
    startValid: boolean;      // Départ valide (4 appuis distincts existants)
    topReachable: boolean;    // Top accessible depuis le départ par graphe de portée
    maxReachRatio: number;    // Ratio max distance prise→voisine / portée
    estimatedEnergy: number;  // Énergie estimée restante au top (0-100)
    connectedHolds: number;   // Prises dans la composante connexe du départ
  };
}
