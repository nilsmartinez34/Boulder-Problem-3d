import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDemoBlock } from '../domain/block';
import { composeTRS } from '../domain/matrix';
import { createClimberState } from '../core/physics';
import { ClimberRig } from '../game/rig';
import { holdColorHex } from '../game/palette';

describe('graphic engine', () => {
  it('creates a multicolor spraywall with instanced holds', () => {
    const block = createDemoBlock('spray');
    const geometry = new THREE.DodecahedronGeometry(0.14, 0);
    const material = new THREE.MeshBasicMaterial();
    const mesh = new THREE.InstancedMesh(geometry, material, block.holds.length);
    const colors = new Set<number>();
    block.holds.forEach((hold, index) => {
      mesh.setMatrixAt(index, new THREE.Matrix4().fromArray(composeTRS(hold.position, hold.rotation, hold.scale)));
      const color = holdColorHex(block.style, hold, index);
      colors.add(color);
      mesh.setColorAt(index, new THREE.Color(color));
    });
    expect(block.style).toBe('spray');
    expect(block.holds.length).toBeGreaterThan(13);
    expect(colors.size).toBeGreaterThan(4);
    expect(mesh.count).toBe(block.holds.length);
    expect(mesh.instanceColor?.count).toBe(block.holds.length);
    geometry.dispose();
    material.dispose();
  });

  it('builds and updates a 3D rig with four pickable limbs and a draggable torso', () => {
    const block = createDemoBlock('spray');
    const state = createClimberState(block);
    const rig = new ClimberRig();
    rig.update(state);
    expect(rig.getPickables()).toHaveLength(19);
    expect(rig.getPickables().filter((part) => part.userData.bodyPart === true)).toHaveLength(3);
    expect(rig.group.children.length).toBeGreaterThan(19);
    for (const part of rig.getPickables()) {
      expect(Number.isFinite(part.position.x)).toBe(true);
      expect(Number.isFinite(part.position.y)).toBe(true);
      expect(Number.isFinite(part.position.z)).toBe(true);
      expect(part.visible).toBe(true);
    }
  });

  it('keeps every spraywall hold transform finite', () => {
    const block = createDemoBlock('spray');
    for (const hold of block.holds) {
      const matrix = composeTRS(hold.position, hold.rotation, hold.scale);
      expect(matrix.every((value) => Number.isFinite(value))).toBe(true);
    }
  });

  it('interpolates the rig and snaps only after a reset', () => {
    const block = createDemoBlock();
    const state = createClimberState(block);
    const rig = new ClimberRig();
    const torso = rig.getPickables().find((part) => part.userData.bodyPart === true);
    if (!torso) throw new Error('Torso pickable missing');
    rig.update(state, 1 / 60);
    const initialY = torso.position.y;
    state.com.y += 0.5;
    rig.update(state, 1 / 60);
    expect(torso.position.y).toBeGreaterThan(initialY);
    expect(torso.position.y).toBeLessThan(initialY + 0.5);
    rig.reset();
    rig.update(state, 1 / 60);
    expect(torso.position.y).toBeCloseTo(initialY + 0.5, 5);
  });
});
