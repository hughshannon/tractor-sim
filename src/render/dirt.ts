import * as THREE from 'three';
import type { Box } from '../sim/tractor';
import { mat } from './util';

export interface DirtArea { box: Box; color: number }

/**
 * Cut overlapping areas into rectangles that never overlap, grouped by colour. Where areas overlap the first wins.
 * Every cut runs right across, so neighbouring rectangles share whole edges and no gaps can open between them.
 */
export function cutAreas(areas: readonly DirtArea[]): Map<number, Box[]> {
  const cuts = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
  const xs = cuts(areas.flatMap(({ box }) => [box.minX, box.maxX]));
  const zs = cuts(areas.flatMap(({ box }) => [box.minZ, box.maxZ]));
  const out = new Map<number, Box[]>();
  for (let i = 1; i < xs.length; i++) {
    for (let j = 1; j < zs.length; j++) {
      const x = (xs[i - 1] + xs[i]) / 2, z = (zs[j - 1] + zs[j]) / 2;
      const area = areas.find(({ box: b }) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ);
      if (!area) continue;
      if (!out.has(area.color)) out.set(area.color, []);
      out.get(area.color)!.push({ minX: xs[i - 1], maxX: xs[i], minZ: zs[j - 1], maxZ: zs[j] });
    }
  }
  return out;
}

/** The yard and tracks as one flat layer, one mesh per colour. Overlapping planes would flicker. */
export function dirtMeshes(areas: readonly DirtArea[]): THREE.Mesh[] {
  return [...cutAreas(areas)].map(([color, boxes]) => {
    const pos: number[] = [], normal: number[] = [], index: number[] = [];
    for (const b of boxes) {
      const n = pos.length / 3;
      pos.push(b.minX, 0, b.minZ, b.minX, 0, b.maxZ, b.maxX, 0, b.maxZ, b.maxX, 0, b.minZ);
      normal.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setIndex(index);
    const m = new THREE.Mesh(geo, mat(color));
    m.position.y = 0.01;
    m.receiveShadow = true;
    // Drawn after everything standing on it, so hidden ground is never lit. The grass under it comes later still.
    m.renderOrder = 1;
    return m;
  });
}
