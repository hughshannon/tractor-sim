import { describe, expect, it } from 'vitest';
import { cameraClearance } from '../src/render/cameraClearance';
import { skyPalette } from '../src/render/skyPalette';

const BOX = { minX: -5, maxX: 5, minZ: -20, maxZ: -10 };

describe('chase camera clearance', () => {
  it('keeps full distance in the open', () => {
    expect(cameraClearance(0, 0, 0, 1, 16, [BOX], [])).toEqual({ distance: 16, blocked: false });
    expect(cameraClearance(20, 0, 0, -1, 16, [BOX], []).distance).toBe(16);
  });

  it('stops short of a building behind the tractor', () => {
    const { distance } = cameraClearance(0, 0, 0, -1, 16, [BOX], []);
    expect(distance).toBeGreaterThan(5);
    expect(distance).toBeLessThan(10);
  });

  it('never goes negative against a wall', () => {
    expect(cameraClearance(0, -9.5, 0, -1, 16, [BOX], []).distance).toBe(0);
  });

  it('rises only for trees and boulders on the line of sight', () => {
    const at = (x: number, z: number) => cameraClearance(0, 0, 0, -1, 16, [], [{ x, z, radius: 2 }]).blocked;
    expect(at(1, -8)).toBe(true);
    expect(at(5, -8)).toBe(false);
    expect(at(0, 8)).toBe(false);
    expect(at(0, -30)).toBe(false);
  });
});

describe('sky palette', () => {
  it('changes smoothly over the whole day', () => {
    let prev = skyPalette(-1);
    for (let s = -1; s <= 1; s += 0.002) {
      const p = skyPalette(s);
      for (const k of ['zenith', 'horizon', 'glow', 'hemiSky'] as const) {
        expect(Math.abs(p[k].r - prev[k].r) + Math.abs(p[k].g - prev[k].g) + Math.abs(p[k].b - prev[k].b)).toBeLessThan(0.05);
      }
      expect(Math.abs(p.sunIntensity - prev.sunIntensity)).toBeLessThan(0.1);
      prev = p;
    }
  });

  it('has the sun dark at the horizon, where the moon takes over', () => {
    expect(skyPalette(0).sunIntensity).toBe(0);
    expect(skyPalette(-0.5).sunIntensity).toBe(0);
    expect(skyPalette(1).sunIntensity).toBeGreaterThan(2);
  });

  it('is warm at sunset and blue at noon', () => {
    const sunset = skyPalette(0.1).horizon, noon = skyPalette(1).horizon;
    expect(sunset.r).toBeGreaterThan(sunset.b);
    expect(noon.b).toBeGreaterThan(noon.r);
  });
});
