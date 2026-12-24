import * as THREE from 'three';
import { CROP_IDS, type CropId } from '../sim/crops';
import { Field, TILE_SIZE, TileState } from '../sim/field';
import {
  GROUND_TINT, TURN_TINT, Stage, cropGeometries, cropLods, cropMaterials, cropStage, cropView, stageScale, windTime,
} from './cropModels';
import type { QualitySettings } from './quality';
import { sign } from './signs';
import { hash } from './util';

const PX = 4; // texture pixels per tile

/**
 * Crop rows per tile, as Z offsets from the tile centre. They sit in the two dark furrow stripes that
 * paintTexture draws (texture rows run towards -Z, so furrow pixel rows 0 and 2 land at +0.75 and -0.25).
 */
const ROW_Z = [0.75, -0.25];
const NO_STAGE = 255;

const SOIL: Record<TileState, [number, number, number]> = {
  [TileState.Grass]: [112, 160, 64],
  [TileState.Plowed]: [104, 72, 44],
  [TileState.Seeded]: [118, 86, 54],
  [TileState.Ripe]: [118, 86, 54],
  [TileState.Stubble]: [190, 168, 104],
};

const ROUGH: [number, number, number] = [92, 128, 58];

/** Crops are drawn in square chunks this many tiles across, each culled and simplified on its own. */
const CHUNK = 6;
/** Seconds for growth to be redrawn across the whole field, a few chunks per frame. */
const GROWTH_REFRESH = 0.5;

/** Where the camera is and how much detail to draw. Fields updated without one draw everything in full. */
export interface CropViewer {
  x: number;
  y: number;
  z: number;
  quality: QualitySettings;
}

/** Start shrinking crops at this share of the draw distance. */
const FADE_FROM = 0.75;

/** Point the shared crop shader at the camera. Call once per frame, before updating fields. */
export function setCropViewer(v: CropViewer): void {
  const far = v.quality.cropDistance;
  cropView.value.set(v.x, v.z, far * FADE_FROM, far);
}

interface Chunk {
  tiles: number[];
  minX: number; maxX: number; minZ: number; maxZ: number;
  bounds: THREE.Sphere;
  /** One instanced mesh per crop/stage code seen here so far. */
  meshes: Map<number, THREE.InstancedMesh>;
  dirty: boolean;
  growing: boolean;
}

/** Renders one field: a soil texture with per-tile states and instanced crop models per crop and stage. */
export class FieldView {
  readonly group = new THREE.Group();
  private data: Uint8Array;
  private texture: THREE.DataTexture;
  private chunks: Chunk[] = [];
  /** Last drawn state, crop and fertilizer per tile, to find what changed. */
  private drawn: Int16Array;
  /** Last rendered crop/stage code per tile, so the soil can be repainted when a stage changes. */
  private tileStage: Uint8Array;
  private sign: THREE.Group;
  private lastVersion = -1;
  private lastOwned: boolean | null = null;
  private nextChunk = 0;
  private refresh = 0;
  private tmpM = new THREE.Matrix4();
  private tmpC = new THREE.Color();
  private tint = new THREE.Color();
  private tmpQ = new THREE.Quaternion();
  private tmpS = new THREE.Vector3();
  private tmpP = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);

  constructor(private field: Field) {
    const w = field.cols * PX, h = field.rows * PX;
    this.data = new Uint8Array(w * h * 4);
    this.texture = new THREE.DataTexture(this.data, w, h);
    this.texture.magFilter = THREE.NearestFilter;
    // Seen at a low angle, far soil shimmers without mipmaps.
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.generateMipmaps = true;
    this.texture.anisotropy = 8;
    this.texture.colorSpace = THREE.SRGBColorSpace;

    const geo = new THREE.PlaneGeometry(field.width, field.depth);
    geo.rotateX(-Math.PI / 2);
    const plane = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: this.texture }));
    plane.position.set(field.x + field.width / 2, 0.03, field.z + field.depth / 2);
    plane.receiveShadow = true;
    this.group.add(plane);

    // Darker border strip.
    const border = new THREE.Mesh(
      new THREE.PlaneGeometry(field.width + 1.2, field.depth + 1.2).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: 0x55702e }),
    );
    border.position.set(plane.position.x, 0.015, plane.position.z);
    border.receiveShadow = true;
    this.group.add(border);

    this.drawn = new Int16Array(field.size).fill(-1);
    this.tileStage = new Uint8Array(field.size).fill(NO_STAGE);
    for (let r0 = 0; r0 < field.rows; r0 += CHUNK) {
      for (let c0 = 0; c0 < field.cols; c0 += CHUNK) this.chunks.push(this.makeChunk(c0, r0));
    }

    this.sign = new THREE.Group();
    this.group.add(this.sign);
  }

  private makeChunk(c0: number, r0: number): Chunk {
    const f = this.field;
    const c1 = Math.min(f.cols, c0 + CHUNK), r1 = Math.min(f.rows, r0 + CHUNK);
    const tiles: number[] = [];
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) tiles.push(r * f.cols + c);
    const minX = f.x + c0 * TILE_SIZE, maxX = f.x + c1 * TILE_SIZE;
    const minZ = f.z + r0 * TILE_SIZE, maxZ = f.z + r1 * TILE_SIZE;
    return {
      tiles, minX, maxX, minZ, maxZ,
      bounds: new THREE.Sphere(
        new THREE.Vector3((minX + maxX) / 2, 1, (minZ + maxZ) / 2), Math.hypot(maxX - minX, maxZ - minZ) / 2 + 2,
      ),
      meshes: new Map(), dirty: true, growing: false,
    };
  }

  update(dt: number, viewer: CropViewer | null = null): void {
    windTime.value = performance.now() / 1000;
    const f = this.field;
    if (f.owned !== this.lastOwned) {
      this.lastOwned = f.owned;
      this.buildSign();
    }
    if (f.version !== this.lastVersion) {
      this.lastVersion = f.version;
      this.findChanges();
    }
    // Growth is slow, so redraw it a chunk or so at a time rather than all at once.
    this.refresh = Math.min(this.chunks.length, this.refresh + (this.chunks.length * dt) / GROWTH_REFRESH);
    for (; this.refresh >= 1; this.refresh--) {
      const chunk = this.chunks[this.nextChunk];
      this.nextChunk = (this.nextChunk + 1) % this.chunks.length;
      if (chunk.growing) chunk.dirty = true;
    }
    for (const chunk of this.chunks) {
      if (chunk.dirty) this.layOut(chunk);
      this.setDetail(chunk, viewer);
    }
  }

  /** Repaint tiles whose state changed and mark their chunks to be laid out again. */
  private findChanges(): void {
    const f = this.field;
    for (const chunk of this.chunks) {
      for (const i of chunk.tiles) {
        const now = f.state[i] | (f.fert[i] << 3) | (f.crop[i] << 4);
        if (this.drawn[i] === now) continue;
        this.drawn[i] = now;
        chunk.dirty = true;
        this.paintTile(i);
      }
    }
  }

  /** Choose the model detail, visibility and shadows for a chunk from its distance to the camera. */
  private setDetail(chunk: Chunk, viewer: CropViewer | null): void {
    let tier = 0, visible = true, shadows = true;
    if (viewer) {
      const q = viewer.quality;
      const dx = Math.max(chunk.minX - viewer.x, 0, viewer.x - chunk.maxX);
      const dz = Math.max(chunk.minZ - viewer.z, 0, viewer.z - chunk.maxZ);
      const flat = Math.hypot(dx, dz), dist = Math.hypot(flat, viewer.y);
      tier = dist < q.cropLod[0] ? 0 : dist < q.cropLod[1] ? 1 : 2;
      visible = flat < q.cropDistance;
      shadows = dist < q.cropShadows;
    }
    for (const [code, m] of chunk.meshes) {
      m.visible = visible && m.count > 0;
      if (!m.visible) continue;
      m.castShadow = shadows;
      m.geometry = cropLods(cropGeometries()[code >> 2][code & 3])[tier];
    }
  }

  private buildSign(): void {
    const f = this.field;
    this.sign.clear();
    const text = f.owned ? `${f.name}\n${f.hectares.toFixed(2)} ha` : `${f.name} — FOR SALE\n$${f.price.toLocaleString()}`;
    const label = sign(text, { bg: f.owned ? 'rgba(30,60,25,0.8)' : 'rgba(150,40,30,0.85)', scale: 0.9 });
    const x = f.x - 1.5, z = f.z - 1.5;
    label.position.set(x, 3.6, z);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.8, 0.15), new THREE.MeshLambertMaterial({ color: 0x6b4a2b }));
    post.position.set(x, 1.4, z);
    post.castShadow = true;
    this.sign.add(post, label);
  }

  private paintTile(i: number): void {
    const f = this.field;
    const w = f.cols * PX;
    const c = i % f.cols;
    // Texture v=0 is at the plane's +Z edge after rotation, so flip rows.
    const tr = f.rows - 1 - Math.floor(i / f.cols);
    const s = f.state[i] as TileState;
    // Rough, darker grass where a boulder sits.
    let base = f.blocked[i] ? ROUGH : SOIL[s];
    const code = this.tileStage[i];
    if (code !== NO_STAGE) {
      const [tr0, tg, tb, k] = GROUND_TINT[CROP_IDS[code >> 2]][code & 3];
      base = [base[0] + (tr0 - base[0]) * k, base[1] + (tg - base[1]) * k, base[2] + (tb - base[2]) * k];
    }
    for (let py = 0; py < PX; py++) {
      for (let px = 0; px < PX; px++) {
        const X = c * PX + px, Y = tr * PX + py;
        let k = 0.88 + hash(X * 7919 + Y * 104729) * 0.2;
        if (s === TileState.Plowed || s === TileState.Seeded || s === TileState.Ripe) {
          if (py % 2 === 0) k *= 0.82; // furrows
        } else if (s === TileState.Stubble && px % 2 === 0) {
          k *= 0.9;
        }
        // Fertilized soil reads darker and richer.
        if (f.fert[i]) k *= 0.78;
        const o = (Y * w + X) * 4;
        this.data[o] = Math.min(255, base[0] * k);
        this.data[o + 1] = Math.min(255, base[1] * k);
        this.data[o + 2] = Math.min(255, base[2] * k);
        this.data[o + 3] = 255;
      }
    }
    this.texture.needsUpdate = true;
  }

  private setTileStage(i: number, code: number): void {
    if (this.tileStage[i] === code) return;
    this.tileStage[i] = code;
    this.paintTile(i);
  }

  private chunkMesh(chunk: Chunk, code: number): THREE.InstancedMesh {
    let mesh = chunk.meshes.get(code);
    if (mesh) return mesh;
    const { color, depth } = cropMaterials();
    mesh = new THREE.InstancedMesh(cropGeometries()[code >> 2][code & 3], color, chunk.tiles.length * ROW_Z.length);
    mesh.customDepthMaterial = depth;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, this.tmpC.setHex(0xffffff)); // allocate instanceColor before first render
    mesh.boundingSphere = chunk.bounds;
    mesh.count = 0;
    chunk.meshes.set(code, mesh);
    this.group.add(mesh);
    return mesh;
  }

  /** Place the crop instances of one chunk. */
  private layOut(chunk: Chunk): void {
    const f = this.field;
    chunk.dirty = chunk.growing = false;
    for (const m of chunk.meshes.values()) m.count = 0;
    for (const i of chunk.tiles) {
      const s = f.state[i];
      if (s !== TileState.Seeded && s !== TileState.Ripe) {
        this.setTileStage(i, NO_STAGE);
        continue;
      }
      if (s === TileState.Seeded) chunk.growing = true;
      const ci = f.crop[i];
      const id: CropId = CROP_IDS[ci];
      const { stage, t } = cropStage(f.growth[i], s === TileState.Ripe);
      const code = (ci << 2) | stage;
      this.setTileStage(i, code);
      const mesh = this.chunkMesh(chunk, code);
      const grow = stageScale(stage, t);
      // Late in the mature stage the crop starts turning towards its ripe colour.
      const turnHex = TURN_TINT[id];
      const turn = stage === Stage.Mature && turnHex !== null ? Math.max(0, t - 0.5) * 2 * 0.7 : 0;
      if (turn > 0) this.tint.setHex(turnHex!);
      const [cx, cz] = f.tileCenter(i);
      for (let r = 0; r < ROW_Z.length; r++) {
        const seed = (i * ROW_Z.length + r) * 7 + f.id * 100003;
        const j1 = hash(seed), j2 = hash(seed + 1), j3 = hash(seed + 2);
        this.tmpP.set(cx + (j1 - 0.5) * 0.3, 0, cz + ROW_Z[r] + (j2 - 0.5) * 0.08);
        // Flip and mirror segments so neighbours never repeat exactly, while keeping them along the row.
        this.tmpQ.setFromAxisAngle(this.up, (j1 < 0.5 ? 0 : Math.PI) + (j3 - 0.5) * 0.12);
        const size = grow * (0.92 + j3 * 0.16);
        this.tmpS.set(j2 < 0.5 ? -size : size, size * (0.94 + j2 * 0.12), size);
        this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
        const n = mesh.count++;
        mesh.setMatrixAt(n, this.tmpM);
        this.tmpC.setScalar(0.9 + j1 * 0.2);
        if (turn > 0) this.tmpC.lerp(this.tint, turn);
        mesh.setColorAt(n, this.tmpC);
      }
    }
    for (const m of chunk.meshes.values()) {
      if (m.count === 0) continue;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    }
  }
}
