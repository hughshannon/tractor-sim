import type { Box } from '../sim/tractor';

/** Something round and tall the camera should look over, such as a tree crown or boulder. */
export interface Canopy { x: number; z: number; radius: number }

export interface Clearance {
  /** How far back the camera can sit without entering a building. */
  distance: number;
  /** True when something tall and round is in the way, so the camera should rise above it. */
  blocked: boolean;
}

/** Space kept between the camera and a wall. */
const WALL_MARGIN = 1.2;

/** Check the line from the tractor at (x, z) back along the unit vector (dx, dz) for walls, trees and boulders. */
export function cameraClearance(
  x: number, z: number, dx: number, dz: number, distance: number, boxes: readonly Box[], tall: readonly Canopy[],
): Clearance {
  let clear = distance;
  for (const b of boxes) {
    const hit = rayBox(x, z, dx, dz, b);
    if (hit !== null && hit < clear) clear = hit;
  }
  const blocked = tall.some((t) => {
    const along = Math.max(0, Math.min(clear, (t.x - x) * dx + (t.z - z) * dz));
    return Math.hypot(t.x - x - dx * along, t.z - z - dz * along) < t.radius;
  });
  return { distance: clear, blocked };
}

/** Distance along the ray to the box grown by the margin; 0 if it starts inside, null if it misses. */
function rayBox(x: number, z: number, dx: number, dz: number, b: Box): number | null {
  let near = 0, far = Infinity;
  for (const [o, d, lo, hi] of [
    [x, dx, b.minX - WALL_MARGIN, b.maxX + WALL_MARGIN],
    [z, dz, b.minZ - WALL_MARGIN, b.maxZ + WALL_MARGIN],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return null;
      continue;
    }
    const t1 = (lo - o) / d, t2 = (hi - o) / d;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
  }
  return near <= far ? near : null;
}
