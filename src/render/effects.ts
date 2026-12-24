import * as THREE from 'three';
import { CROPS, type CropId } from '../sim/crops';
import type { ImplementKind } from '../sim/equipment';
import { TILE_SIZE, TileState, type Field } from '../sim/field';
import type { Game } from '../sim/game';
import type { Box, TractorState } from '../sim/tractor';
import { tractorPush } from './cropModels';
import { ParticlePool, type ParticleSpec } from './particles';
import { PuffMesh, ScrapMesh } from './particleMeshes';

/** Light breeze, in the direction the clouds drift. */
const WIND_X = 0.8;
const WIND_Z = 0.3;

const color = (hex: number) => new THREE.Color(hex);
const ROAD_DUST = color(0xe6d6b4);
const SOIL_DUST = color(0x9a7450);
const STRAW_DUST = color(0xd8c48c);
const CHAFF = color(0xf2e2a8);
const SOIL_CLOD = [color(0x4e3520), color(0x68482c), color(0x3e2a1a)];
const STONE = [color(0x8a8780), color(0x6f6c66), color(0xa8a49a)];
const SEED_COLOR = color(0xe6d59a);
const SPRAY = color(0xe4f2f4);
const SMOKE_CLEAN = color(0x8c8c8c);
const SMOKE_DIRTY = color(0x1c1a18);
const LEAF = color(0x7a8a3a);
const CROP_SCRAP = Object.fromEntries(
  Object.values(CROPS).map((c) => [c.id, color(c.ripeColor)]),
) as Record<CropId, THREE.Color>;

/** Dust colour and strength (0..1) of the ground a wheel is rolling over. */
export function groundDust(game: Game, dirt: readonly Box[], x: number, z: number): { color: THREE.Color; amount: number } {
  const f = game.fieldAt(x, z);
  if (f) {
    const s = f.state[f.tileAt(x, z)];
    if (s === TileState.Plowed || s === TileState.Seeded) return { color: SOIL_DUST, amount: 0.8 };
    if (s === TileState.Stubble) return { color: STRAW_DUST, amount: 0.6 };
    return { color: SOIL_DUST, amount: 0 };
  }
  const onDirt = dirt.some((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ);
  return { color: ROAD_DUST, amount: onDirt ? 1 : 0 };
}

interface WorkedTile { crop: CropId | null; until: number }

/** Dust, smoke, soil, chaff and spray thrown up by the tractor. Purely cosmetic: reads the game, never changes it. */
export class Effects {
  readonly puffs = new ParticlePool(900, 0.05);
  readonly clods = new ParticlePool(400, 0.04);
  readonly straw = new ParticlePool(700, 0.04);
  private puffMesh = new PuffMesh(this.puffs);
  private clodMesh = new ScrapMesh(this.clods, new THREE.Vector3(1, 0.8, 1));
  private strawMesh = new ScrapMesh(this.straw, new THREE.Vector3(0.65, 0.65, 1.9));
  /** Tiles worked moments ago, still being passed over by the implement. */
  private worked = new Map<string, WorkedTile>();
  private travelled = 0;
  /** 1 when last driving forwards, -1 in reverse: which end meets an obstacle. */
  private direction = 1;
  /** The tractor as drawn this frame, which particles have to line up with. */
  private drawn: TractorState;
  /** Share of the full particle count to spawn, 0..1. */
  density = 1;

  constructor(
    scene: THREE.Scene, private game: Game, private dirt: readonly Box[],
    private sun: THREE.DirectionalLight, private hemi: THREE.HemisphereLight,
  ) {
    this.drawn = game.tractor;
    scene.add(this.puffMesh.mesh, this.clodMesh.mesh, this.strawMesh.mesh);
    game.onWork = (field, tile, kind, crop) => this.tileWorked(field, tile, kind, crop);
  }

  /** `dt` is 0 while the game is paused; `throttle` is 0..1; `lamps` is how far the lights are on, 0..1. */
  update(dt: number, throttle: number, lamps: number, drawn: TractorState = this.game.tractor): void {
    const t = this.drawn = drawn;
    tractorPush.value.set(t.x, t.z, Math.sin(t.heading), Math.cos(t.heading));
    if (dt > 0) {
      this.travelled += Math.abs(t.speed) * dt;
      if (Math.abs(t.speed) > 0.5) this.direction = Math.sign(t.speed);
      this.exhaust(dt, throttle);
      this.wheels(dt);
      this.implement(dt);
      this.puffs.step(dt, WIND_X, WIND_Z);
      this.clods.step(dt);
      this.straw.step(dt, WIND_X, WIND_Z);
    }
    // Puffs are unlit quads, so give them the light a surface in the open would get.
    this.puffMesh.light.copy(this.hemi.color).multiplyScalar(this.hemi.intensity / Math.PI);
    const s = (this.sun.intensity * 0.5) / Math.PI, c = this.sun.color;
    this.puffMesh.light.r += c.r * s;
    this.puffMesh.light.g += c.g * s;
    this.puffMesh.light.b += c.b * s;
    this.puffMesh.lamp.set(t.x, t.z, lamps * 0.45, 0);
    this.puffMesh.sync();
    this.clodMesh.sync();
    this.strawMesh.sync();
  }

  /**
   * Stone chips and a burst of dust where the tractor, or a lowered implement, hit something. Thrown up and out
   * to both sides: whatever was hit is in the way ahead, and the tractor hides anything low from the chase camera.
   */
  bump(): void {
    const imp = this.game.implement;
    const front = this.direction > 0;
    // A lowered implement may be what struck; otherwise it is the end of the tractor that was leading.
    const reach = imp && this.game.lowered && imp.offset > 0 === front ? imp.offset : this.direction * 1.6;
    for (let i = Math.round(12 + 12 * this.density); i > 0; i--) {
      const out = i % 2 ? 1 : -1;
      const [px, pz] = this.local(out * (0.3 + Math.random()), reach);
      const [vx, vz] = this.turned(out * (0.8 + Math.random() * 3), -this.direction * Math.random() * 1.5);
      this.scrap(this.clods, pick(STONE), px, 0.8 + Math.random() * 0.6, pz, vx, 3.5 + Math.random() * 3.5, vz, 0.08 + Math.random() * 0.11, 1.5);
    }
    for (let i = Math.round(6 + 8 * this.density); i > 0; i--) {
      const out = i % 2 ? 1 : -1;
      const [px, pz] = this.local(out * (0.6 + Math.random()), reach);
      const [vx, vz] = this.turned(out * (1 + Math.random() * 2.2), -this.direction * Math.random());
      this.dust(ROAD_DUST, px, 0.6, pz, vx, 1.2 + Math.random() * 1.4, vz, 0.5, 0.45, 1.7, 1.3);
    }
  }

  private tileWorked(field: Field, tile: number, kind: ImplementKind, crop: CropId | null): void {
    this.worked.set(`${field.id}:${tile}`, { crop, until: this.travelled + TILE_SIZE * 1.1 });
    if (kind !== 'harvester' || !crop) return;
    // The plants on the tile come down at once: scatter them over it so they fall rather than vanish.
    const [cx, cz] = field.tileCenter(tile);
    const height = CROPS[crop].height;
    for (let i = 0; i < 9; i++) {
      this.scrap(this.straw, Math.random() < 0.3 ? LEAF : CROP_SCRAP[crop],
        cx + spread(TILE_SIZE / 2), height * (0.3 + Math.random() * 0.7), cz + spread(TILE_SIZE / 2),
        spread(0.8), 0.4 + Math.random() * 1.2, spread(0.8), 0.07 + Math.random() * 0.06, 0.9, 1.5);
    }
  }

  private exhaust(dt: number, throttle: number): void {
    const { game } = this;
    // The engine is off with an empty tank or with the farmer out of the cab.
    if (game.fuel <= 0 || game.farmer) return;
    const load = Math.min(1, throttle * 0.6 + (game.workingNow ? 0.5 : 0));
    // Worn engines smoke: darker and thicker as condition falls below half.
    const worn = Math.max(0, 1 - game.tractorWear * 2);
    const [x, z] = this.local(0.45, 1.75);
    const [vx, vz] = this.velocity(0.35);
    for (let n = this.times((5 + load * 16 + worn * 14) * dt); n > 0; n--) {
      const c = SMOKE_CLEAN.clone().lerp(SMOKE_DIRTY, Math.min(1, load * 0.45 + worn * 0.8));
      this.dust(c, x, 2.8, z, vx + spread(0.15), 1.3 + load * 1.2, vz + spread(0.15), 0.12 + load * 0.16 + worn * 0.25, 0.09, 0.45 + load * 0.35, 0.9 + Math.random() * 0.6);
    }
  }

  private wheels(dt: number): void {
    const speed = Math.abs(this.game.tractor.speed);
    if (speed < 1) return;
    const dir = Math.sign(this.game.tractor.speed);
    const power = Math.min(1, speed / 10);
    for (const side of [-1, 1]) {
      const [x, z] = this.local(side, -0.8 - dir * 0.6);
      const ground = groundDust(this.game, this.dirt, x, z);
      if (ground.amount === 0) continue;
      const [vx, vz] = this.velocity(0.25);
      for (let n = this.times(26 * power * ground.amount * dt); n > 0; n--) {
        this.dust(ground.color, x + spread(0.3), 0.25, z + spread(0.3), vx + spread(0.7), 0.4 + Math.random() * 0.7, vz + spread(0.7),
          0.38 * power * ground.amount + 0.06, 0.35, 1.3 + power * 1.1, 1.1 + Math.random() * 0.9);
      }
    }
  }

  private implement(dt: number): void {
    const { game } = this;
    for (const [k, w] of this.worked) if (this.travelled > w.until) this.worked.delete(k);
    const imp = game.implement;
    if (!imp || !game.workingNow || this.worked.size === 0) return;
    // Sample points along the bar; only those over freshly worked tiles throw anything up.
    const perMetre = { plow: 34, seeder: 14, harvester: 30, sprayer: 26 }[imp.kind];
    const fx = Math.sin(game.tractor.heading), fz = Math.cos(game.tractor.heading);
    const [vx, vz] = this.velocity(0.4);
    for (let n = this.times(perMetre * imp.width * dt); n > 0; n--) {
      const across = spread(imp.width / 2);
      const [x, z] = this.local(across, imp.offset);
      const field = game.fieldAt(x, z);
      const tile = field && this.worked.get(`${field.id}:${field.tileAt(x, z)}`);
      if (!tile) continue;
      const roll = Math.random();
      switch (imp.kind) {
        case 'plow':
          // Clods roll off the blades to one side, over the freshly turned soil.
          if (roll < 0.6) this.scrap(this.clods, pick(SOIL_CLOD), x, 0.25, z, vx + spread(0.7) - fz * 1.1, 1.2 + Math.random() * 1.6, vz + spread(0.7) + fx * 1.1, 0.06 + Math.random() * 0.1, 1.1);
          else if (roll < 0.8) this.dust(SOIL_DUST, x, 0.3, z, spread(0.5), 0.5, spread(0.5), 0.2, 0.35, 1.3, 1.5);
          break;
        case 'seeder':
          if (roll < 0.45) this.scrap(this.clods, SEED_COLOR, x, 0.7, z, vx + spread(0.2), 0, vz + spread(0.2), 0.03, 0.5);
          else this.dust(SOIL_DUST, x, 0.2, z, spread(0.4), 0.35, spread(0.4), 0.16, 0.25, 0.9, 1.2);
          break;
        case 'harvester':
          // Thrown high and wide enough to show around the tractor from behind.
          if (roll < 0.6) this.scrap(this.straw, Math.random() < 0.5 ? CHAFF : CROP_SCRAP[tile.crop ?? 'wheat'], x + fx * 0.3, 1.1, z + fz * 0.3, vx + spread(2.6), 2.6 + Math.random() * 3.2, vz + spread(1.6), 0.05 + Math.random() * 0.055, 1.6, 1.1);
          else if (roll < 0.9) this.dust(STRAW_DUST, x, 1.0, z, vx + spread(1.8), 1.7, vz + spread(1.2), 0.3, 0.45, 2.0, 1.7);
          break;
        case 'sprayer':
          this.dust(SPRAY, x, 0.65, z, vx * 0.6 + spread(0.35), -1.0, vz * 0.6 + spread(0.35), 0.3, 0.07, 0.55, 0.75);
          break;
      }
    }
  }

  /** How many particles to spawn this frame for a full-density expected count. */
  private times(expected: number): number {
    return wholeNumber(expected * this.density);
  }

  /** World x/z of a point given in the tractor's own frame (x across, z forward). */
  private local(x: number, z: number): [number, number] {
    const t = this.drawn, s = Math.sin(t.heading), c = Math.cos(t.heading);
    return [t.x + x * c + z * s, t.z - x * s + z * c];
  }

  /** A world x/z direction from one given in the tractor's own frame. */
  private turned(x: number, z: number): [number, number] {
    const { heading } = this.drawn, s = Math.sin(heading), c = Math.cos(heading);
    return [x * c + z * s, -x * s + z * c];
  }

  /** The tractor's velocity, scaled: how much of its motion a particle inherits. */
  private velocity(k: number): [number, number] {
    const t = this.game.tractor;
    return [Math.sin(t.heading) * t.speed * k, Math.cos(t.heading) * t.speed * k];
  }

  private dust(c: THREE.Color, x: number, y: number, z: number, vx: number, vy: number, vz: number, alpha: number, size: number, grow: number, life: number): void {
    this.puffs.spawn({ ...SPEC, x, y, z, vx, vy, vz, r: c.r, g: c.g, b: c.b, alpha, size, grow, life, drag: 1.6 });
  }

  private scrap(pool: ParticlePool, c: THREE.Color, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, drag = 0): void {
    const shade = 0.8 + Math.random() * 0.4;
    pool.spawn({
      ...SPEC, x, y, z, vx, vy, vz, r: c.r * shade, g: c.g * shade, b: c.b * shade, size, grow: size,
      life: life * (0.8 + Math.random() * 0.5), drag, gravity: 9.8,
    });
  }
}

const SPEC: ParticleSpec = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 1, grow: 1, r: 1, g: 1, b: 1, alpha: 1, gravity: 0, drag: 0 };

const spread = (r: number) => (Math.random() * 2 - 1) * r;
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
/** Turn a fractional expected count into a whole number that averages out over frames. */
const wholeNumber = (expected: number) => Math.floor(expected + Math.random());
