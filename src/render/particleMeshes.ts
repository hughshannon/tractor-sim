import * as THREE from 'three';
import type { ParticlePool } from './particles';

const PUFF_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec4 aPos;   // xyz, size
attribute vec4 aColor; // rgb, alpha
uniform vec3 uLight;
uniform vec4 uLamp;    // xz of the tractor, strength, unused
varying vec2 vUv2;
varying vec4 vColor2;
void main() {
  vUv2 = position.xy;
  vec4 mvPosition = viewMatrix * vec4(aPos.xyz, 1.0);
  // Fade puffs that drift into the lens, which matters most in the cab.
  float near = smoothstep(0.8, 3.0, -mvPosition.z);
  float lamp = uLamp.z * (1.0 - smoothstep(3.0, 11.0, distance(aPos.xz, uLamp.xy)));
  vColor2 = vec4(aColor.rgb * (uLight + vec3(1.0, 0.9, 0.72) * lamp), aColor.a * near);
  mvPosition.xy += position.xy * aPos.w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const PUFF_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
varying vec2 vUv2;
varying vec4 vColor2;
void main() {
  float a = 1.0 - smoothstep(0.15, 1.0, length(vUv2));
  gl_FragColor = vec4(vColor2.rgb, vColor2.a * a);
  if (gl_FragColor.a < 0.004) discard;
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** Soft camera-facing puffs: dust, smoke and spray. One draw call. */
export class PuffMesh {
  readonly mesh: THREE.Mesh;
  private geo = new THREE.InstancedBufferGeometry();
  private pos: THREE.InstancedBufferAttribute;
  private color: THREE.InstancedBufferAttribute;
  readonly light = new THREE.Color(1, 1, 1);
  readonly lamp = new THREE.Vector4();

  constructor(private pool: ParticlePool) {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.pos = new THREE.InstancedBufferAttribute(new Float32Array(pool.capacity * 4), 4);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(pool.capacity * 4), 4);
    for (const [name, a] of [['aPos', this.pos], ['aColor', this.color]] as const) {
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
    }
    this.geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uLight: { value: null }, uLamp: { value: null } }]),
      vertexShader: PUFF_VERTEX, fragmentShader: PUFF_FRAGMENT, transparent: true, depthWrite: false, fog: true,
    });
    mat.uniforms.uLight.value = this.light;
    mat.uniforms.uLamp.value = this.lamp;
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  sync(): void {
    this.pool.forEach((p, i) => {
      this.pos.setXYZW(i, p.x, p.y, p.z, p.size);
      // Quick fade in, long fade out.
      this.color.setXYZW(i, p.r, p.g, p.b, p.alpha * Math.min(1, p.t * 8) * (1 - p.t));
    });
    upload(this.pos, this.pool.count * 4);
    upload(this.color, this.pool.count * 4);
    this.geo.instanceCount = this.pool.count;
    this.mesh.visible = this.pool.count > 0;
  }
}

/** Solid tumbling scraps: soil clods, straw and stone chips. One draw call, lit like everything else. */
export class ScrapMesh {
  readonly mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();

  /** `shape` stretches each scrap, e.g. long and thin for straw. */
  constructor(private pool: ParticlePool, private shape: THREE.Vector3) {
    const mat = new THREE.MeshLambertMaterial({ flatShading: true });
    this.mesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1), mat, pool.capacity);
    this.mesh.setColorAt(0, this.c);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  sync(): void {
    this.pool.forEach((p, i) => {
      // Tumble in the air, then lie still.
      const spin = p.seed * 40 + (p.y > 0.05 ? p.age * (4 + p.seed * 9) : 0);
      this.q.setFromEuler(this.e.set(spin, spin * 0.7, p.seed * 6));
      this.p.set(p.x, p.y, p.z);
      const shrink = Math.min(1, (1 - p.t) * 4);
      this.s.copy(this.shape).multiplyScalar(p.size * shrink);
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
      this.mesh.setColorAt(i, this.c.setRGB(p.r, p.g, p.b));
    });
    upload(this.mesh.instanceMatrix, this.pool.count * 16);
    upload(this.mesh.instanceColor!, this.pool.count * 3);
    this.mesh.count = this.pool.count;
    this.mesh.visible = this.pool.count > 0;
  }
}

/** Send only the live part of a buffer to the GPU. */
function upload(a: THREE.BufferAttribute, length: number): void {
  a.clearUpdateRanges();
  if (length === 0) return;
  a.addUpdateRange(0, length);
  a.needsUpdate = true;
}
