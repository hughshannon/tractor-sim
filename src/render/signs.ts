import * as THREE from 'three';
import { labelSprite } from './util';

/** A sign closer to the camera than this (m) is gone; it is fully solid from `NEAR_SOLID` on. */
const NEAR_GONE = 3;
const NEAR_SOLID = 7;
/** Clear space (m) kept around the player on screen, and the distance over which a sign fades in beyond it. */
const CLEAR = 2.4;
const FADE = 2;
/** With the camera closer to the player than this (m), it is in the cab and nothing can come between them. */
const IN_CAB = 4;
/** Aim for the middle of the tractor rather than its wheels. */
const PLAYER_HEIGHT = 1.5;
/** How quickly signs fade (per second). */
const SPEED = 8;

const UP = new THREE.Vector3(0, 1, 0);
const view = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), to = new THREE.Vector3();

/**
 * How solid (0..1) a sign should be so it never hides the player: it fades right in front of the lens, and
 * where it would cover the player on screen. Signs behind the player always stay.
 */
export function signOpacity(
  sign: THREE.Vector3, width: number, height: number, camera: THREE.Vector3, player: THREE.Vector3,
): number {
  to.subVectors(sign, camera);
  const near = THREE.MathUtils.smoothstep(to.length(), NEAR_GONE, NEAR_SOLID);
  view.subVectors(player, camera);
  const distance = view.length();
  if (distance < IN_CAB) return near;
  view.divideScalar(distance);
  const depth = to.dot(view);
  if (depth >= distance) return near;
  // Beside or behind the lens: not on screen, so only closeness matters.
  if (depth < 0.5) return near;
  right.crossVectors(view, UP).normalize();
  up.crossVectors(right, view);
  // Gap between sign and player as it looks at the player's distance.
  const scale = distance / depth;
  const gap = Math.max(
    (Math.abs(to.dot(right)) - width / 2) * scale,
    (Math.abs(to.dot(up)) - height / 2) * scale,
  ) - CLEAR;
  return Math.min(near, THREE.MathUtils.smoothstep(gap, 0, FADE));
}

/** The circle on the ground a sign belongs to: standing in it, you no longer need the sign. */
interface Spot { x: number; z: number; radius: number }

const signs = new Map<THREE.Sprite, Spot | null>();

/** A label standing in the world that makes way for the player. */
export function sign(text: string, opts: Parameters<typeof labelSprite>[1], spot: Spot | null = null): THREE.Sprite {
  const s = labelSprite(text, opts);
  signs.set(s, spot);
  return s;
}

const at = new THREE.Vector3(), target = new THREE.Vector3();

/** Call every frame once the camera has moved. (x, z) is the tractor, or the farmer on foot, as drawn. */
export function fadeSigns(camera: THREE.Camera, x: number, z: number, dt: number): void {
  target.set(x, PLAYER_HEIGHT, z);
  const k = Math.min(1, dt * SPEED);
  for (const [s, spot] of signs) {
    // Replaced, e.g. when a field is bought or the stand opens.
    if (!s.parent) {
      signs.delete(s);
      s.material.map?.dispose();
      s.material.dispose();
      continue;
    }
    const inside = spot !== null && Math.hypot(x - spot.x, z - spot.z) < spot.radius;
    const want = inside ? 0 : signOpacity(at.setFromMatrixPosition(s.matrixWorld), s.scale.x, s.scale.y, camera.position, target);
    s.material.opacity += (want - s.material.opacity) * k;
    s.visible = s.material.opacity > 0.01;
  }
}
