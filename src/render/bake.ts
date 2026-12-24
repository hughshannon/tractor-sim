import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isShared } from './util';

const bakedMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

/**
 * Merge the plain coloured parts under `root` into one mesh, so a model made of dozens of boxes costs one
 * draw call. Parts with their own material (paint, glass, lamps) stay separate, and so does anything under
 * an object in `moving`, which can be baked on its own.
 */
export function bake<T extends THREE.Object3D>(root: T, moving: readonly THREE.Object3D[] = []): T {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const parts: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>[] = [];
  const visit = (o: THREE.Object3D) => {
    if (moving.includes(o)) return;
    const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
    if (m.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && m.children.length === 0 && m.visible && isShared(m.material)) parts.push(m);
    o.children.forEach(visit);
  };
  root.children.forEach(visit);

  for (const casts of [true, false]) {
    const group = parts.filter((p) => p.castShadow === casts);
    if (group.length < 2) continue;
    const merged = mergeGeometries(group.map((p) => {
      const g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toRoot, p.matrixWorld));
      const n = g.attributes.position.count, { r, g: gr, b } = p.material.color;
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) colors.set([r, gr, b], i * 3);
      return g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }));
    const mesh = new THREE.Mesh(merged, bakedMaterial);
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    for (const p of group) {
      p.removeFromParent();
      p.geometry.dispose();
    }
    root.add(mesh);
  }
  return root;
}
