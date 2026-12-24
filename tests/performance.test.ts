import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bake } from '../src/render/bake';
import { LOD_TIERS, cropGeometries, cropLods } from '../src/render/cropModels';
import { AutoQuality, START_STEP } from '../src/render/quality';
import { box } from '../src/render/util';
import { createTractor, followTractor } from '../src/sim/tractor';

const play = (q: AutoQuality, ms: number, seconds: number) => {
  for (let t = 0; t < seconds * 1000; t += ms) q.frame(ms / 1000);
};

describe('auto quality', () => {
  it('drops on a slow machine and stays put', () => {
    const q = new AutoQuality();
    play(q, 40, 30);
    expect(q.step).toBe(0);
  });

  it('climbs on a fast one', () => {
    const q = new AutoQuality();
    play(q, 16.7, 30);
    expect(q.current.level).toBe('high');
  });

  it('does not bounce back to a level that was too slow', () => {
    const q = new AutoQuality();
    play(q, 30, 3.5);
    expect(q.step).toBe(START_STEP - 1);
    play(q, 16.7, 60);
    expect(q.step).toBe(START_STEP - 1);
  });

  it('ignores long gaps such as a hidden tab', () => {
    const q = new AutoQuality();
    for (let i = 0; i < 20; i++) q.frame(5);
    expect(q.step).toBe(START_STEP);
  });
});

describe('crop detail tiers', () => {
  it('get much cheaper while keeping the plant height', () => {
    for (const geo of cropGeometries().flat()) {
      const tiers = cropLods(geo);
      expect(tiers).toHaveLength(LOD_TIERS);
      const [full, , coarse] = tiers.map((g) => g.attributes.position.count);
      expect(coarse).toBeLessThanOrEqual(full / 6);
      const top = (g: THREE.BufferGeometry) => new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute).max.y;
      expect(top(tiers[2])).toBeLessThanOrEqual(top(geo) + 1e-6);
    }
  });
});

describe('bake', () => {
  it('merges still parts in place and leaves moving ones alone', () => {
    const root = new THREE.Group();
    root.position.set(50, 0, 0);
    const spinner = new THREE.Group();
    spinner.add(box(1, 1, 1, 0xff0000));
    root.add(box(1, 1, 1, 0x00ff00, 3, 0, 0), box(1, 1, 1, 0x0000ff, -3, 0, 0), spinner);
    bake(root, [spinner]);
    const meshes = root.children.filter((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh[];
    expect(meshes).toHaveLength(1);
    expect(spinner.children).toHaveLength(1);
    meshes[0].geometry.computeBoundingBox();
    expect(meshes[0].geometry.boundingBox!.min.x).toBeCloseTo(-3.5);
    expect(meshes[0].geometry.boundingBox!.max.x).toBeCloseTo(3.5);
  });
});

describe('drawing between simulation steps', () => {
  it('blends position and turns the short way round', () => {
    const a = createTractor(0, 0, Math.PI - 0.1), b = createTractor(1, 0, -Math.PI + 0.1);
    const out = followTractor(createTractor(), a, b, 0.5);
    expect(out.x).toBeCloseTo(0.5);
    expect(Math.abs(Math.cos(out.heading))).toBeCloseTo(1);
  });

  it('does not slide across the farm after a jump', () => {
    expect(followTractor(createTractor(), createTractor(0, 0), createTractor(40, 0), 0.1).x).toBe(40);
  });
});
