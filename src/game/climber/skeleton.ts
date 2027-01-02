import * as THREE from 'three';

/**
 * Squelette du grimpeur : hiérarchie d'articulations et degrés de liberté bornés.
 *
 * Repère : le grimpeur fait face au mur (avant = -Z), sa droite est +X, le haut +Y.
 * Toutes les articulations ont un repère aligné sur le monde quand leurs angles sont nuls
 * (bras et jambes pendants). Rotation locale = neutre × oscillation × torsion.
 *
 * @module game/climber/skeleton
 */

export type Side = 'left' | 'right';

export interface Dof {
  name: string;
  axis: THREE.Vector3;
  /** Butées en radians, relatives à la position neutre. */
  min: number;
  max: number;
  /** `twist` : autour de l'os, appliqué après l'oscillation. */
  kind: 'swing' | 'twist';
}

export interface Joint {
  name: string;
  parent: string | null;
  /** Position dans le repère du parent, angles nuls (mètres). */
  offset: THREE.Vector3;
  dofs: Dof[];
  neutral: THREE.Quaternion;
}

const deg = THREE.MathUtils.degToRad;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const dof = (name: string, axis: THREE.Vector3, min: number, max: number, kind: Dof['kind'] = 'swing'): Dof =>
  ({ name, axis: axis.clone().normalize(), min: deg(min), max: deg(max), kind });

export const LENGTHS = {
  upperArm: 0.42,
  forearm: 0.38,
  /** Poignet → point de préhension. */
  grip: 0.085,
  thigh: 0.52,
  shin: 0.52,
} as const;

/** Décalage cheville → pointe du chausson (repère du pied). */
export const TOE_TIP = v(0, -0.065, -0.165);

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'] as const;

const ball = (prefix: string, flex: [number, number], side: [number, number], twist: [number, number]): Dof[] => [
  dof(`${prefix}Flexion`, v(1, 0, 0), ...flex),
  dof(`${prefix}Lateral`, v(0, 0, 1), ...side),
  dof(`${prefix}Rotation`, v(0, 1, 0), ...twist, 'twist'),
];

function buildJoints(): Joint[] {
  const joints: Joint[] = [];
  const add = (name: string, parent: string | null, offset: THREE.Vector3, dofs: Dof[], neutral = new THREE.Quaternion()) =>
    joints.push({ name, parent, offset, dofs, neutral });

  add('pelvis', null, v(0, 0, 0), ball('pelvis', [-60, 60], [-45, 45], [-70, 70]));
  add('lumbar', 'pelvis', v(0, 0.11, 0), ball('lumbar', [-45, 30], [-30, 30], [-15, 15]));
  add('thorax', 'lumbar', v(0, 0.17, 0), ball('thorax', [-35, 25], [-25, 25], [-40, 40]));
  add('neck', 'thorax', v(0, 0.255, 0), ball('neck', [-45, 45], [-30, 30], [-55, 55]));
  add('head', 'neck', v(0, 0.095, 0), ball('head', [-30, 30], [-20, 20], [-35, 35]));

  for (const side of ['left', 'right'] as Side[]) {
    const s = side === 'left' ? -1 : 1;
    add(`${side}Clavicle`, 'thorax', v(s * 0.035, 0.2, 0), [
      dof('elevation', v(0, 0, s), -10, 40),
      dof('protraction', v(0, s, 0), -25, 30),
    ]);
    // Neutre à mi-course (bras levé, vers l'avant) : évite l'ambiguïté à 180°.
    const neutral = new THREE.Quaternion().setFromUnitVectors(v(0, -1, 0), v(s * 0.66, 0.3, -0.69).normalize());
    add(`${side}Shoulder`, `${side}Clavicle`, v(s * 0.175, 0.02, 0), [
      dof('swingA', v(1, 0, 0), -130, 130),
      dof('swingB', v(0, 0, 1), -130, 130),
      dof('rotation', v(0, -1, 0), -150, 150, 'twist'),
    ], neutral);
    add(`${side}Elbow`, `${side}Shoulder`, v(0, -LENGTHS.upperArm, 0), [
      dof('flexion', v(1, 0, 0), 0, 150),
      dof('pronation', v(0, -1, 0), -90, 90, 'twist'),
    ]);
    add(`${side}Wrist`, `${side}Elbow`, v(0, -LENGTHS.forearm, 0), [
      dof('flexion', v(1, 0, 0), -75, 80),
      dof('deviation', v(0, 0, s), -30, 35),
    ]);
    addFingers(side, s, add);

    add(`${side}Hip`, 'pelvis', v(s * 0.095, -0.01, 0), [
      dof('flexion', v(1, 0, 0), -30, 140),
      dof('abduction', v(0, 0, s), -35, 85),
      dof('rotation', v(0, -s, 0), -60, 70, 'twist'),
    ]);
    add(`${side}Knee`, `${side}Hip`, v(0, -LENGTHS.thigh, 0), [
      dof('flexion', v(-1, 0, 0), 0, 155),
      dof('rotation', v(0, -s, 0), -35, 45, 'twist'),
    ]);
    add(`${side}Ankle`, `${side}Knee`, v(0, -LENGTHS.shin, 0), [
      dof('flexion', v(1, 0, 0), -55, 35),
      dof('inversion', v(0, 0, -s), -25, 35),
    ]);
    add(`${side}Toes`, `${side}Ankle`, v(0, -0.055, -0.115), [dof('flexion', v(1, 0, 0), -40, 70)]);
  }
  return joints;
}

/** Doigts le long de -Y, paume tournée vers -Z. */
function addFingers(side: Side, s: number, add: (n: string, p: string, o: THREE.Vector3, d: Dof[]) => void): void {
  const layout = {
    thumb: { base: v(-s * 0.03, -0.022, -0.006), lengths: [0.042, 0.032], spread: -s * 0.72 },
    index: { base: v(-s * 0.027, -0.09, 0), lengths: [0.042, 0.026, 0.022], spread: -s * 0.12 },
    middle: { base: v(-s * 0.008, -0.094, 0), lengths: [0.046, 0.029, 0.023], spread: -s * 0.02 },
    ring: { base: v(s * 0.012, -0.09, 0), lengths: [0.043, 0.027, 0.022], spread: s * 0.09 },
    little: { base: v(s * 0.03, -0.082, 0), lengths: [0.034, 0.022, 0.02], spread: s * 0.2 },
  };
  for (const finger of FINGERS) {
    const { base, lengths, spread } = layout[finger];
    const direction = v(Math.sin(spread), -Math.cos(spread), 0);
    let parent = `${side}Wrist`;
    let offset = base.clone();
    lengths.forEach((length, i) => {
      const name = `${side}_${finger}${i}`;
      const flex = dof('flexion', v(1, 0, 0), i === 0 ? -20 : 0, i === 0 ? 90 : 100);
      add(name, parent, offset, i === 0 ? [flex, dof('abduction', v(0, 0, 1), -20, 20)] : [flex]);
      parent = name;
      offset = direction.clone().multiplyScalar(length);
    });
    add(`${side}_${finger}Tip`, parent, offset, []);
  }
}

export const JOINTS: readonly Joint[] = buildJoints();

export const DOF_COUNT = JOINTS.reduce((sum, joint) => sum + joint.dofs.length, 0);

export class Skeleton {
  readonly bones = new Map<string, THREE.Bone>();
  readonly root: THREE.Bone;
  private readonly defs = new Map(JOINTS.map((joint) => [joint.name, joint]));
  private readonly values = new Map<string, number[]>();

  constructor() {
    for (const joint of JOINTS) {
      const bone = new THREE.Bone();
      bone.name = joint.name;
      bone.position.copy(joint.offset);
      this.bones.set(joint.name, bone);
      this.values.set(joint.name, joint.dofs.map(() => 0));
      if (joint.parent) this.bone(joint.parent).add(bone);
      this.apply(joint.name);
    }
    this.root = this.bone('pelvis');
  }

  bone(name: string): THREE.Bone {
    const bone = this.bones.get(name);
    if (!bone) throw new Error(`Articulation inconnue : ${name}`);
    return bone;
  }

  definition(name: string): Joint {
    const joint = this.defs.get(name);
    if (!joint) throw new Error(`Articulation inconnue : ${name}`);
    return joint;
  }

  getDof(jointName: string, dofName: string): number {
    const index = this.definition(jointName).dofs.findIndex((d) => d.name === dofName);
    if (index < 0) throw new Error(`Degré de liberté inconnu : ${jointName}.${dofName}`);
    return this.values.get(jointName)![index];
  }

  /** Copie des angles d'une articulation. */
  angles(jointName: string): number[] {
    return [...this.values.get(jointName)!];
  }

  /** Règle un angle (radians), borné aux butées. Retourne la valeur retenue. */
  setDof(jointName: string, dofName: string, angle: number): number {
    const dofs = this.definition(jointName).dofs;
    const index = dofs.findIndex((d) => d.name === dofName);
    if (index < 0) throw new Error(`Degré de liberté inconnu : ${jointName}.${dofName}`);
    const value = THREE.MathUtils.clamp(angle, dofs[index].min, dofs[index].max);
    this.values.get(jointName)![index] = value;
    this.apply(jointName);
    return value;
  }

  /**
   * Oriente une articulation au plus près d'une rotation locale souhaitée :
   * décomposition oscillation/torsion, puis butées degré par degré.
   */
  orient(name: string, local: THREE.Quaternion): void {
    const joint = this.definition(name);
    const values = this.values.get(name)!;
    const relative = joint.neutral.clone().invert().multiply(local);
    const twistDof = joint.dofs.find((d) => d.kind === 'twist');
    const twist = new THREE.Quaternion();
    let twistAngle = 0;
    if (twistDof) {
      const a = twistDof.axis;
      const projection = relative.x * a.x + relative.y * a.y + relative.z * a.z;
      const sign = relative.w < 0 ? -1 : 1;
      twistAngle = 2 * Math.atan2(sign * projection, sign * relative.w);
      twist.setFromAxisAngle(a, twistAngle);
    }
    const swing = relative.multiply(twist.invert());
    if (swing.w < 0) swing.set(-swing.x, -swing.y, -swing.z, -swing.w);
    const sine = Math.hypot(swing.x, swing.y, swing.z);
    const scale = sine < 1e-6 ? 2 : (2 * Math.atan2(sine, swing.w)) / sine;
    const rotation = v(swing.x * scale, swing.y * scale, swing.z * scale);
    joint.dofs.forEach((d, i) => {
      const angle = d.kind === 'twist' ? twistAngle : rotation.dot(d.axis);
      values[i] = THREE.MathUtils.clamp(angle, d.min, d.max);
    });
    this.apply(name);
  }

  private apply(name: string): void {
    const joint = this.definition(name);
    const values = this.values.get(name)!;
    const swing = v(0, 0, 0);
    let twist: THREE.Quaternion | null = null;
    joint.dofs.forEach((d, i) => {
      if (d.kind === 'twist') twist = new THREE.Quaternion().setFromAxisAngle(d.axis, values[i]);
      else swing.addScaledVector(d.axis, values[i]);
    });
    const angle = swing.length();
    const result = this.bone(name).quaternion.copy(joint.neutral);
    if (angle > 1e-9) result.multiply(new THREE.Quaternion().setFromAxisAngle(swing.divideScalar(angle), angle));
    if (twist) result.multiply(twist);
  }
}
