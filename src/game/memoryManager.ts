// Automatic GPU & JS memory manager to prevent leaks across scenes, peers, TV, and props
import * as THREE from 'three';

type Disposable = { dispose: () => void };

export function disposeGeometrySafe(geo: THREE.BufferGeometry | null | undefined): void {
  if (!geo) return;
  const g = geo as THREE.BufferGeometry & { disposeBoundsTree?: () => void };
  if (g.boundsTree && typeof g.disposeBoundsTree === 'function') {
    g.disposeBoundsTree();
  }
  g.dispose();
}

export function disposeMaterialSafe(mat: THREE.Material | THREE.Material[] | null | undefined): void {
  if (!mat) return;
  const list = Array.isArray(mat) ? mat : [mat];
  const texKeys = [
    'map',
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'emissiveMap',
    'bumpMap',
    'aoMap',
    'alphaMap',
    'envMap',
    'lightMap',
    'specularMap',
  ] as const;

  for (const m of list) {
    const rec = m as unknown as Record<string, unknown>;
    for (const k of texKeys) {
      const val = rec[k];
      if (val && val instanceof THREE.Texture) {
        val.dispose();
      }
    }
    m.dispose();
  }
}

export function disposeObjectTree(root: THREE.Object3D | null | undefined, disposeTextures = true): void {
  if (!root) return;
  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenMat = new Set<THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !seenGeo.has(mesh.geometry)) {
      seenGeo.add(mesh.geometry);
      disposeGeometrySafe(mesh.geometry);
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!seenMat.has(m)) {
          seenMat.add(m);
          if (disposeTextures) {
            disposeMaterialSafe(m);
          } else {
            m.dispose();
          }
        }
      }
    }
  });
  root.removeFromParent();
}

export class MemoryManager {
  private disposables = new Set<Disposable>();
  private cleanups = new Set<() => void>();
  private timers = new Set<number>();
  private intervals = new Set<number>();
  private sweepAccum = 0;
  private peakGeos = 0;
  private peakTex = 0;

  track<T extends Disposable>(resource: T): T {
    this.disposables.add(resource);
    return resource;
  }

  release(resource: Disposable | null | undefined): void {
    if (!resource) return;
    if (this.disposables.has(resource)) {
      this.disposables.delete(resource);
    }
    try {
      resource.dispose();
    } catch {
      // ignore double dispose
    }
  }

  onCleanup(fn: () => void): () => void {
    this.cleanups.add(fn);
    return () => this.cleanups.delete(fn);
  }

  addListener<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    listener: (ev: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean,
  ): void;
  addListener<K extends keyof DocumentEventMap>(
    target: Document,
    type: K,
    listener: (ev: DocumentEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean,
  ): void;
  addListener(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): void {
    target.addEventListener(type, listener, options);
    this.cleanups.add(() => target.removeEventListener(type, listener, options));
  }

  setTimeout(fn: () => void, ms: number): number {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
    return id;
  }

  clearTimeout(id: number | undefined): void {
    if (id === undefined) return;
    window.clearTimeout(id);
    this.timers.delete(id);
  }

  setInterval(fn: () => void, ms: number): number {
    const id = window.setInterval(fn, ms);
    this.intervals.add(id);
    return id;
  }

  clearInterval(id: number | undefined): void {
    if (id === undefined) return;
    window.clearInterval(id);
    this.intervals.delete(id);
  }

  // Called once per frame; sweeps caches gently every 30s if memory grows
  tick(dt: number, renderer: THREE.WebGLRenderer): { geometries: number; textures: number; calls: number } {
    const info = renderer.info;
    this.peakGeos = Math.max(this.peakGeos, info.memory.geometries);
    this.peakTex = Math.max(this.peakTex, info.memory.textures);

    this.sweepAccum += dt;
    if (this.sweepAccum >= 30) {
      this.sweepAccum = 0;
      this.sweepIdleCaches(renderer);
    }

    return {
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      calls: info.render.calls,
    };
  }

  sweepIdleCaches(renderer?: THREE.WebGLRenderer): void {
    // Clear Three.js file cache so parsed raw ArrayBuffers aren't pinned indefinitely
    THREE.Cache.clear();
    if (renderer) {
      // Softly trim render list cache references without interrupting active frames
      renderer.renderLists.dispose();
    }
  }

  disposeAll(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();

    for (const id of this.intervals) window.clearInterval(id);
    this.intervals.clear();

    for (const fn of this.cleanups) {
      try {
        fn();
      } catch {
        // continue sweeping all cleanups
      }
    }
    this.cleanups.clear();

    for (const res of this.disposables) {
      try {
        res.dispose();
      } catch {
        // continue sweeping all resources
      }
    }
    this.disposables.clear();
    THREE.Cache.clear();
  }
}
