// Memory-safe spatial chunk mesh merger & Modern house material/door builder
import * as THREE from 'three';
import { disposeGeometrySafe } from './memoryManager';
import type { DoorDef } from './presets';
import type { DoorSpot, SpotsMap } from './types';

interface BucketData {
  material: THREE.Material;
  p: number[];
  n: number[];
  t: number[];
}

// Re-export helpers for clean typing
export interface DoorHandle {
  g: THREE.Group;
  c: THREE.Vector3;
  slide?: 'x' | 'z';
  dist?: number;
  dir?: number;
  box?: THREE.Box3;
  t: number;
}

// Two-pass spatial chunk merger: dramatically cuts draw calls, preserves transparency & UVs,
// skips degenerate triangles, and immediately disposes original raw OBJ geometries!
export function mergeAndOptimizeMap(root: THREE.Object3D): THREE.Group {
  const buckets = new Map<string, BucketData>();
  const oldMeshes: THREE.Mesh[] = [];
  const oldGeos = new Set<THREE.BufferGeometry>();
  const v = new THREE.Vector3();
  const nVec = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  const cellSize = 4.5;

  root.updateMatrixWorld(true);

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    oldMeshes.push(mesh);
    oldGeos.add(mesh.geometry);

    const rawGeo = mesh.geometry;
    const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    const A = g.attributes;
    if (!A.position) {
      if (g !== rawGeo) g.dispose();
      return;
    }
    if (!A.normal) g.computeVertexNormals();

    nm.getNormalMatrix(mesh.matrixWorld);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = g.groups.length
      ? g.groups
      : [{ start: 0, count: A.position.count, materialIndex: 0 }];

    const posAttr = A.position;
    const normAttr = A.normal;
    const uvAttr = A.uv;
    const count = posAttr.count;

    // Pre-transform positions into a flat Float32Array to avoid cloning huge BufferAttributes
    const worldPos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
      worldPos[i * 3] = v.x;
      worldPos[i * 3 + 1] = v.y;
      worldPos[i * 3 + 2] = v.z;
    }

    for (const gr of groups) {
      const mat = mats[gr.materialIndex ?? 0] || mats[0];
      if (!mat) continue;
      const limit = Math.min(gr.start + gr.count, count);

      for (let i = gr.start; i + 2 < limit; i += 3) {
        const i0 = i * 3;
        const i1 = (i + 1) * 3;
        const i2 = (i + 2) * 3;

        // Skip zero-area / degenerate triangles
        const ax = worldPos[i1] - worldPos[i0];
        const ay = worldPos[i1 + 1] - worldPos[i0 + 1];
        const az = worldPos[i1 + 2] - worldPos[i0 + 2];
        const bx = worldPos[i2] - worldPos[i0];
        const by = worldPos[i2 + 1] - worldPos[i0 + 1];
        const bz = worldPos[i2 + 2] - worldPos[i0 + 2];
        const cx = ay * bz - az * by;
        const cy = az * bx - ax * bz;
        const cz = ax * by - ay * bx;
        if (cx * cx + cy * cy + cz * cz < 1e-10) continue;

        const mx = Math.floor((worldPos[i0] + worldPos[i1] + worldPos[i2]) / (3 * cellSize));
        const my = Math.floor((worldPos[i0 + 1] + worldPos[i1 + 1] + worldPos[i2 + 1]) / (3 * cellSize));
        const mz = Math.floor((worldPos[i0 + 2] + worldPos[i1 + 2] + worldPos[i2 + 2]) / (3 * cellSize));
        const key = `${mat.uuid}:${mx},${my},${mz}`;

        let b = buckets.get(key);
        if (!b) {
          b = { material: mat, p: [], n: [], t: [] };
          buckets.set(key, b);
        }

        for (let j = i; j < i + 3; j++) {
          const j3 = j * 3;
          b.p.push(worldPos[j3], worldPos[j3 + 1], worldPos[j3 + 2]);
          if (normAttr) {
            nVec.fromBufferAttribute(normAttr, j).applyMatrix3(nm).normalize();
            b.n.push(nVec.x, nVec.y, nVec.z);
          } else {
            b.n.push(0, 1, 0);
          }
          if (uvAttr) {
            b.t.push(uvAttr.getX(j), uvAttr.getY(j));
          } else {
            b.t.push(0, 0);
          }
        }
      }
    }

    if (g !== rawGeo) g.dispose();
  });

  // Dispose original raw OBJ geometries immediately to free RAM/VRAM
  for (const m of oldMeshes) m.removeFromParent();
  for (const g of oldGeos) disposeGeometrySafe(g);

  const result = new THREE.Group();
  result.name = 'merged-house';

  for (const b of buckets.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.t, 2));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, b.material);
    result.add(mesh);
  }

  return result;
}

// Fix missing textures, overly dark OBJ defaults, and calibrate PBR roughness/metalness
const PBR_RULES: Array<[RegExp, number, number]> = [
  [/mirror/i, 0.03, 0.92],
  [/metal|hotte|inox|chrome/i, 0.24, 0.78],
  [/carrelage|stone|paves/i, 0.22, 0.0],
  [/parquet/i, 0.34, 0.0],
  [/noir_001|cuir|porte/i, 0.38, 0.0],
  [/verre|glass|vitre/i, 0.05, 0.05],
  [/gazon|buisson|feuille|thuya|palmier/i, 0.85, 0.0],
  [/enduit|papier_peint|moquette/i, 0.88, 0.0],
];

export function calibrateModernHouseMaterials(root: THREE.Object3D, maxAniso: number): void {
  const done = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (done.has(m)) continue;
      done.add(m);

      const std = m as THREE.MeshStandardMaterial;
      if (/bois_blanc2/i.test(m.name)) {
        std.map = null;
        std.color?.set(0xd9d2c4);
      } else if (std.color && !std.map && std.color.getHex() === 0) {
        std.color.set(
          /Wall_Entity/.test(m.name)
            ? 0xd8d2c8
            : /Room_Entity/.test(m.name)
              ? 0x8b7b6b
              : 0x4a4a52,
        );
      }

      // Ensure textures have proper sRGB color space & anisotropic filtering for grazing angles
      if (std.map) {
        std.map.colorSpace = THREE.SRGBColorSpace;
        std.map.anisotropy = Math.min(8, maxAniso);
        // Improve foliage cutout rendering without expensive alpha sorting artifacts
        if (/feuille|plante|palmier|pois_jet/i.test(m.name)) {
          std.alphaTest = 0.4;
          std.side = THREE.DoubleSide;
          std.transparent = false;
        }
      }

      if (std.emissive && std.color && !/eau_piscine/i.test(m.name)) {
        std.emissive.copy(std.color).multiplyScalar(0.14);
        std.emissiveMap = std.map || null;
      }

      if (std.isMeshStandardMaterial && !/eau_piscine/i.test(m.name)) {
        const rule = PBR_RULES.find(([re]) => re.test(m.name));
        if (rule) {
          std.roughness = rule[1];
          std.metalness = rule[2];
        }
      }
    }
  });
}

// Separate hinged door leaves embedded inside the house geometry
export function extractModelDoors(
  root: THREE.Object3D,
  scene: THREE.Scene,
  list: DoorDef[] | undefined,
  solids: THREE.Mesh[],
  doors: Record<string, DoorHandle>,
): void {
  if (!list || !list.length) return;
  const v = new THREE.Vector3();
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });

  const pivots = list.map(([x0, x1, y0, y1, z0, z1, dir, pola], i) => {
    const g = new THREE.Group();
    const alongX = x1 - x0 > z1 - z0;
    g.position.set(alongX ? x0 : (x0 + x1) / 2, y0, alongX ? (z0 + z1) / 2 : z0);
    scene.add(g);
    doors[`m${i}`] = {
      g,
      dir,
      box: new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)),
      c: new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
      t: 0,
    };
    const mx = alongX ? 0.02 : 0.08;
    const mz = alongX ? 0.08 : 0.02;
    return {
      g,
      pola,
      min: new THREE.Vector3(x0 - mx, y0 - 0.02, z0 - mz),
      max: new THREE.Vector3(x1 + mx, y1 + 0.02, z1 + mz),
    };
  });

  const testBox = new THREE.Box3();
  for (const o of meshes) {
    const geo = o.geometry;
    const at = geo.attributes.position;
    if (!at) continue;
    const count = geo.index ? geo.index.count : at.count;
    const ix = geo.index ? geo.index.array : null;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const groups = geo.groups.length
      ? geo.groups
      : [{ start: 0, count, materialIndex: 0 }];

    const keep: number[] = [];
    const kept: Array<[number, number, number]> = [];
    const moved = new Map<string, number[]>();

    for (const gr of groups) {
      const from = keep.length;
      const mi = gr.materialIndex ?? 0;
      const matName = mats[mi]?.name || '';
      const limit = Math.min(gr.start + gr.count, count);

      for (let i = gr.start; i + 2 < limit; i += 3) {
        const a = ix ? Number(ix[i]) : i;
        const b = ix ? Number(ix[i + 1]) : i + 1;
        const c = ix ? Number(ix[i + 2]) : i + 2;

        const dIdx = pivots.findIndex((p) => {
          if (p.pola && !p.pola.test(matName)) return false;
          testBox.min.copy(p.min);
          testBox.max.copy(p.max);
          return (
            testBox.containsPoint(v.fromBufferAttribute(at, a).applyMatrix4(o.matrixWorld)) &&
            testBox.containsPoint(v.fromBufferAttribute(at, b).applyMatrix4(o.matrixWorld)) &&
            testBox.containsPoint(v.fromBufferAttribute(at, c).applyMatrix4(o.matrixWorld))
          );
        });

        if (dIdx < 0) {
          keep.push(a, b, c);
        } else {
          const key = `${dIdx}:${mi}`;
          let arr = moved.get(key);
          if (!arr) {
            arr = [];
            moved.set(key, arr);
          }
          arr.push(a, b, c);
        }
      }
      kept.push([from, keep.length - from, mi]);
    }

    if (!moved.size) continue;

    for (const [key, ids] of moved) {
      const [dIdx, mi] = key.split(':').map(Number);
      const doorGeo = new THREE.BufferGeometry();
      for (const attrName in geo.attributes) {
        doorGeo.setAttribute(attrName, geo.attributes[attrName]);
      }
      doorGeo.setIndex(ids);
      const dm = new THREE.Mesh(doorGeo, mats[mi]);
      dm.applyMatrix4(o.matrixWorld);
      dm.castShadow = true;
      dm.receiveShadow = true;
      dm.frustumCulled = false;
      (doorGeo as THREE.BufferGeometry & { computeBoundsTree?: () => void }).computeBoundsTree?.();
      scene.add(dm);
      pivots[dIdx].g.attach(dm);
      solids.push(dm);
    }

    geo.setIndex(keep);
    geo.clearGroups();
    if (Array.isArray(o.material)) {
      for (const [start, len, mi] of kept) {
        geo.addGroup(start, len, mi);
      }
    }
    const bvhGeo = geo as THREE.BufferGeometry & {
      disposeBoundsTree?: () => void;
      computeBoundsTree?: () => void;
    };
    bvhGeo.disposeBoundsTree?.();
    bvhGeo.computeBoundsTree?.();
  }
}

const sharedCustomDoorGeo = new THREE.BoxGeometry(0.9, 2.05, 0.05);
const sharedCustomDoorMat = new THREE.MeshStandardMaterial({ color: 0x8a5a3b, roughness: 0.72, metalness: 0.05 });

export function syncPlacedDoors(
  spots: SpotsMap,
  scene: THREE.Scene,
  solids: THREE.Mesh[],
  doors: Record<string, DoorHandle>,
): void {
  for (const [k, v] of Object.entries(spots)) {
    if (!k.startsWith('pintu') || doors[k] || !v) continue;
    const spot = v as DoorSpot;
    if (!spot.p || typeof spot.yaw !== 'number') continue;

    const g = new THREE.Group();
    g.position.fromArray(spot.p);
    g.rotation.y = spot.yaw;

    const hinge = new THREE.Group();
    hinge.position.x = -0.45;
    g.add(hinge);

    const m = new THREE.Mesh(sharedCustomDoorGeo, sharedCustomDoorMat);
    m.position.set(0.45, 1.025, 0);
    m.castShadow = true;
    m.receiveShadow = true;
    (sharedCustomDoorGeo as THREE.BufferGeometry & { computeBoundsTree?: () => void; boundsTree?: unknown }).boundsTree ||
      (sharedCustomDoorGeo as THREE.BufferGeometry & { computeBoundsTree?: () => void }).computeBoundsTree?.();
    hinge.add(m);

    scene.add(g);
    solids.push(m);
    doors[k] = {
      g: hinge,
      c: new THREE.Vector3(...spot.p).add(new THREE.Vector3(0, 1, 0)),
      t: 0,
    };
  }
}
