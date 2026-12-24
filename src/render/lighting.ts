import * as THREE from 'three';
import { nightFactor, sunAngle, sunHeight } from '../sim/daylight';
import { Sky } from './sky';
import { createPalette, skyPalette } from './skyPalette';
import { hash } from './util';

const MOON = new THREE.Color(0x9fb4ff);

let glowTex: THREE.Texture | null = null;

/** Soft radial gradient used for light pools and lens flares. */
export function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** Additive, unlit material whose strength is driven by the lamp level. */
export function glowMaterial(color: number, opts: { map?: boolean; side?: THREE.Side } = {}): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color, map: opts.map === false ? null : glowTexture(), transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, side: opts.side ?? THREE.FrontSide,
  });
}

interface LightEntry { light: THREE.Light; max: number }
interface GlowEntry { mat: THREE.Material & { opacity: number }; max: number }
interface LensEntry { mat: THREE.MeshBasicMaterial; off: THREE.Color; on: THREE.Color }

/**
 * Everything that switches on at night: real lights, additive glows and emissive lenses.
 * Every light costs time on every lit pixel, so unlit ones are taken out of the scene. That needs a second
 * set of shaders; `main` compiles both up front so dusk doesn't stutter.
 */
export class Lamps {
  private lights: LightEntry[] = [];
  private glows: GlowEntry[] = [];
  private lenses: LensEntry[] = [];
  level = -1;

  light<T extends THREE.Light>(light: T, max: number): T {
    light.intensity = 0;
    this.lights.push({ light, max });
    return light;
  }

  glow<T extends THREE.Material & { opacity: number }>(mat: T, max: number): T {
    this.glows.push({ mat, max });
    return mat;
  }

  /** An unlit lens that goes from `off` colour by day to `on` colour when lit. */
  lens(off: number, on: number): THREE.MeshBasicMaterial {
    const mat = new THREE.MeshBasicMaterial({ color: off });
    this.lenses.push({ mat, off: new THREE.Color(off), on: new THREE.Color(on) });
    return mat;
  }

  set(level: number): void {
    if (Math.abs(level - this.level) < 1e-3) return;
    this.level = level;
    for (const l of this.lights) {
      l.light.intensity = l.max * level;
      l.light.visible = level > 0.01;
    }
    for (const g of this.glows) {
      g.mat.opacity = g.max * level;
      g.mat.visible = level > 0.01;
    }
    for (const l of this.lenses) l.mat.color.lerpColors(l.off, l.on, level);
  }
}

/** Drives sky, fog, ambient and the sun/moon from the game clock. */
export class DayNight {
  private stars: THREE.Points;
  private starMat: THREE.PointsMaterial;
  private sky = new Sky();
  private palette = createPalette();
  private sunDir = new THREE.Vector3();
  private moonDir = new THREE.Vector3();
  private lightDir = new THREE.Vector3();

  constructor(
    private scene: THREE.Scene,
    private sun: THREE.DirectionalLight,
    private hemi: THREE.HemisphereLight,
  ) {
    // The dome covers the whole view, so no flat background is needed.
    scene.background = null;
    scene.add(this.sky.group);
    const n = 900;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = hash(i * 3) * Math.PI * 2;
      const y = 0.08 + hash(i * 3 + 1) * 0.92;
      const r = Math.sqrt(1 - y * y);
      pos.set([Math.cos(a) * r * 600, y * 600, Math.sin(a) * r * 600], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false,
    });
    this.stars = new THREE.Points(geo, this.starMat);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -1;
    scene.add(this.stars);
  }

  /**
   * `focus` is the point the shadow area is centred on, `seconds` real time for drifting clouds.
   * Returns the night factor (0 day .. 1 night).
   */
  update(time: number, focus: { x: number; z: number }, camera: THREE.Camera, seconds: number): number {
    const night = nightFactor(time);
    const s = sunHeight(time);
    const pal = skyPalette(s, this.palette);

    // The sun travels east (+X) to west (-X), tilted south so shadows keep some length at noon.
    // The moon rides opposite it and takes over the same light at night.
    const theta = sunAngle(time);
    this.sunDir.set(Math.cos(theta), Math.sin(theta), 0.45).normalize();
    this.moonDir.set(-Math.cos(theta), -Math.sin(theta), 0.45).normalize();

    this.scene.fog!.color.copy(pal.horizon);
    this.hemi.intensity = pal.hemiIntensity;
    this.hemi.color.copy(pal.hemiSky);
    this.hemi.groundColor.copy(pal.hemiGround);

    // Both are dark at the horizon, so swapping there is invisible. Keep the light itself a little higher
    // than the disc so shadows stay a sensible length.
    const up = s > 0;
    const a = up ? theta : theta + Math.PI;
    const dir = this.lightDir.set(Math.cos(a), Math.max(0.12, Math.sin(a)), 0.45).normalize();
    this.sun.position.set(focus.x + dir.x * 85, dir.y * 85, focus.z + dir.z * 85);
    this.sun.target.position.set(focus.x, 0, focus.z);
    if (up) {
      this.sun.intensity = pal.sunIntensity;
      this.sun.color.copy(pal.sun);
    } else {
      this.sun.intensity = 0.35 * Math.min(1, -s / 0.2);
      this.sun.color.copy(MOON);
    }

    this.starMat.opacity = Math.max(0, night - 0.3) / 0.7 * 0.9;
    this.stars.visible = this.starMat.opacity > 0.01;
    this.stars.position.copy(camera.position);
    this.sky.update(pal, this.sunDir, this.moonDir, night, camera.position, seconds);
    return night;
  }
}
