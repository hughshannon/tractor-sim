import * as THREE from 'three';
import { IMPLEMENTS, TRACTORS, canPull } from '../sim/equipment';
import type { Game } from '../sim/game';
import { BAYS, BAY_WIDTH, BAY_Z, SHED, SHED_WALLS, hitchPose } from '../sim/machinery';
import type { Canopy } from './cameraClearance';
import type { Lamps } from './lighting';
import { TractorView, buildImplement } from './tractorView';
import { box, labelSprite, mat } from './util';

const WALL_HEIGHT = 4.4;
const PAD_READY = 0x6dff5a;
const PAD_IDLE = 0xffd23a;
const PAD_TOO_WEAK = 0xe0563c;

interface ParkedImplementView {
  root: THREE.Group;
  /** Name and the outline showing where the tractor has to stand; shown only while nothing is hitched. */
  guide: THREE.Group;
  paint: THREE.MeshBasicMaterial;
}

/** The machinery shed with the tractors parked in it, and the implements standing in the yard or left out on the farm. */
export class MachineryView {
  private tractors = new Map<string, TractorView>();
  private implements = new Map<string, ParkedImplementView>();
  /** Roof and back wall fade out near the shed so the chase camera can see into the bays. */
  private fading: THREE.MeshLambertMaterial[] = [];
  private opacity = 1;
  /** Circles along the shed so the chase camera rises over its roof. It is not a wall: tractors park inside. */
  readonly cover: Canopy[] = BAYS.map((x) => ({
    x, z: (SHED.minZ + SHED.maxZ) / 2, radius: Math.max(BAY_WIDTH, SHED.maxZ - SHED.minZ) / 2 + 1.5,
  }));

  constructor(private scene: THREE.Scene, lamps: Lamps) {
    this.buildShed(lamps);
  }

  update(game: Game, dt: number): void {
    for (const id of Object.keys(TRACTORS)) {
      const parked = game.parkedTractors.get(id);
      let view = this.tractors.get(id);
      if (parked && !view) {
        view = new TractorView(false);
        view.showDriver(false);
        view.setColor(TRACTORS[id].color);
        this.tractors.set(id, view);
        this.scene.add(view.root);
      }
      if (!view) continue;
      view.root.visible = parked !== undefined;
      if (parked) view.root.position.set(BAYS[parked.bay], 0, BAY_Z);
    }

    const target = game.hitchTarget;
    for (const id of Object.keys(IMPLEMENTS)) {
      const pose = game.parkedImplements.get(id);
      let view = this.implements.get(id);
      if (pose && !view) {
        view = parkedImplement(id);
        this.implements.set(id, view);
        this.scene.add(view.root);
      }
      if (!view) continue;
      view.root.visible = pose !== undefined;
      if (!pose) continue;
      const at = hitchPose(id, pose);
      view.root.position.set(at.x, 0, at.z);
      view.root.rotation.y = at.heading;
      view.guide.visible = game.attached === null && !game.farmer;
      view.paint.color.setHex(!canPull(game.tractorDef, IMPLEMENTS[id]) ? PAD_TOO_WEAK : id === target ? PAD_READY : PAD_IDLE);
    }

    const { x, z } = game.player;
    const near = Math.abs(x) < SHED.maxX + 4 && z > SHED.minZ - 14 && z < SHED.maxZ + 9;
    this.opacity += ((near ? 0.12 : 1) - this.opacity) * Math.min(1, dt * 6);
    for (const m of this.fading) {
      m.opacity = this.opacity;
      m.depthWrite = this.opacity > 0.9;
    }
  }

  private buildShed(lamps: Lamps): void {
    const g = new THREE.Group();
    const w = SHED.maxX - SHED.minX, d = SHED.maxZ - SHED.minZ, cz = (SHED.minZ + SHED.maxZ) / 2;
    const fade = (m: THREE.Mesh, color: number) => {
      const material = new THREE.MeshLambertMaterial({ color, flatShading: true, transparent: true });
      this.fading.push(material);
      m.material = material;
      return m;
    };

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat(0x9b9a94));
    floor.position.set(0, 0.03, cz);
    floor.receiveShadow = true;
    g.add(floor);

    SHED_WALLS.forEach((b, i) => {
      const post = i >= 3;
      const m = box(b.maxX - b.minX, WALL_HEIGHT, b.maxZ - b.minZ, post ? 0x5a4330 : 0x47705a, (b.minX + b.maxX) / 2, WALL_HEIGHT / 2, (b.minZ + b.maxZ) / 2);
      g.add(i === 0 ? fade(m, 0x47705a) : m);
    });

    // Low gable roof, its ridge running along the row of bays, with a header beam over the openings.
    const run = d / 2 + 0.9, rise = 1.7;
    for (const side of [-1, 1]) {
      const slope = fade(box(w + 1.8, 0.18, Math.hypot(run, rise), 0, 0, WALL_HEIGHT + rise / 2 + 0.05, cz + side * run / 2), 0x8d949b);
      slope.rotation.x = side * Math.atan2(rise, run);
      g.add(slope);
    }
    g.add(fade(box(w + 0.8, 0.4, 0.3, 0, 0, WALL_HEIGHT - 0.2, SHED.maxZ - 0.15), 0xf0f0f0));

    BAYS.forEach((x, i) => {
      // Painted bay lines and a number on the apron in front of each bay.
      for (const side of [-1, 1]) {
        const line = new THREE.Mesh(new THREE.PlaneGeometry(0.12, d - 1).rotateX(-Math.PI / 2), mat(0xf2e27a));
        line.position.set(x + side * (BAY_WIDTH / 2 - 0.2), 0.05, cz);
        g.add(line);
      }
      const label = labelSprite(`${i + 1}`, { bg: 'rgba(40,40,20,0.8)', fg: '#ffd23a', scale: 0.6 });
      label.position.set(x, WALL_HEIGHT - 0.2, SHED.maxZ + 0.3);
      g.add(label);
    });
    const sign = labelSprite('MACHINERY SHED', { bg: 'rgba(40,40,20,0.8)', fg: '#ffd23a', scale: 0.9 });
    sign.position.set(0, WALL_HEIGHT + 2.9, SHED.maxZ);
    g.add(sign);

    // Signpost where the drive leaves the main yard.
    g.add(box(0.15, 2.4, 0.15, 0x5a4330, 9.6, 1.2, -19));
    const way = labelSprite('MACHINERY SHED\n& IMPLEMENTS', { bg: 'rgba(250,240,210,0.95)', fg: '#5a4330', scale: 0.5 });
    way.position.set(9.6, 2.6, -19);
    g.add(way);

    const light = lamps.light(new THREE.PointLight(0xffe0b0, 0, 22, 1.3), 30);
    light.position.set(0, 3.8, cz);
    g.add(light);
    this.scene.add(g);
  }
}

/** An implement at rest. The root sits where the tractor would, so the model lines up exactly when hitched. */
function parkedImplement(id: string): ParkedImplementView {
  const def = IMPLEMENTS[id];
  const root = new THREE.Group();
  root.add(buildImplement(def, true).group);

  const guide = new THREE.Group();
  const paint = new THREE.MeshBasicMaterial({ color: PAD_IDLE, transparent: true, opacity: 0.85 });
  const strip = (w: number, d: number, x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), paint);
    m.position.set(x, 0.07, z);
    guide.add(m);
  };
  // Tractor-sized outline with an arrow for the direction the tractor must face.
  for (const side of [-1, 1]) {
    strip(0.12, 4, side * 1.4, 0.2);
    strip(2.8, 0.12, 0, 0.2 + side * 2);
  }
  const arrow = new THREE.Shape([new THREE.Vector2(-0.7, 0.2), new THREE.Vector2(0.7, 0.2), new THREE.Vector2(0, -1.1)]);
  const head = new THREE.Mesh(new THREE.ShapeGeometry(arrow).rotateX(-Math.PI / 2), paint);
  head.position.y = 0.07;
  guide.add(head);
  strip(0.35, 1.2, 0, -0.7);
  const label = labelSprite(def.name, { scale: 0.55 });
  label.position.set(0, 2.7, def.offset);
  guide.add(label);
  root.add(guide);
  return { root, guide, paint };
}
