import * as THREE from 'three';
import type { TractorState } from '../sim/tractor';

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

  /** Follow the tractor, or the farmer (from closer in) when on foot. */
  update(t: TractorState, dt: number, onFoot = false): void {
    const cab = this.mode === 'cab' && !onFoot && this.eye !== null;
    this.setLens(cab ? CAB_FOV : DEFAULT_FOV, cab ? CAB_NEAR : DEFAULT_NEAR);

    // Follow heading lazily; when reversing keep the camera behind the tractor's nose direction.
    let dy = t.heading - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, dt * 2.5);

    if (cab) {
      this.updateCab(t, dt);
      return;
    }

    const target = new THREE.Vector3(t.x, 0, t.z);
    const desired = new THREE.Vector3();
    if (this.mode !== 'overhead') {
      const scale = this.zoom * (onFoot ? 0.55 : 1);
      const dist = 16 * scale, height = 10 * scale;
      desired.set(t.x - Math.sin(this.yaw) * dist, height, t.z - Math.cos(this.yaw) * dist);
      const lead = onFoot ? 2 : 4;
      target.x += Math.sin(this.yaw) * lead;
      target.z += Math.cos(this.yaw) * lead;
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
