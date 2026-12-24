import * as THREE from 'three';
import type { ProduceId } from '../sim/crops';
import { box, cyl, mat } from './util';

export const PRODUCE_COLOR: Record<ProduceId, number> = {
  potato: 0xc8a070, tomato: 0xd8352a, pumpkin: 0xe8801c, sunflower: 0xf5c518,
};
const SHIRTS = [0x3a6ea8, 0xc8483a, 0x4a9a5a, 0xe0b040, 0x8a5aa8, 0xe07a9a, 0x3a3f48, 0xf0f0f0];
const TROUSERS = [0x2a3a5a, 0x4a3a2a, 0x3a3a3a, 0x5a6a7a];
const SKIN = [0xf0c8a0, 0xd8a070, 0xa8704a, 0x6e4a32];

/** A low-poly person with swinging limbs, facing +Z, standing on y = 0. */
export class Person {
  readonly root = new THREE.Group();
  /** Everything but the root, so walking can bob without disturbing the root's position. */
  readonly figure = new THREE.Group();
  readonly legs: THREE.Mesh[];
  readonly arms: THREE.Mesh[];
  private bag: THREE.Mesh;
  private body: THREE.Mesh;
  private head: THREE.Mesh;
  private carrying = false;
  private look = -1;

  constructor() {
    this.legs = [-0.11, 0.11].map((x) => box(0.16, 0.8, 0.18, TROUSERS[0], x, 0.4, 0));
    this.arms = [-0.3, 0.3].map((x) => box(0.12, 0.6, 0.14, SHIRTS[0], x, 1.1, 0));
    this.body = box(0.46, 0.62, 0.26, SHIRTS[0], 0, 1.11, 0);
    this.head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 1), mat(SKIN[0]));
    this.head.position.y = 1.62;
    this.head.castShadow = true;
    for (const limb of [...this.legs, ...this.arms]) {
      // Pivot limbs at the hip / shoulder.
      const h = (limb.geometry as THREE.BoxGeometry).parameters.height;
      limb.geometry.translate(0, -h / 2, 0);
      limb.position.y += h / 2;
    }
    this.bag = box(0.26, 0.24, 0.16, 0xb88a54, 0.32, 0.72, 0.08);
    this.bag.visible = false;
    this.figure.add(...this.legs, ...this.arms, this.body, this.head, this.bag);
    this.root.add(this.figure);
  }

  colors(shirt: number, trousers: number, skin: number): void {
    for (const m of [this.body, ...this.arms]) m.material = mat(shirt);
    for (const m of this.legs) m.material = mat(trousers);
    this.head.material = mat(skin);
  }

  /** Clothes, skin and height picked from a 0..1 value. */
  dress(look: number): void {
    if (look === this.look) return;
    this.look = look;
    const pick = (list: number[], k: number) => list[Math.floor(k) % list.length];
    this.colors(pick(SHIRTS, look * SHIRTS.length), pick(TROUSERS, look * 37), pick(SKIN, look * 53));
    this.root.scale.setScalar(0.88 + ((look * 97) % 1) * 0.2);
  }

  /** Show a bag of produce in the right hand. */
  carry(crop: ProduceId | null): void {
    this.carrying = crop !== null;
    this.bag.visible = this.carrying;
    if (crop) this.bag.material = mat(PRODUCE_COLOR[crop]);
  }

  /** Swing arms and legs; stride 0 stands still, 1 walks, more runs. */
  animate(stride: number, phase: number): void {
    const swing = Math.sin(phase) * 0.5 * stride;
    this.legs[0].rotation.x = swing;
    this.legs[1].rotation.x = -swing;
    this.arms[0].rotation.x = -swing * 0.8;
    this.arms[1].rotation.x = this.carrying ? -0.2 : swing * 0.8;
    this.figure.position.y = Math.abs(Math.sin(phase)) * 0.04 * stride;
  }
}

/** The farmer: checked-shirt red, blue dungarees and a straw hat. */
export function createFarmer(): Person {
  const p = new Person();
  p.colors(0xc8483a, 0x34508a, SKIN[0]);
  const brim = cyl(0.33, 0.33, 0.04, 0xe2c06a, 12);
  brim.position.y = 1.73;
  const crown = cyl(0.15, 0.19, 0.16, 0xe2c06a, 10);
  crown.position.y = 1.82;
  const band = cyl(0.195, 0.195, 0.04, 0x7a2a1a, 10);
  band.position.y = 1.77;
  p.figure.add(brim, crown, band);
  // Dungaree bib and straps.
  p.figure.add(box(0.34, 0.36, 0.03, 0x34508a, 0, 1.0, 0.14));
  for (const x of [-0.12, 0.12]) for (const z of [0.14, -0.14]) p.figure.add(box(0.06, 0.62, 0.02, 0x34508a, x, 1.12, z));
  return p;
}
