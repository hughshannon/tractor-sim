export interface ParticleSpec {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Seconds. */
  life: number;
  /** Radius when spawned and when it expires. */
  size: number;
  grow: number;
  /** Linear RGB. */
  r: number; g: number; b: number;
  alpha: number;
  /** Downward acceleration (negative rises). */
  gravity: number;
  /** Fraction of velocity lost per second, roughly. */
  drag: number;
}

const X = 0, Y = 1, Z = 2, VX = 3, VY = 4, VZ = 5, AGE = 6, LIFE = 7, SIZE = 8, GROW = 9,
  R = 10, G = 11, B = 12, ALPHA = 13, GRAVITY = 14, DRAG = 15, SEED = 16;
const STRIDE = 17;

/** Particle state at one instant, as handed to renderers. Reused between calls. */
export interface ParticleView {
  x: number; y: number; z: number;
  size: number;
  r: number; g: number; b: number;
  alpha: number;
  /** 0..1 through its life. */
  t: number;
  age: number;
  /** Stable random 0..1 per particle. */
  seed: number;
}

/** Fixed-size particle store with no per-frame allocation. When full, new particles are dropped. */
export class ParticlePool {
  count = 0;
  private d: Float32Array;
  private view: ParticleView = { x: 0, y: 0, z: 0, size: 0, r: 0, g: 0, b: 0, alpha: 0, t: 0, age: 0, seed: 0 };

  /** Particles never sink below `floor` metres; they stop dead there. */
  constructor(readonly capacity: number, private floor = 0) {
    this.d = new Float32Array(capacity * STRIDE);
  }

  spawn(p: ParticleSpec): boolean {
    if (this.count >= this.capacity) return false;
    const o = this.count++ * STRIDE, d = this.d;
    d[o + X] = p.x; d[o + Y] = p.y; d[o + Z] = p.z;
    d[o + VX] = p.vx; d[o + VY] = p.vy; d[o + VZ] = p.vz;
    d[o + AGE] = 0; d[o + LIFE] = p.life;
    d[o + SIZE] = p.size; d[o + GROW] = p.grow;
    d[o + R] = p.r; d[o + G] = p.g; d[o + B] = p.b; d[o + ALPHA] = p.alpha;
    d[o + GRAVITY] = p.gravity; d[o + DRAG] = p.drag;
    d[o + SEED] = Math.random();
    return true;
  }

  /** `windX` / `windZ` carry particles that have drag; heavy ones (no drag) ignore it. */
  step(dt: number, windX = 0, windZ = 0): void {
    const d = this.d;
    for (let i = this.count - 1; i >= 0; i--) {
      const o = i * STRIDE;
      d[o + AGE] += dt;
      if (d[o + AGE] >= d[o + LIFE]) {
        // Fill the gap with the last particle.
        const last = --this.count * STRIDE;
        if (last !== o) d.copyWithin(o, last, last + STRIDE);
        continue;
      }
      const k = 1 - Math.exp(-d[o + DRAG] * dt);
      d[o + VX] += (windX - d[o + VX]) * k;
      d[o + VZ] += (windZ - d[o + VZ]) * k;
      d[o + VY] -= d[o + VY] * k + d[o + GRAVITY] * dt;
      d[o + X] += d[o + VX] * dt;
      d[o + Y] += d[o + VY] * dt;
      d[o + Z] += d[o + VZ] * dt;
      if (d[o + Y] < this.floor) {
        d[o + Y] = this.floor;
        d[o + VX] = d[o + VY] = d[o + VZ] = 0;
      }
    }
  }

  forEach(fn: (p: ParticleView, i: number) => void): void {
    const d = this.d, v = this.view;
    for (let i = 0; i < this.count; i++) {
      const o = i * STRIDE;
      v.age = d[o + AGE];
      v.t = v.age / d[o + LIFE];
      v.x = d[o + X]; v.y = d[o + Y]; v.z = d[o + Z];
      v.size = d[o + SIZE] + (d[o + GROW] - d[o + SIZE]) * v.t;
      v.r = d[o + R]; v.g = d[o + G]; v.b = d[o + B]; v.alpha = d[o + ALPHA];
      v.seed = d[o + SEED];
      fn(v, i);
    }
  }
}
