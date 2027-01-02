import * as THREE from 'three';
import type { ClimberState, LimbId, Vec3 } from '../../domain/types';
import { FINGERS, LENGTHS, TOE_TIP, type Side, type Skeleton } from './skeleton';

/**
 * Calcule la posture complète à partir de l'état de jeu (CoM, bassin, cibles des membres).
 * Les segments des membres s'allongent seulement si la cible dépasse leur longueur
 * naturelle, pour que mains et pieds restent posés sur les prises.
 *
 * @module game/climber/pose
 */

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const from = (p: Vec3) => v(p.x, p.y, p.z);

function worldQuaternion(skeleton: Skeleton, name: string): THREE.Quaternion {
  return skeleton.bone(name).getWorldQuaternion(new THREE.Quaternion());
}

function worldPosition(skeleton: Skeleton, name: string): THREE.Vector3 {
  return skeleton.bone(name).getWorldPosition(new THREE.Vector3());
}

/** Demande une orientation monde ; les butées de l'articulation s'appliquent. */
function aim(skeleton: Skeleton, name: string, world: THREE.Quaternion): void {
  const parent = skeleton.bone(name).parent;
  const parentWorld = parent ? parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  skeleton.orient(name, parentWorld.invert().multiply(world));
  skeleton.bone(name).updateWorldMatrix(false, true);
}

/** Orientation dont -Y suit `along` et +X suit `hinge`. */
function frame(along: THREE.Vector3, hinge: THREE.Vector3): THREE.Quaternion {
  const y = along.clone().normalize().negate();
  const x = hinge.clone().addScaledVector(y, -hinge.dot(y));
  if (x.lengthSq() < 1e-8) x.set(1, 0, 0).addScaledVector(y, -y.x);
  x.normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

interface Chain {
  root: string;
  middle: string;
  end: string;
  upper: number;
  lower: number;
  /** +1 : l'articulation plie vers l'avant (coude), -1 : vers l'arrière (genou). */
  bend: 1 | -1;
}

/** Cinématique inverse à deux os : solution analytique, coude/genou vers `pole`. */
function solveAnalytic(skeleton: Skeleton, chain: Chain, target: THREE.Vector3, pole: THREE.Vector3): void {
  const middle = skeleton.bone(chain.middle);
  const end = skeleton.bone(chain.end);
  const origin = worldPosition(skeleton, chain.root);
  const toTarget = target.clone().sub(origin);
  const distance = Math.max(toTarget.length(), 0.08);
  const stretch = Math.max(1, distance / ((chain.upper + chain.lower) * 0.999));
  const a = chain.upper * stretch;
  const b = chain.lower * stretch;
  middle.position.set(0, -a, 0);
  end.position.set(0, -b, 0);

  const direction = toTarget.normalize();
  const along = THREE.MathUtils.clamp((a * a - b * b + distance * distance) / (2 * distance), -a, a);
  const height = Math.sqrt(Math.max(0, a * a - along * along));
  const side = pole.clone().addScaledVector(direction, -pole.dot(direction)).normalize();
  const elbow = origin.clone().addScaledVector(direction, along).addScaledVector(side, height);

  const upperDir = elbow.clone().sub(origin).normalize();
  const lowerDir = target.clone().sub(elbow).normalize();
  // Axe de pliage : défini par le pôle, stable même membre tendu.
  const hinge = new THREE.Vector3().crossVectors(side, direction).multiplyScalar(chain.bend);
  aim(skeleton, chain.root, frame(upperDir, hinge));
  const flexion = upperDir.angleTo(lowerDir);
  skeleton.setDof(chain.middle, 'flexion', flexion);
  middle.updateWorldMatrix(false, true);
}

function endError(skeleton: Skeleton, chain: Chain, target: THREE.Vector3): number {
  return worldPosition(skeleton, chain.end).distanceTo(target);
}

/**
 * Amène `chain.end` sur `target` sans sortir des butées : si la solution analytique
 * est écrêtée, on essaie d'autres orientations du coude/genou, puis on affine
 * les degrés de liberté un par un.
 */
function solveChain(skeleton: Skeleton, chain: Chain, target: THREE.Vector3, pole: THREE.Vector3): void {
  const axis = target.clone().sub(worldPosition(skeleton, chain.root)).normalize();
  let best = { error: Infinity, swivel: 0 };
  for (const degrees of [0, 25, -25, 50, -50, 80, -80, 115, -115]) {
    const swivel = THREE.MathUtils.degToRad(degrees);
    solveAnalytic(skeleton, chain, target, pole.clone().applyAxisAngle(axis, swivel));
    const error = endError(skeleton, chain, target);
    if (error < best.error) best = { error, swivel };
    if (error < 0.005) return;
  }
  solveAnalytic(skeleton, chain, target, pole.clone().applyAxisAngle(axis, best.swivel));

  const dofs = [chain.root, chain.middle].flatMap((joint) => skeleton.definition(joint).dofs
    .map((d, i) => ({ joint, name: d.name, index: i }))
    .filter((d) => d.joint === chain.root || d.name === 'flexion'));
  let error = endError(skeleton, chain, target);
  for (let step = 0.35; step > 0.004 && error > 0.005;) {
    let improved = false;
    for (const { joint, name, index } of dofs) {
      for (const direction of [1, -1]) {
        const previous = skeleton.angles(joint)[index];
        skeleton.setDof(joint, name, previous + direction * step);
        skeleton.bone(joint).updateWorldMatrix(false, true);
        const candidate = endError(skeleton, chain, target);
        if (candidate < error - 1e-5) {
          error = candidate;
          improved = true;
          break;
        }
        skeleton.setDof(joint, name, previous);
        skeleton.bone(joint).updateWorldMatrix(false, true);
      }
    }
    if (!improved) step /= 2;
  }
}

function poseArm(skeleton: Skeleton, side: Side, target: THREE.Vector3, gripping: boolean): void {
  const s = side === 'left' ? -1 : 1;
  const clavicle = `${side}Clavicle`;
  const shoulder = `${side}Shoulder`;
  // La ceinture scapulaire accompagne les grandes amplitudes.
  const reach = target.clone().sub(worldPosition(skeleton, shoulder));
  skeleton.setDof(clavicle, 'elevation', Math.max(0, reach.y) * 0.55);
  skeleton.setDof(clavicle, 'protraction', Math.max(0, -reach.z) * 0.4);
  skeleton.bone(clavicle).updateWorldMatrix(false, true);

  // Sur une prise : doigts vers le haut et vers le mur, paume côté mur.
  const natural = target.clone().sub(worldPosition(skeleton, shoulder)).normalize();
  const fingers = gripping
    ? v(-s * 0.08, 0.72, -0.69).lerp(natural, 0.35).normalize()
    : natural;
  // Main libre tout près de l'épaule : doigts vers le haut, sinon le coude ne peut pas plier assez.
  if (!gripping && target.distanceTo(worldPosition(skeleton, shoulder)) < 0.4) fingers.set(0, 1, -0.2).normalize();
  const wrist = target.clone().addScaledVector(fingers, -LENGTHS.grip);
  const chain: Chain = { root: shoulder, middle: `${side}Elbow`, end: `${side}Wrist`, upper: LENGTHS.upperArm, lower: LENGTHS.forearm, bend: 1 };
  solveChain(skeleton, chain, wrist, v(s * 0.8, -0.65, 0.55));

  const handFrame = frame(fingers, v(1, 0, 0));
  // Pronation : amène la paume vers l'orientation voulue avant de plier le poignet.
  skeleton.setDof(`${side}Elbow`, 'pronation', 0);
  skeleton.bone(`${side}Elbow`).updateWorldMatrix(false, true);
  const local = worldQuaternion(skeleton, `${side}Elbow`).invert().multiply(handFrame);
  const sign = local.w < 0 ? -1 : 1;
  skeleton.setDof(`${side}Elbow`, 'pronation', 2 * Math.atan2(-sign * local.y, sign * local.w));
  skeleton.bone(`${side}Elbow`).updateWorldMatrix(false, true);
  aim(skeleton, `${side}Wrist`, handFrame);

  for (const finger of FINGERS) {
    const count = finger === 'thumb' ? 2 : 3;
    for (let i = 0; i < count; i++) {
      const curl = gripping ? [0.55, 0.95, 0.6][i] : [0.18, 0.3, 0.2][i];
      skeleton.setDof(`${side}_${finger}${i}`, 'flexion', finger === 'thumb' ? curl * 0.5 : curl);
    }
  }
}

function poseLeg(skeleton: Skeleton, side: Side, target: THREE.Vector3): void {
  const s = side === 'left' ? -1 : 1;
  const chain: Chain = { root: `${side}Hip`, middle: `${side}Knee`, end: `${side}Ankle`, upper: LENGTHS.thigh, lower: LENGTHS.shin, bend: -1 };
  // La cheville vise la pointe du chausson ; on corrige avec l'orientation réellement atteinte.
  const ankle = target.clone().sub(TOE_TIP);
  for (let pass = 0; pass < 3; pass++) {
    solveChain(skeleton, chain, ankle, v(s * 1, 0.15, -0.45));
    // Pied à plat, pointe vers le mur et légèrement en dehors.
    aim(skeleton, `${side}Ankle`, new THREE.Quaternion().setFromAxisAngle(v(0, 1, 0), -s * 0.25));
    const tip = skeleton.bone(`${side}Ankle`).localToWorld(TOE_TIP.clone());
    if (tip.distanceTo(target) < 0.01) break;
    ankle.add(target.clone().sub(tip));
  }
  skeleton.setDof(`${side}Toes`, 'flexion', 0.1);
}

export function poseSkeleton(skeleton: Skeleton, state: ClimberState): void {
  const com = from(state.com);
  const shift = state.hipRotation * 0.06;
  const pelvis = v(com.x + shift, com.y - 0.13, com.z + 0.05);
  const chest = v(com.x - shift * 0.5, com.y + 0.36, com.z + 0.02);
  const root = skeleton.bone('pelvis');
  const parent = root.parent;
  root.position.copy(parent ? parent.worldToLocal(pelvis.clone()) : pelvis);

  // Le tronc s'incline du bassin vers les épaules, réparti entre bassin et rachis.
  const spine = chest.sub(pelvis).normalize();
  const lean = new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), spine);
  const yaw = THREE.MathUtils.clamp(state.hipRotation * 0.7, -1, 1);
  const part = (t: number, turn: number) => new THREE.Quaternion().slerp(lean, t)
    .multiply(new THREE.Quaternion().setFromAxisAngle(v(0, 1, 0), turn));
  aim(skeleton, 'pelvis', part(0.5, yaw));
  aim(skeleton, 'lumbar', part(0.85, yaw * 0.55));
  aim(skeleton, 'thorax', part(1.1, yaw * 0.2));

  // Le regard suit la main la plus haute.
  const { leftHand, rightHand } = state.limbs;
  const look = from(leftHand.target.y > rightHand.target.y ? leftHand.target : rightHand.target)
    .sub(worldPosition(skeleton, 'head'));
  const turn = Math.atan2(-look.x, Math.max(0.25, -look.z));
  const pitch = Math.atan2(look.y, Math.hypot(look.x, look.z) + 0.3);
  for (const [joint, share] of [['neck', 0.45], ['head', 0.4]] as const) {
    skeleton.setDof(joint, `${joint}Rotation`, turn * share);
    skeleton.setDof(joint, `${joint}Flexion`, pitch * share);
    skeleton.bone(joint).updateWorldMatrix(false, true);
  }

  const gripping = (id: LimbId) => state.limbs[id].holdId !== null;
  poseArm(skeleton, 'left', from(leftHand.target), gripping('leftHand'));
  poseArm(skeleton, 'right', from(rightHand.target), gripping('rightHand'));
  poseLeg(skeleton, 'left', from(state.limbs.leftFoot.target));
  poseLeg(skeleton, 'right', from(state.limbs.rightFoot.target));
}
