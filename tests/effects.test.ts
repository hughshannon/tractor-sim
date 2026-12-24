import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Effects, groundDust } from '../src/render/effects';
import { ParticlePool } from '../src/render/particles';
import { TileState } from '../src/sim/field';
import { Game } from '../src/sim/game';

const P = { x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 1, grow: 2, r: 1, g: 1, b: 1, alpha: 1, gravity: 0, drag: 0 };
const ROAD = [{ minX: -80, maxX: 80, minZ: 7, maxZ: 13 }];
const FORWARD = { throttle: 1, steer: 0, brake: false };

function setup(x: number, z: number, heading = 0) {
  const game = new Game();
  Object.assign(game.tractor, { x, z, heading });
  const fx = new Effects(new THREE.Scene(), game, ROAD, new THREE.DirectionalLight(), new THREE.HemisphereLight());
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) {
      game.update(1 / 60, FORWARD);
      fx.update(1 / 60, 1, 0);
    }
  };
  return { game, fx, run };
}

describe('particle pool', () => {
  it('drops new particles when full and frees expired ones', () => {
    const pool = new ParticlePool(2);
    expect([pool.spawn(P), pool.spawn({ ...P, life: 3 }), pool.spawn(P)]).toEqual([true, true, false]);
    pool.step(1.1);
    expect(pool.count).toBe(1);
    pool.forEach((p) => expect(p.t).toBeCloseTo(1.1 / 3));
  });

  it('lets heavy particles fall and rest on the floor', () => {
    const pool = new ParticlePool(1, 0.04);
    pool.spawn({ ...P, vx: 1, gravity: 9.8, life: 10 });
    for (let i = 0; i < 120; i++) pool.step(1 / 60, 5, 5);
    pool.forEach((p) => {
      expect(p.y).toBeCloseTo(0.04);
      expect(p.x).toBeLessThan(1);
    });
  });
});

describe('effects', () => {
  it('raises dust on roads and bare soil but not on grass', () => {
    const { game } = setup(0, 0);
    expect(groundDust(game, ROAD, 0, 10).amount).toBeGreaterThan(0);
    expect(groundDust(game, ROAD, 0, 4).amount).toBe(0);
    const home = game.fields[0];
    const at = home.tileCenter(0);
    expect(groundDust(game, ROAD, ...at).amount).toBe(0);
    home.state[0] = TileState.Plowed;
    expect(groundDust(game, ROAD, ...at).amount).toBeGreaterThan(0);
  });

  it('throws chaff only while the header is cutting ripe crop', () => {
    const { game, fx, run } = setup(0, 14);
    run(1);
    expect(fx.straw.count).toBe(0);
    game.lowered = true;
    run(1.5);
    expect(fx.straw.count).toBeGreaterThan(20);
    expect(game.stats.harvested).toBeGreaterThan(0);
    // Everything settles once the implement is up again.
    game.lowered = false;
    run(4);
    expect(fx.straw.count).toBe(0);
  });

  it('throws no chaff over stubble', () => {
    const { game, fx, run } = setup(0, 14);
    game.fields[0].state.fill(TileState.Stubble);
    game.lowered = true;
    run(2);
    expect(fx.straw.count).toBe(0);
  });

  it('freezes while paused', () => {
    const { fx, run } = setup(0, 10, Math.PI / 2);
    run(1);
    const before = fx.puffs.count;
    expect(before).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) fx.update(0, 0, 0);
    expect(fx.puffs.count).toBe(before);
  });

  it('stops the exhaust while the farmer is out of the tractor', () => {
    const { game, fx, run } = setup(0, 0);
    game.toggleOnFoot();
    expect(game.farmer).not.toBeNull();
    run(1);
    expect(fx.puffs.count).toBe(0);
  });

  it('chips stone on a bump', () => {
    const { fx } = setup(0, 0);
    fx.bump();
    expect(fx.clods.count).toBeGreaterThan(5);
  });

  it('throws bump chips from the end that hit, wide enough to show past the tractor', () => {
    for (const speed of [4, -4]) {
      const { game, fx } = setup(0, 0);
      game.tractor.speed = speed;
      fx.update(1 / 60, 1, 0);
      fx.bump();
      let widest = 0;
      fx.clods.forEach((p) => expect(Math.sign(p.z)).toBe(Math.sign(speed)));
      for (let i = 0; i < 30; i++) fx.clods.step(1 / 60);
      fx.clods.forEach((p) => (widest = Math.max(widest, Math.abs(p.x))));
      expect(widest).toBeGreaterThan(1.5);
    }
  });
});
