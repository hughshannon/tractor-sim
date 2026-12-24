import * as THREE from 'three';
import type { SkyPalette } from './skyPalette';
import { hash } from './util';

/** Inside the camera's far plane; the dome follows the camera so it never gets closer. */
const DOME_RADIUS = 700;

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
varying vec3 vDir;
uniform vec3 zenith, horizon, glow, sunColor, sunDir, moonDir;
uniform float sunVisible, night;
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  // Glow hugs the horizon and wraps part-way around from the sun's side.
  vec2 flatSun = normalize(sunDir.xz + 1e-5);
  float side = max(dot(normalize(d.xz + 1e-5), flatSun), 0.0);
  vec3 low = mix(horizon, glow, side * side * exp(-up * 5.0) * smoothstep(-0.02, 0.05, d.y));
  vec3 c = mix(low, zenith, 1.0 - exp(-up * 3.2));

  float s = max(dot(d, sunDir), 0.0);
  float aboveLand = smoothstep(-0.01, 0.01, d.y);
  c += sunColor * (pow(s, 40.0) * 0.18 + pow(s, 400.0) * 0.35) * sunVisible;
  c = mix(c, sunColor * 1.6 + 0.3, smoothstep(0.9988, 0.9992, s) * sunVisible * aboveLand);

  float m = max(dot(d, moonDir), 0.0);
  c += vec3(0.35, 0.45, 0.75) * pow(m, 220.0) * 0.25 * night;
  c = mix(c, vec3(0.80, 0.85, 0.95), smoothstep(0.9991, 0.9994, m) * night * aboveLand);

  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <dithering_fragment>
}`;

const CLOUDS = 36;
const PUFFS = 5;
/** Clouds drift along X inside this half-width and shrink away before they wrap around. */
const CLOUD_SPAN = 420;
const CLOUD_FADE = 70;
const CLOUD_SPEED = 1.6;
/** Low enough to show in the chase view, which sees only the bottom of the sky. */
const CLOUD_BASE = 52;

interface Puff { x: number; y: number; z: number; dx: number; dy: number; dz: number; sx: number; sy: number; sz: number; yaw: number }

/** Gradient sky dome with sun and moon, plus drifting low-poly clouds. */
export class Sky {
  readonly group = new THREE.Group();
  private uniforms = {
    zenith: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    glow: { value: new THREE.Color() },
    sunColor: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
    moonDir: { value: new THREE.Vector3(0, -1, 0) },
    sunVisible: { value: 1 },
    night: { value: 0 },
  };
  private dome: THREE.Mesh;
  private clouds: THREE.InstancedMesh;
  private cloudMat: THREE.MeshLambertMaterial;
  private puffs: Puff[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(DOME_RADIUS, 32, 20),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT,
        side: THREE.BackSide, depthWrite: false, fog: false, dithering: true,
      }),
    );
    // Drawn after the land, so only sky that is actually visible gets shaded.
    this.dome.renderOrder = 10;
    this.dome.frustumCulled = false;

    for (let i = 0; i < CLOUDS; i++) {
      const h = (k: number) => hash(i * 41 + k + 9001);
      const x = (h(0) * 2 - 1) * CLOUD_SPAN;
      const z = (h(1) * 2 - 1) * CLOUD_SPAN;
      const y = CLOUD_BASE + h(2) * 40;
      const size = 9 + h(3) * 11;
      for (let k = 0; k < PUFFS; k++) {
        const g = (n: number) => h(10 + k * 5 + n);
        const along = k - (PUFFS - 1) / 2;
        // Big puffs in the middle, small ones trailing off at the ends.
        const r = size * (1 - Math.abs(along) * 0.24) * (0.8 + g(0) * 0.4);
        this.puffs.push({
          x, y, z, dx: along * size * 0.85, dy: r * 0.2, dz: (g(1) - 0.5) * size * 0.9,
          sx: r * 1.25, sy: r * 0.5, sz: r, yaw: g(2) * Math.PI,
        });
      }
    }
    this.cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, fog: false });
    this.clouds = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), this.cloudMat, this.puffs.length);
    this.clouds.frustumCulled = false;
    this.clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.dome, this.clouds);
  }

  /** `sunDir` and `moonDir` are unit vectors towards the sun and moon; `night` is 0 (day) to 1. */
  update(pal: SkyPalette, sunDir: THREE.Vector3, moonDir: THREE.Vector3, night: number, camera: THREE.Vector3, seconds: number): void {
    const u = this.uniforms;
    u.zenith.value.copy(pal.zenith);
    u.horizon.value.copy(pal.horizon);
    u.glow.value.copy(pal.glow);
    u.sunColor.value.copy(pal.sun);
    u.sunDir.value.copy(sunDir);
    u.moonDir.value.copy(moonDir);
    u.sunVisible.value = THREE.MathUtils.smoothstep(sunDir.y, -0.08, 0.02);
    u.night.value = night;
    this.dome.position.copy(camera);
    this.cloudMat.emissive.copy(pal.cloud);
    // The overhead camera can climb above the clouds, where they would only hide the farm.
    this.clouds.visible = camera.y < CLOUD_BASE - 10;
    if (this.clouds.visible) this.driftClouds(seconds);
  }

  private driftClouds(seconds: number): void {
    const width = CLOUD_SPAN * 2;
    this.puffs.forEach((c, i) => {
      const x = THREE.MathUtils.euclideanModulo(c.x + seconds * CLOUD_SPEED + CLOUD_SPAN, width) - CLOUD_SPAN;
      const k = THREE.MathUtils.smoothstep(CLOUD_SPAN - Math.abs(x), 0, CLOUD_FADE);
      this.p.set(x + c.dx * k, c.y + c.dy * k, c.z + c.dz * k);
      this.q.setFromAxisAngle(this.yAxis, c.yaw);
      this.s.set(c.sx, c.sy, c.sz).multiplyScalar(Math.max(k, 1e-4));
      this.clouds.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
    });
    this.clouds.instanceMatrix.needsUpdate = true;
  }
}
