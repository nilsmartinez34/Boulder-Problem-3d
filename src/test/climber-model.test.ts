import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Climber, DOF_COUNT, JOINTS, Skeleton } from '../game/climber';
import { LENGTHS, TOE_TIP } from '../game/climber/skeleton';
import { createDemoBlock } from '../domain/block';
import { createClimberState } from '../core/physics';
import { createFreePoseState } from '../core/freePose';

const climber = new Climber();

/** Point de préhension réel : dans l'axe de la main, à `LENGTHS.grip` du poignet. */
function grip(side: 'left' | 'right'): THREE.Vector3 {
  return climber.skeleton.bone(`${side}Wrist`).localToWorld(new THREE.Vector3(0, -LENGTHS.grip, 0));
}
function toe(side: 'left' | 'right'): THREE.Vector3 {
  return climber.skeleton.bone(`${side}Ankle`).localToWorld(TOE_TIP.clone());
}

describe('Squelette du grimpeur', () => {
  it('borne chaque degré de liberté à ses butées', () => {
    const skeleton = new Skeleton();
    let count = 0;
    for (const joint of JOINTS) {
      for (const dof of joint.dofs) {
        expect(skeleton.setDof(joint.name, dof.name, 100)).toBeCloseTo(dof.max);
        expect(skeleton.setDof(joint.name, dof.name, -100)).toBeCloseTo(dof.min);
        count++;
      }
    }
    expect(count).toBe(DOF_COUNT);
    expect(DOF_COUNT).toBeGreaterThan(70);
  });

  it('a un maillage skinné valide', () => {
    const geometry = climber.mesh.geometry;
    const weights = geometry.getAttribute('skinWeight');
    expect(weights.count).toBeGreaterThan(5000);
    for (let i = 0; i < weights.count; i += 97) {
      expect(weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i)).toBeCloseTo(1, 4);
    }
    expect(geometry.groups.every((group) => group.count > 0)).toBe(true);
  });

  for (const [label, state] of [
    ['au départ', createClimberState(createDemoBlock('comp'))],
    ['en posture libre', createFreePoseState()],
  ] as const) {
    it(`pose les mains et les pieds sur leurs cibles ${label}`, () => {
      climber.update(state);
      for (const side of ['left', 'right'] as const) {
        const hand = state.limbs[`${side}Hand`].target;
        const foot = state.limbs[`${side}Foot`].target;
        expect(grip(side).distanceTo(new THREE.Vector3(hand.x, hand.y, hand.z))).toBeLessThan(0.05);
        expect(toe(side).distanceTo(new THREE.Vector3(foot.x, foot.y, foot.z))).toBeLessThan(0.05);
      }
    });
  }

  it('garde genoux et coudes devant le mur au départ des blocs', () => {
    for (const block of [createDemoBlock('comp'), createDemoBlock('psycho'), createDemoBlock('spray')]) {
      climber.update(createClimberState(block));
      for (const name of ['leftKnee', 'rightKnee', 'leftElbow', 'rightElbow']) {
        const z = climber.skeleton.bone(name).getWorldPosition(new THREE.Vector3()).z;
        expect(z, name).toBeGreaterThan(0.06);
      }
    }
  });
});
