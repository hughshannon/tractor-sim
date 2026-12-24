import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cutAreas } from '../src/render/dirt';
import { signOpacity } from '../src/render/signs';

describe('dirt areas', () => {
  const yard = { color: 1, box: { minX: 0, maxX: 10, minZ: 0, maxZ: 10 } };
  const track = { color: 2, box: { minX: 4, maxX: 6, minZ: 5, maxZ: 20 } };
  const cross = { color: 2, box: { minX: -5, maxX: 15, minZ: 12, maxZ: 14 } };
  const size = (b: { minX: number; maxX: number; minZ: number; maxZ: number }) => (b.maxX - b.minX) * (b.maxZ - b.minZ);

  it('covers the same ground exactly once, first area on top', () => {
    const cut = cutAreas([yard, track, cross]);
    const total = (c: number) => cut.get(c)!.reduce((sum, b) => sum + size(b), 0);
    expect(total(1)).toBeCloseTo(100);
    expect(total(2)).toBeCloseTo(2 * 10 + 20 * 2 - 2 * 2);
    const all = [...cut.values()].flat();
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
      const w = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX), d = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
      expect(w > 0 && d > 0).toBe(false);
    }));
  });
});

describe('sign fading', () => {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const camera = v(0, 5.6, -16), player = v(0, 1.5, 0);
  const opacity = (x: number, y: number, z: number, cam = camera) => signOpacity(v(x, y, z), 3, 1, cam, player);

  it('hides a sign between the camera and the tractor', () => {
    expect(opacity(0, 3.6, -8)).toBe(0);
  });

  it('keeps signs beyond the tractor and well to the side', () => {
    expect(opacity(0, 3.6, 8)).toBe(1);
    expect(opacity(9, 3.6, -8)).toBe(1);
  });

  it('fades a sign right in front of the lens, in the cab too', () => {
    expect(opacity(6, 5.6, -16)).toBeLessThan(1);
    expect(opacity(0, 2.4, 2, v(0, 2.4, 0))).toBe(0);
    expect(opacity(0, 4.5, 12, v(0, 2.4, 0))).toBe(1);
  });

  it('works from overhead', () => {
    const above = v(0, 55, -18);
    expect(opacity(0, 4.5, 0, above)).toBe(0);
    expect(opacity(12, 4.5, 0, above)).toBe(1);
  });
});
