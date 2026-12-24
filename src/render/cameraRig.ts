import * as THREE from 'three';
import type { Box, TractorState } from '../sim/tractor';
import { cameraClearance, type Canopy } from './cameraClearance';

export type CameraMode = 'follow' | 'cab' | 'overhead';

const MODES: CameraMode[] = ['follow', 'cab', 'overhead'];
export const CAMERA_MODE_NAMES: Record<CameraMode, string> = {
  follow: 'Chase camera',
  cab: 'Cab view',
  overhead: 'Overhead camera',
};

const DEFAULT_FOV = 50;
const DEFAULT_NEAR = 0.5;
const CAB_FOV = 72;
const CAB_NEAR = 0.05;
/** Slight downward tilt so the hood and implement are in view. */
const CAB_PITCH = -0.12;
const MAX_LOOK_YAW = 2.2;
const MAX_LOOK_PITCH = 0.9;
/** Chase camera: low with the horizon in view while driving, higher while working so the rows are visible. */
const CHASE_DISTANCE = 16;
const DRIVE = { height: 5.6, lookY: 2.6 };
const WORK = { height: 8.2, lookY: 1.4 };
/** High enough to see over trees and boulders and, close up, over a tall implement. */
const RAISED_HEIGHT = 10.5;
/** The camera sits this much closer to the farmer on foot than to the tractor. */
const ON_FOOT_SCALE = 0.55;
const MIN_HEIGHT = 3.6;
const MIN_DISTANCE = 3;
/** How far ahead of the tractor to centre the shadow area, towards what the camera sees. */
const SHADOW_AHEAD = 22;

/**
 * Smooth chase camera with zoom (mouse wheel), a first-person cab view and an overhead mode.
 * In the cab view, drag with the mouse to look around; the view eases back to the front on release.
 */
export class CameraRig {
  mode: CameraMode = 'follow';
  zoom = 1;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private yaw = 0;
  private initialised = false;
  private eye: THREE.Object3D | null = null;
  private lookYaw = 0;
  private lookPitch = 0;
  private dragging = false;
  private tmp = new THREE.Vector3();
  private boxes: readonly Box[] = [];
  private tall: readonly Canopy[] = [];
  /** Ground point the shadows should be centred on. */
  readonly shadowFocus = { x: 0, z: 0 };

  constructor(private camera: THREE.PerspectiveCamera, dom: HTMLElement) {
    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom = Math.max(0.5, Math.min(2.5, this.zoom * (e.deltaY > 0 ? 1.1 : 0.9)));
      },
      { passive: false },
    );
    dom.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'cab' || e.button !== 0) return;
      this.dragging = true;
      dom.setPointerCapture(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.lookYaw = clamp(this.lookYaw - e.movementX * 0.005, -MAX_LOOK_YAW, MAX_LOOK_YAW);
      this.lookPitch = clamp(this.lookPitch - e.movementY * 0.005, -MAX_LOOK_PITCH, MAX_LOOK_PITCH);
    });
    const release = () => (this.dragging = false);
    dom.addEventListener('pointerup', release);
    dom.addEventListener('pointercancel', release);
  }

  /** Point the cab view from this object (a child of the tractor body at the driver's eyes). */
  setCabAnchor(eye: THREE.Object3D): void {
    this.eye = eye;
  }

  /** Buildings the chase camera must stay out of, and trees and boulders it must see over. */
  setObstacles(boxes: readonly Box[], tall: readonly Canopy[]): void {
    this.boxes = boxes;
    this.tall = tall;
  }

  /** Cycle chase → cab → overhead (there is no cab view on foot). Returns the new mode. */
  toggle(onFoot = false): CameraMode {
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
    if (onFoot && this.mode === 'cab') this.mode = 'overhead';
    this.lookYaw = this.lookPitch = 0;
    this.dragging = false;
    // Snap rather than glide when leaving the cab so the camera doesn't sweep through the tractor.
    this.initialised = false;
    return this.mode;
  }

  /**
   * Follow the tractor, or the farmer (from closer in) when on foot.
   * `working` is 0 with the implement raised, 1 lowered.
   */
  update(t: TractorState, dt: number, working = 0, onFoot = false): void {
    const cab = this.mode === 'cab' && !onFoot && this.eye !== null;
    this.setLens(cab ? CAB_FOV : DEFAULT_FOV, cab ? CAB_NEAR : DEFAULT_NEAR);

    // Follow heading lazily; when reversing keep the camera behind the tractor's nose direction.
    let dy = t.heading - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, dt * 2.5);

    const ahead = this.mode === 'overhead' ? 0 : SHADOW_AHEAD;
    const facing = cab ? t.heading + this.lookYaw : this.yaw;
    this.shadowFocus.x = t.x + Math.sin(facing) * ahead;
    this.shadowFocus.z = t.z + Math.cos(facing) * ahead;

    if (cab) {
      this.updateCab(t, dt);
      return;
    }

    const target = new THREE.Vector3(t.x, 0, t.z);
    const desired = new THREE.Vector3();
    if (this.mode !== 'overhead') {
      const bx = -Math.sin(this.yaw), bz = -Math.cos(this.yaw);
      const scale = this.zoom * (onFoot ? ON_FOOT_SCALE : 1);
      const want = CHASE_DISTANCE * scale;
      const clear = cameraClearance(t.x, t.z, bx, bz, want, this.boxes, this.tall);
      const dist = Math.max(MIN_DISTANCE, clear.distance);
      let height = Math.max(MIN_HEIGHT, (DRIVE.height + (WORK.height - DRIVE.height) * working) * scale);
      const raised = onFoot && !clear.blocked ? RAISED_HEIGHT * ON_FOOT_SCALE : RAISED_HEIGHT;
      if (clear.blocked) height = Math.max(height, raised);
      // Backed up against a wall: trade distance for height so the tractor stays in frame.
      height += Math.max(0, raised - height) * (1 - Math.min(1, dist / want));
      desired.set(t.x + bx * dist, height, t.z + bz * dist);
      target.y = onFoot ? 1.4 : DRIVE.lookY + (WORK.lookY - DRIVE.lookY) * working;
      // Look a little ahead, but less so when pressed up close or the tractor drops out of frame.
      const lead = (onFoot ? 2 : 4) * Math.min(1, dist / want);
      target.x -= bx * lead;
      target.z -= bz * lead;
    } else {
      desired.set(t.x, 55 * this.zoom, t.z - 18 * this.zoom);
    }
    if (!this.initialised) {
      this.pos.copy(desired);
      this.look.copy(target);
      this.initialised = true;
    }
    const k = Math.min(1, dt * 5);
    this.pos.lerp(desired, k);
    this.look.lerp(target, Math.min(1, dt * 8));
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  private updateCab(t: TractorState, dt: number): void {
    // Glance back to the front when the mouse is released.
    if (!this.dragging) {
      const k = Math.min(1, dt * 3);
      this.lookYaw -= this.lookYaw * k;
      this.lookPitch -= this.lookPitch * k;
    }
    // The eye is parented to the vibrating tractor body, so engine shake comes through for free.
    const eye = this.eye!;
    eye.updateWorldMatrix(true, false);
    eye.getWorldPosition(this.tmp);
    this.camera.position.copy(this.tmp);
    this.camera.rotation.set(CAB_PITCH + this.lookPitch, t.heading + Math.PI + this.lookYaw, 0, 'YXZ');
    // Keep the chase camera ready to resume from behind the tractor.
    this.pos.copy(this.tmp);
    this.look.set(t.x, 0, t.z);
  }

  private setLens(fov: number, near: number): void {
    if (this.camera.fov === fov && this.camera.near === near) return;
    this.camera.fov = fov;
    this.camera.near = near;
    this.camera.updateProjectionMatrix();
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
