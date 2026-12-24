import { IMPLEMENTS } from './equipment';
import type { CropId } from './crops';
import type { Box } from './tractor';

/**
 * The machinery yard south of the garage: an open-fronted shed with one bay per tractor, and a gravel court
 * where every implement you own waits on its own spot until a tractor hitches up to it.
 */

/** Position and heading on the ground. */
export interface Pose {
  x: number;
  z: number;
  heading: number;
}

/** A tractor left in a shed bay keeps its own fuel and whatever is in its tank. */
export interface ParkedTractor {
  bay: number;
  fuel: number;
  grain: { crop: CropId | null; amount: number };
}

/** Gravel court covering the shed and all the implement spots. */
export const COURT: Box = { minX: -33.5, minZ: -62, maxX: 33.5, maxZ: -23 };
/** Shed footprint; the open side faces the court (+Z). */
export const SHED: Box = { minX: -10, minZ: -60, maxX: 10, maxZ: -48 };
export const BAY_WIDTH = 5;
/** Centre line (x) of each bay. */
export const BAYS: number[] = [-7.5, -2.5, 2.5, 7.5];
/** Where a parked tractor's centre stands. Tractors are parked nose-out. */
export const BAY_Z = -55;

const WALL = 0.4;
/** Back wall, side walls and the posts between the bays. */
export const SHED_WALLS: Box[] = [
  { minX: SHED.minX - WALL, minZ: SHED.minZ - WALL, maxX: SHED.maxX + WALL, maxZ: SHED.minZ },
  { minX: SHED.minX - WALL, minZ: SHED.minZ, maxX: SHED.minX, maxZ: SHED.maxZ },
  { minX: SHED.maxX, minZ: SHED.minZ, maxX: SHED.maxX + WALL, maxZ: SHED.maxZ },
  ...[-5, 0, 5].map((x) => ({ minX: x - 0.15, minZ: SHED.maxZ - 0.3, maxX: x + 0.15, maxZ: SHED.maxZ })),
];

/** The shed bay containing this point (far enough in to count as parked), or null. */
export function bayAt(x: number, z: number): number | null {
  if (z < SHED.minZ || z > SHED.maxZ - 1.5) return null;
  const i = BAYS.findIndex((bx) => Math.abs(x - bx) <= BAY_WIDTH / 2);
  return i < 0 ? null : i;
}

/**
 * Home spot of every implement. All open onto the middle of the court: towed implements point into it so a
 * tractor can reverse up to them, and harvester headers point away from it so a tractor can drive up to them.
 */
export const IMPLEMENT_SPOTS: Record<string, Pose> = {
  harvester_s: { x: -11, z: -26, heading: 0 },
  harvester_l: { x: -18, z: -26, heading: 0 },
  harvester_xl: { x: -27.5, z: -26, heading: 0 },
  sprayer_s: { x: 12, z: -25.5, heading: Math.PI },
  sprayer_l: { x: 19, z: -25.5, heading: Math.PI },
  sprayer_xl: { x: 26, z: -25.5, heading: Math.PI },
  plow_s: { x: -13.5, z: -50, heading: 0 },
  plow_l: { x: -20, z: -50, heading: 0 },
  plow_xl: { x: -29, z: -50, heading: 0 },
  seeder_s: { x: 13.5, z: -50, heading: 0 },
  seeder_l: { x: 20, z: -50, heading: 0 },
  seeder_xl: { x: 29, z: -50, heading: 0 },
};

/** How far off (metres / radians) the tractor may be and still hitch up. */
export const HITCH_DISTANCE = 1.8;
export const HITCH_ANGLE = 0.5;
/** Hitching and unhitching need the tractor nearly stopped (m/s). */
export const HITCH_SPEED = 2;
/** An implement dropped this close to its home spot is set down exactly on it. */
const SNAP_DISTANCE = 2.5;

export const angleBetween = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Where a tractor has to stand, and which way it must face, to hitch an implement resting at this pose. */
export function hitchPose(id: string, p: Pose): Pose {
  const off = IMPLEMENTS[id].offset;
  return { x: p.x - Math.sin(p.heading) * off, z: p.z - Math.cos(p.heading) * off, heading: p.heading };
}

/** True when an implement is resting on its home spot. */
export function isHome(id: string, p: Pose): boolean {
  const s = IMPLEMENT_SPOTS[id];
  return Math.hypot(p.x - s.x, p.z - s.z) < 0.01 && angleBetween(p.heading, s.heading) < 0.01;
}

/** Tidy an implement dropped at this pose onto its home spot if it is nearly there already. */
export function setDown(id: string, p: Pose): Pose {
  const s = IMPLEMENT_SPOTS[id];
  const close = Math.hypot(p.x - s.x, p.z - s.z) <= SNAP_DISTANCE && angleBetween(p.heading, s.heading) <= HITCH_ANGLE;
  return close ? { ...s } : { ...p };
}
