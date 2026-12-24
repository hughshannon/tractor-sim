import * as THREE from 'three';
import { PRODUCE_IDS, type ProduceId } from '../sim/crops';
import { CRATE, LANES, type StandShift } from '../sim/shift';
import { PRODUCE_COLOR, Person, createFarmer } from './person';
import { box, cyl, hash, labelSprite, mat } from './util';

const WOOD = 0x9a6a3e, WOOD_DARK = 0x6e4a2a, CRATE_WOOD = 0xb88a54;
/** World x of the far and near ends of the counters, and the farmer's aisle behind them. */
const FAR_X = -7.5, NEAR_X = 5.5, AISLE_X = 6.7, SHELF_X = 8.6;
const LANE_GAP = 3.1;
const COUNTER_Y = 1;
const POP_TIME = 1.1;

const laneZ = (lane: number) => (lane - (LANES - 1) / 2) * LANE_GAP;
const posX = (pos: number) => FAR_X + (NEAR_X - FAR_X) * pos;

/** A chunky, instantly recognisable piece of produce about half a metre across, sitting on y = 0. */
function produceModel(crop: ProduceId): THREE.Group {
  const g = new THREE.Group();
  const blob = (r: number, color: number, x: number, y: number, z: number, sy = 1, sx = 1) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(color));
    m.position.set(x, y, z);
    m.scale.set(sx, sy, 1);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  if (crop === 'potato') {
    blob(0.17, PRODUCE_COLOR.potato, -0.13, 0.13, 0.06, 0.75, 1.3).rotation.y = 0.5;
    blob(0.17, 0xb08a5c, 0.15, 0.13, 0, 0.75, 1.3).rotation.y = -0.6;
    blob(0.16, 0xd2ac7c, 0, 0.34, 0, 0.75, 1.3);
  } else if (crop === 'tomato') {
    blob(0.26, PRODUCE_COLOR.tomato, 0, 0.23, 0, 0.88);
    for (let i = 0; i < 5; i++) {
      const leaf = box(0.06, 0.03, 0.2, 0x3f8a32);
      leaf.geometry.translate(0, 0, 0.09);
      leaf.position.y = 0.47;
      leaf.rotation.set(0.35, (i / 5) * Math.PI * 2, 0, 'YXZ');
      g.add(leaf);
    }
    g.add(box(0.05, 0.12, 0.05, 0x3f8a32, 0, 0.52, 0));
  } else if (crop === 'pumpkin') {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      blob(0.17, i % 2 ? PRODUCE_COLOR.pumpkin : 0xd06a10, Math.cos(a) * 0.15, 0.22, Math.sin(a) * 0.15, 1.25);
    }
    g.add(box(0.07, 0.18, 0.07, 0x4a7a30, 0, 0.48, 0));
  } else {
    // A flower head tipped up towards the camera.
    const head = new THREE.Group();
    for (let i = 0; i < 10; i++) {
      const petal = box(0.13, 0.2, 0.04, PRODUCE_COLOR.sunflower);
      petal.geometry.translate(0, 0.24, 0);
      petal.rotation.z = (i / 10) * Math.PI * 2;
      head.add(petal);
    }
    const middle = cyl(0.17, 0.17, 0.09, 0x5a3418, 12);
    middle.rotation.x = Math.PI / 2;
    head.add(middle);
    head.position.y = 0.32;
    head.rotation.x = -0.7;
    g.add(head);
  }
  return g;
}

/** One of each kind of produce, of which one (or none) is shown. */
class ProduceSlot {
  readonly root = new THREE.Group();
  private models = new Map<ProduceId, THREE.Group>();

  constructor(scale = 1) {
    for (const id of PRODUCE_IDS) {
      const m = produceModel(id);
      m.visible = false;
      this.models.set(id, m);
      this.root.add(m);
    }
    this.root.scale.setScalar(scale);
  }

  show(crop: ProduceId | null | undefined): void {
    this.root.visible = !!crop;
    for (const [id, m] of this.models) m.visible = id === crop;
  }
}

function canvasSprite(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.SpriteMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map, depthWrite: false });
}

/** Speech bubbles for orders of one and two crates, calm and running out of patience. */
function bubbleMaterial(wide: boolean, angry: boolean): THREE.SpriteMaterial {
  const w = wide ? 224 : 128;
  return canvasSprite(w, 144, (c) => {
    c.fillStyle = angry ? '#ffd0c4' : '#fffdf4';
    c.strokeStyle = angry ? '#d8352a' : '#4a3a2a';
    c.lineWidth = 6;
    c.beginPath();
    c.roundRect(5, 5, w - 10, 112, 26);
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(w / 2 - 14, 114);
    c.lineTo(w / 2, 138);
    c.lineTo(w / 2 + 14, 114);
    c.fill();
    c.stroke();
  });
}

/** Yellow badge with the number key for a kind of produce. */
function keyMaterial(n: number): THREE.SpriteMaterial {
  return canvasSprite(64, 64, (c) => {
    c.fillStyle = '#ffd23a';
    c.strokeStyle = '#4a3a2a';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(32, 32, 28, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = '#2a2a10';
    c.font = 'bold 42px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(`${n}`, 32, 35);
  });
}

class CustomerView {
  readonly root = new THREE.Group();
  private person = new Person();
  private bubble: THREE.Sprite;
  private wants = [new ProduceSlot(1.05), new ProduceSlot(1.05)];

  private key: THREE.Sprite;

  constructor(private bubbles: THREE.SpriteMaterial[], private keys: Map<ProduceId, THREE.SpriteMaterial>) {
    this.bubble = new THREE.Sprite(bubbles[0]);
    this.key = new THREE.Sprite(keys.get('potato'));
    this.key.scale.setScalar(0.62);
    this.key.renderOrder = 1;
    this.root.add(this.person.root, this.bubble, this.key);
    for (const w of this.wants) this.root.add(w.root);
  }

  update(c: StandShift['customers'][number], now: number, camera: THREE.Camera, showKey: boolean): void {
    const waiting = c.mood === 'waiting';
    this.root.position.set(posX(c.pos), 0, laneZ(c.lane) - 1);
    this.person.dress(c.look);
    this.person.root.rotation.y = waiting ? Math.PI / 2 - 0.7 : -Math.PI / 2;
    this.person.carry(waiting ? null : c.holding);
    this.person.animate(waiting ? 0.5 : 1.3, now * (waiting ? 5 : 11) + c.id);
    this.bubble.visible = waiting;
    if (waiting) {
      const two = c.order.length > 1;
      const angry = c.pos > 0.72;
      this.bubble.material = this.bubbles[(two ? 1 : 0) + (angry ? 2 : 0)];
      this.bubble.scale.set(two ? 1.75 : 1, 1.12, 1);
      this.bubble.position.set(angry ? Math.sin(now * 30) * 0.03 : 0, 2.55, 0);
    }
    // The produce floats just in front of the bubble, on the line from its middle to the camera.
    const middle = new THREE.Vector3(0, 0.08, 0).applyQuaternion(camera.quaternion).add(this.bubble.position);
    const toCamera = camera.position.clone().sub(this.root.position).sub(middle).normalize();
    this.wants.forEach((w, i) => {
      w.show(waiting ? c.order[i] : null);
      w.root.position.copy(middle).addScaledVector(toCamera, 0.5);
      w.root.position.x += c.order.length > 1 ? (i - 0.5) * 0.72 : 0;
      w.root.position.y -= 0.27; // models stand on their base
    });
    this.key.visible = showKey && waiting;
    if (this.key.visible) {
      this.key.material = this.keys.get(c.order[0])!;
      this.key.position.copy(middle).addScaledVector(toCamera, 1);
      this.key.position.x += 0.62;
      this.key.position.y += 0.35;
    }
  }
}

class ItemView {
  readonly root = new THREE.Group();
  private produce = new ProduceSlot(0.95);
  private tray = new THREE.Group();
  private coin: THREE.Mesh;

  constructor() {
    this.tray.add(box(0.72, 0.06, 0.56, CRATE_WOOD, 0, 0.05, 0));
    for (const s of [-1, 1]) {
      this.tray.add(box(0.72, 0.16, 0.05, CRATE_WOOD, 0, 0.12, s * 0.27), box(0.05, 0.16, 0.56, CRATE_WOOD, s * 0.35, 0.12, 0));
    }
    this.produce.root.position.y = 0.08;
    this.coin = cyl(0.24, 0.24, 0.07, 0xffd23a, 14);
    this.root.add(this.tray, this.produce.root, this.coin);
  }

  update(i: StandShift['items'][number], now: number): void {
    const past = Math.max(0, i.pos - 1);
    this.root.position.set(posX(i.pos), COUNTER_Y + 0.08 - past * 6, laneZ(i.lane));
    this.tray.visible = i.crop !== null;
    this.produce.show(i.crop);
    this.coin.visible = i.crop === null;
    this.coin.position.y = 0.3;
    this.coin.rotation.set(Math.PI / 2, 0, now * 5, 'YXZ');
    this.coin.rotation.y = now * 5;
  }
}

/** The inside of the stand during a shift: four counters seen from above, drawn in place of the farm. */
export class ShiftView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(36, 1, 1, 120);
  private farmer = createFarmer();
  private held = new ProduceSlot(0.8);
  private customers: CustomerView[] = [];
  private items: ItemView[] = [];
  private shelf = new Map<ProduceId, THREE.Group[]>();
  private pops: { sprite: THREE.Sprite; age: number }[] = [];
  private marker: THREE.Mesh;
  private bubbles = [bubbleMaterial(false, false), bubbleMaterial(true, false), bubbleMaterial(false, true), bubbleMaterial(true, true)];
  private keys = new Map(PRODUCE_IDS.map((id, i) => [id, keyMaterial(i + 1)]));
  private shift: StandShift | null = null;
  private lastItem = 0;
  private toss = 0;

  constructor() {
    const s = this.scene;
    s.background = new THREE.Color(0x9fd3f0);
    s.add(new THREE.HemisphereLight(0xdff2ff, 0x7a6a4a, 1.5));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
    sun.position.set(6, 16, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 12, bottom: -12, near: 1, far: 40 });
    sun.shadow.bias = -0.0005;
    s.add(sun);
    this.buildSet();

    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.7, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd23a }),
    );
    this.marker.position.set(AISLE_X, 0.09, 0);
    this.farmer.root.scale.setScalar(1.15);
    this.farmer.root.rotation.y = -Math.PI / 2 + 0.5;
    this.held.root.position.set(0, 0.98, 0.42);
    this.farmer.figure.add(this.held.root);
    s.add(this.marker, this.farmer.root);
  }

  private buildSet(): void {
    const s = this.scene;
    const slab = (w: number, d: number, color: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat(color));
      m.position.set(x, y, z);
      m.receiveShadow = true;
      s.add(m);
    };
    slab(120, 90, 0x77a843, 0, 0, 0);
    slab(4, 90, 0x6a6a68, FAR_X - 4.5, 0.01, 0); // the road the customers come from
    slab(15.5, LANES * LANE_GAP + 1, 0xb09c72, -1, 0.02, -0.5);
    const depth = LANES * LANE_GAP + 0.6;
    for (let i = 0; i < 6; i++) s.add(box(0.72, 0.08, depth, i % 2 ? 0xa87848 : 0x9c6e40, NEAR_X + 0.35 + i * 0.74, 0.02, -0.3));

    for (let lane = 0; lane < LANES; lane++) {
      const z = laneZ(lane);
      const length = NEAR_X - FAR_X + 0.6, mid = (NEAR_X + FAR_X) / 2;
      s.add(box(length, 0.12, 0.95, WOOD, mid, COUNTER_Y, z));
      s.add(box(length, 0.7, 0.1, 0xc8382a, mid, 0.6, z + 0.36), box(length, 0.12, 0.12, 0xf4f0e8, mid, 0.62, z + 0.38));
      for (const x of [FAR_X, mid, NEAR_X]) s.add(box(0.16, 0.95, 0.7, WOOD_DARK, x, 0.48, z));
    }

    // Shelves behind the farmer: a crate of each kind that empties as the stock runs down.
    PRODUCE_IDS.forEach((id, i) => {
      const z = laneZ(i);
      s.add(box(1.5, 0.8, 2.3, WOOD_DARK, SHELF_X, 0.4, z), box(1.6, 0.1, 2.4, CRATE_WOOD, SHELF_X, 0.82, z));
      for (const e of [-1, 1]) s.add(box(1.6, 0.3, 0.08, CRATE_WOOD, SHELF_X, 1, z + e * 1.16));
      const pile: THREE.Group[] = [];
      for (let n = 0; n < 6; n++) {
        const m = produceModel(id);
        m.position.set(SHELF_X - 0.35 + (n % 2) * 0.7, 0.87, z - 0.7 + Math.floor(n / 2) * 0.7);
        pile.push(m);
        s.add(m);
      }
      this.shelf.set(id, pile);
    });

    // Bushes and trees round the edge.
    for (let i = 0; i < 26; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side < 0 ? FAR_X - 8 - hash(i) * 14 : SHELF_X + 3 + hash(i) * 14;
      const z = -16 + hash(i + 99) * 26;
      const r = 0.8 + hash(i + 7) * 0.9;
      const trunk = cyl(0.15, 0.2, 1.2, WOOD_DARK, 6);
      trunk.position.set(x, 0.6, z);
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), mat(i % 3 ? 0x4f8a38 : 0x5f9a40));
      crown.position.set(x, 1.2 + r * 0.7, z);
      crown.castShadow = true;
      s.add(trunk, crown);
    }
  }

  update(shift: StandShift, stock: Record<ProduceId, number>, dt: number, now: number): void {
    const f = this.farmer.root.position;
    const z = laneZ(shift.lane);
    if (shift !== this.shift) {
      this.shift = shift;
      this.lastItem = 0;
      this.pops.forEach((p) => this.removePop(p.sprite));
      this.pops = [];
      f.set(AISLE_X, 0.06, z);
    }
    const step = (z - f.z) * Math.min(1, dt * 18);
    f.z += step;
    this.marker.position.z = z;
    this.farmer.animate(Math.min(1.4, Math.abs(z - f.z) * 2), now * 16);
    const newest = shift.items.reduce((n, i) => (i.dir < 0 ? Math.max(n, i.id) : n), 0);
    if (newest > this.lastItem) {
      this.lastItem = newest;
      this.toss = 1;
    }
    this.toss = Math.max(0, this.toss - dt * 6);
    // Arms out holding the chosen produce, swinging forward on each throw.
    for (const arm of this.farmer.arms) arm.rotation.x = -1.1 - Math.sin(this.toss * Math.PI) * 0.7;
    this.held.show(stock[shift.selected] > 0 && this.toss === 0 ? shift.selected : null);

    this.pool(this.customers, shift.customers.length, () => new CustomerView(this.bubbles, this.keys));
    shift.customers.forEach((c, i) => this.customers[i].update(c, now, this.camera, shift.easy));
    this.pool(this.items, shift.items.length, () => new ItemView());
    shift.items.forEach((c, i) => this.items[i].update(c, now));
    for (const [id, pile] of this.shelf) {
      const crates = Math.ceil(stock[id] / CRATE[id]);
      pile.forEach((m, i) => (m.visible = i < crates));
    }

    for (const e of shift.effects.splice(0)) {
      const sprite = labelSprite(e.text, { bg: e.good ? 'rgba(40,110,40,0.92)' : 'rgba(160,40,30,0.92)', scale: 0.75 });
      sprite.position.set(posX(Math.min(1, e.pos)), 2, laneZ(e.lane) + 0.6);
      sprite.renderOrder = 5;
      sprite.material.depthTest = false;
      this.scene.add(sprite);
      this.pops.push({ sprite, age: 0 });
    }
    for (const p of this.pops) {
      p.age += dt;
      p.sprite.position.y += dt * 1.1;
      p.sprite.material.opacity = Math.min(1, (POP_TIME - p.age) * 3);
      if (p.age >= POP_TIME) this.removePop(p.sprite);
    }
    this.pops = this.pops.filter((p) => p.age < POP_TIME);
  }

  /** The counter at a point on the screen (-1..1 each way), or null away from the counters. */
  laneAt(x: number, y: number): number | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -COUNTER_Y), new THREE.Vector3());
    if (!hit) return null;
    // Customers stand behind their counter, so most of the gap behind one belongs to it.
    const lane = Math.round((hit.z + 0.8) / LANE_GAP + (LANES - 1) / 2);
    return lane >= 0 && lane < LANES ? lane : null;
  }

  /** Match the camera to the window, backing off on narrow screens so every counter stays in view. */
  frame(aspect: number): void {
    const c = this.camera;
    const distance = Math.max(23, 34.5 / aspect);
    c.aspect = aspect;
    c.position.set(0.6, distance * 0.77, distance * 0.64);
    c.lookAt(0.6, 0.6, 0.1);
    c.updateProjectionMatrix();
  }

  private removePop(sprite: THREE.Sprite): void {
    this.scene.remove(sprite);
    sprite.material.map?.dispose();
    sprite.material.dispose();
  }

  /** Grow a pool of views to n and show only the first n. */
  private pool<T extends { root: THREE.Group }>(views: T[], n: number, make: () => T): void {
    while (views.length < n) {
      const v = make();
      views.push(v);
      this.scene.add(v.root);
    }
    views.forEach((v, i) => (v.root.visible = i < n));
  }
}
