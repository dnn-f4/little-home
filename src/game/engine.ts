// Main decoupled Three.js + CSS3D + Real WebSocket Multiplayer Engine for Rumah Kita
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { CSS3DRenderer, CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

import {
  cleanNick,
  computeTvVolume,
  createQualityScaler,
  damp,
  dampAngle,
  extractYouTubeId,
  normalizeRoomCode,
  stepQualityScaler,
  wrapAngle,
} from './logic';
import { PRESET, PREVIEW_SHOTS, type BedPreset, type SeatTuple } from './presets';
import { MemoryManager, disposeGeometrySafe, disposeMaterialSafe } from './memoryManager';
import { applyArchitecturalShader, createVolumetricPipeline } from './shaders';
import { createTimeSystem } from './timeSystem';
import {
  calibrateModernHouseMaterials,
  extractModelDoors,
  mergeAndOptimizeMap,
  syncPlacedDoors,
  type DoorHandle,
} from './mapOptimizer';
import {
  animateAvatar,
  clearAnimationCache,
  disposeAvatar,
  followKissPartner,
  getRawBone,
  loadVrmAvatar,
  setAvatarState,
  updateAvatarNameTag,
  type AvatarActor,
} from './avatarSystem';
import { createKitchenSystem } from './kitchenSystem';
import { COOK_CONTROL } from './cookingMinigame';
import { connectMultiplayer, type NetClient } from './netClient';
import type {
  ActKind,
  AvatarState,
  CookState,
  Gender,
  HudSnapshot,
  IntimateKind,
  MemoryItem,
  NetMessage,
  QualityPreset,
  SpotsMap,
  TimePreset,
  TvState,
  UnoView,
} from './types';

// Attach BVH extensions safely once
const geoProto = THREE.BufferGeometry.prototype as THREE.BufferGeometry & {
  computeBoundsTree?: typeof computeBoundsTree;
  disposeBoundsTree?: typeof disposeBoundsTree;
};
if (!geoProto.computeBoundsTree) {
  geoProto.computeBoundsTree = computeBoundsTree;
  geoProto.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement,
        cfg: {
          width: number;
          height: number;
          playerVars?: Record<string, string | number>;
          events?: { onReady?: () => void };
        },
      ) => {
        loadVideoById?: (id: string, sec: number) => void;
        pauseVideo?: () => void;
        getCurrentTime?: () => number;
        setVolume?: (v: number) => void;
        destroy?: () => void;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

type AimResult =
  | { kind: 'peer'; label: string }
  | { kind: 'tv'; label: string }
  | { kind: 'door'; label: string; id: string }
  | { kind: 'bed'; label: string; bed: BedPreset; head: [number, number] }
  | { kind: 'seat'; label: string; seat: SeatTuple }
  | { kind: 'kitchen'; label: string };

interface PieAction {
  icon: string;
  label: string;
  run: () => void;
}

const KISS_DURATION = 7.07;

const detectSoftwareGl = (): boolean => {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const name = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(name);
  } catch {
    return true;
  }
};

export interface GameEngine {
  joinRoom: (params: { nick: string; gender: Gender; roomCode: string }) => void;
  leaveRoom: () => void;
  setTimePreset: (preset: TimePreset) => void;
  setQualityPreset: (preset: QualityPreset) => void;
  openShot: () => void;
  openAlbum: () => void;
  openSetup: () => void;
  closePanel: () => void;
  pickPie: (idx: number) => void;
  closePie: () => void;
  answerAsk: (ok: boolean) => void;
  saveSpot: (kind: 'tv' | 'pintu', tvWidth: number) => void;
  resetSpots: () => void;
  searchOrPlayYouTube: (query: string) => Promise<{ error?: string; items?: Array<{ id: string; t: string }> }>;
  playYouTubeId: (id: string) => void;
  toggleYouTubePause: () => void;
  unoPlay: (idx: number, color: string) => void;
  unoDraw: () => void;
  unoNew: () => void;
  cookKeepAlive: () => void;
  cookComplete: (stars: number) => void;
  saveNote: (text: string) => void;
  deleteMemory: (id: number) => void;
  requestLock: () => void;
  dispose: () => void;
}

export function createGameEngine(opts: {
  glMount: HTMLElement;
  cssMount: HTMLElement;
  onSnapshot: (snap: HudSnapshot) => void;
}): GameEngine {
  const { glMount, cssMount, onSnapshot } = opts;
  const mem = new MemoryManager();
  const isSoftwareGl = detectSoftwareGl();

  // Scene & cameras
  const scene = new THREE.Scene();
  const cssScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight), 0.06, 260);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    alpha: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.dataset.testid = 'game-canvas';

  const cssRenderer = new CSS3DRenderer();
  cssRenderer.domElement.style.width = '100%';
  cssRenderer.domElement.style.height = '100%';

  glMount.replaceChildren(renderer.domElement);
  cssMount.replaceChildren(cssRenderer.domElement);

  // Studio warm/cool lighting rig (1 shadow-casting directional sun + cool/warm Hemisphere fill)
  const hemi = new THREE.HemisphereLight(0xdceaff, 0x6e5c4a, 1.1);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffe0b2, 2.5);
  sun.castShadow = !isSoftwareGl;
  sun.shadow.mapSize.set(isSoftwareGl ? 512 : 2048, isSoftwareGl ? 512 : 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  sun.shadow.autoUpdate = true;
  scene.add(sun, sun.target);

  const uTime = { value: 0 };
  let engineReady = false;
  const timeSys = createTimeSystem(scene, renderer, sun, hemi, uTime, () => {
    if (engineReady) emitHud();
  });
  const postPipeline = createVolumetricPipeline(renderer, scene, camera, sun, isSoftwareGl);

  let qualityPreset: QualityPreset = isSoftwareGl ? 'eco' : 'auto';
  const scaler = createQualityScaler(isSoftwareGl ? 2 : 0);
  const currentTier = () =>
    qualityPreset === 'high' ? 0 : qualityPreset === 'balanced' ? 1 : qualityPreset === 'eco' ? 2 : scaler.tier;

  const getTargetDpr = () => {
    if (isSoftwareGl) return 1;
    const t = currentTier();
    if (t === 0) return Math.min(window.devicePixelRatio || 1, 1.5);
    if (t === 1) return Math.min(window.devicePixelRatio || 1, 1.15);
    return 0.85;
  };

  const applyQualitySettings = () => {
    const t = currentTier();
    const dpr = getTargetDpr();
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    cssRenderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();

    if (!isSoftwareGl) {
      const wantShadow = t < 2;
      renderer.shadowMap.enabled = wantShadow;
      const desiredSize = t === 0 ? 2048 : 1024;
      if (sun.shadow.mapSize.x !== desiredSize) {
        sun.shadow.mapSize.set(desiredSize, desiredSize);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      sun.shadow.needsUpdate = true;
    }
    postPipeline.setActive(!isSoftwareGl && t < 2);
    postPipeline.resize(window.innerWidth, window.innerHeight, dpr);
  };
  applyQualitySettings();
  mem.addListener(window, 'resize', applyQualitySettings);

  // State
  let screen: 'title' | 'loading' | 'playing' = 'title';
  let loadText = 'Menyiapkan rumah…';
  let mapReady = false;
  let mapLoadingPromise: Promise<void> | null = null;
  let curMap = 'Modern';
  let houseGroup: THREE.Group | null = null;
  let solids: THREE.Mesh[] = [];
  let doors: Record<string, DoorHandle> = {};
  let doorState: Record<string, boolean> = {};
  let spots: SpotsMap = {};
  let tvObj: CSS3DObject | null = null;
  let tvHole: THREE.Mesh | null = null;
  let tvBody: THREE.Mesh | null = null;
  let tvPlayer: ReturnType<typeof createYtPlayer> | null = null;
  let tvState: TvState | null = null;
  let tvVolTimer = 0;
  let tvVol = 100;

  let net: NetClient | null = null;
  let roomCode = '';
  let myId = 0;
  let myNick = '';
  let myGender: Gender = 'female';
  let connected = false;
  let reconnecting = false;
  let rttMs: number | null = null;

  let me: AvatarActor | null = null;
  let peer: AvatarActor | null = null;
  let peerLoading = false;
  let peerTargetPos = new THREE.Vector3();
  let peerTargetYaw = 0;
  let peerConnected = false;

  const spawn = new THREE.Vector3(3, 0.3, -3);
  const pos = new THREE.Vector3(3, 0.3, -3);
  const backPos = new THREE.Vector3(3, 0.3, -3);
  let state: AvatarState = 'walk';
  let role: 'tv' | 'card' | 'work' | null | undefined = null;
  let seatYaw = 0;
  let lookBaseYaw = 0;
  let yaw = 0;
  let pitch = 0;
  let vy = 0;
  let workSince = 0;
  let cuddle = false;
  let cine: { t: number; sec: number; c: THREE.Vector3 } | null = null;
  let pendingAsk: IntimateKind | null = null;
  let lastUno: UnoView | null = null;
  let lastCook: CookState | null = null;
  let memories: MemoryItem[] = [];
  let pieItems: PieAction[] | null = null;
  let pieTitle = '';
  let activePanel: HudSnapshot['panel'] = null;
  let currentHint: { icon: string; label: string } | null = null;
  let toastState: HudSnapshot['toast'] = null;
  let toastSeq = 0;
  let toastTimer: number | undefined;
  let shotT = 0;
  let sendPoseAccum = 0;
  let hintTimer = 0;
  let hudTimer = 0;
  let fpsSmooth = 60;
  let lastRenderStats = { geometries: 0, textures: 0, calls: 0 };
  let isDisposed = false;

  const keys = new Set<string>();
  const raycaster = new THREE.Raycaster();
  (raycaster as THREE.Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;

  // Scratch vectors (zero GC in loop)
  const _v0 = new THREE.Vector3();
  const _v1 = new THREE.Vector3();
  const _v2 = new THREE.Vector3();
  const _v3 = new THREE.Vector3();
  const _down = new THREE.Vector3(0, -1, 0);
  const _ray = new THREE.Ray();
  const _prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const hit = (origin: THREE.Vector3, dir: THREE.Vector3, far: number) => {
    if (!solids.length) return undefined;
    raycaster.set(origin, dir);
    raycaster.far = far;
    return raycaster.intersectObjects(solids, false)[0];
  };

  const groundY = (p: THREE.Vector3): number | undefined => {
    _v3.set(p.x, p.y + 0.65, p.z);
    return hit(_v3, _down, 30)?.point.y;
  };

  const kitchenSys = createKitchenSystem({
    scene,
    hit,
    getRawBone: (a, n) => getRawBone(a as AvatarActor, n),
    getStep: () => Math.min(lastCook?.i ?? 0, 4),
  });

  const send = (m: NetMessage) => net?.send(m);

  const showToast = (text: string, ms = 3500, askKind?: IntimateKind) => {
    toastSeq += 1;
    toastState = { id: toastSeq, text, persistent: ms === 0, askKind };
    mem.clearTimeout(toastTimer);
    if (ms > 0) {
      toastTimer = mem.setTimeout(() => {
        toastState = null;
        emitHud();
      }, ms);
    }
    emitHud();
  };

  const clearToast = () => {
    mem.clearTimeout(toastTimer);
    toastState = null;
  };

  const isInBedWithPartner = () =>
    state === 'sleep' &&
    peer?.state === 'sleep' &&
    Boolean(peer.target) &&
    Math.hypot((peer.target?.x || 0) - pos.x, (peer.target?.z || 0) - pos.z) < 1.65 &&
    Math.abs((peer.target?.y || 0) - pos.y) < 0.65;

  const nearPartnerInBed = (p: THREE.Vector3, other?: THREE.Vector3 | null) =>
    cuddle && other && isInBedWithPartner() ? _v1.copy(p).lerp(other, 0.32) : _v1.copy(p);

  const emitHud = () => {
    if (isDisposed) return;
    document.body.dataset.state = screen;
    onSnapshot({
      screen,
      loadText,
      roomCode,
      myId,
      partnerConnected: peerConnected,
      partnerName: peer?.nick || 'Pasanganmu',
      rttMs,
      connected,
      reconnecting,
      timePreset: timeSys.getPreset(),
      activeTimeName: timeSys.getActiveName(),
      qualityPreset,
      activeQualityTier: currentTier(),
      isSoftwareGl,
      workSeconds: state === 'work' ? Math.max(0, Math.floor((Date.now() - workSince) / 1000)) : null,
      state,
      hint: pieItems || activePanel || cine ? null : currentHint,
      inBedWithPartner: isInBedWithPartner(),
      toast: toastState,
      pie: pieItems ? { title: pieTitle, items: pieItems.map(({ icon, label }) => ({ icon, label })) } : null,
      panel: activePanel,
      fps: Math.round(fpsSmooth),
      memGeos: lastRenderStats.geometries,
      memTex: lastRenderStats.textures,
      drawCalls: lastRenderStats.calls,
    });
  };
  engineReady = true;

  const requestLock = () => {
    if (screen !== 'playing' || pieItems || activePanel || isSoftwareGl) return;
    try {
      cssMount.requestPointerLock?.();
    } catch {
      // ignore pointer lock denial
    }
  };

  const unlockPointer = () => {
    keys.clear();
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  };

  const doAct = (n: ActKind, sec: number) => {
    if (!me) return;
    me.act = n;
    me.actEnd = performance.now() + sec * 1000;
  };

  // Load Modern House once & optimize it cleanly
  const ensureMapLoaded = async (): Promise<void> => {
    if (mapReady) return;
    if (mapLoadingPromise) return mapLoadingPromise;

    mapLoadingPromise = (async () => {
      loadText = 'Memuat rumah modern…';
      emitHud();
      const base = '/assets/home/modern-house/source/';
      const mtl = await new MTLLoader().setPath(base).loadAsync('export.mtl');
      mtl.preload();
      const rawRoot = await new OBJLoader().setMaterials(mtl).setPath(base).loadAsync('export.obj');
      if (isDisposed) return;

      const box = new THREE.Box3().setFromObject(rawRoot);
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.z);
      if (maxDim > 150) rawRoot.scale.setScalar(maxDim > 1500 ? 0.001 : 0.01);
      else if (maxDim < 5) rawRoot.scale.setScalar(10 / Math.max(0.01, maxDim));
      rawRoot.updateMatrixWorld(true);

      const merged = mergeAndOptimizeMap(rawRoot);
      calibrateModernHouseMaterials(merged, renderer.capabilities.getMaxAnisotropy());
      applyArchitecturalShader(merged, uTime);

      solids = [];
      merged.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const mostlyClear = mats.every((mat) => mat.transparent && mat.opacity < 0.5);
        m.castShadow = !mostlyClear;
        m.receiveShadow = true;
        (m.geometry as THREE.BufferGeometry & { computeBoundsTree?: () => void }).computeBoundsTree?.();
        solids.push(m);
      });

      houseGroup = merged;
      scene.add(merged);

      doors = {};
      extractModelDoors(merged, scene, PRESET.Modern.doors, solids, doors);
      syncPlacedDoors(spots, scene, solids, doors);

      const finalBox = new THREE.Box3().setFromObject(merged);
      const center = finalBox.getCenter(new THREE.Vector3());
      sun.target.position.copy(center);
      timeSys.bakeEnvironmentOnce();
      timeSys.apply();

      spawn.fromArray(PRESET.Modern.spawn);
      const gy = groundY(spawn);
      if (gy !== undefined) spawn.y = gy;
      pos.copy(spawn);

      // Clear raw file buffers after load
      mem.sweepIdleCaches();

      mapReady = true;
      loadText = '';
      emitHud();
    })().catch((err) => {
      mapLoadingPromise = null;
      throw err;
    });

    return mapLoadingPromise;
  };

  // Start loading the house immediately for live preview backdrop
  ensureMapLoaded().catch((err) => {
    console.error('House preview load failed:', err);
    loadText = 'Gagal memuat rumah. Muat ulang halaman.';
    emitHud();
  });

  // Helper to construct YouTube Player cleanly
  const createYtPlayer = (el: HTMLElement) =>
    new window.YT!.Player(el, {
      width: 960,
      height: 540,
      playerVars: { playsinline: 1, origin: window.location.origin },
      events: { onReady: () => syncTvPlayback() },
    });

  const destroyTV = () => {
    if (tvPlayer?.destroy) {
      try {
        tvPlayer.destroy();
      } catch {
        // ignore
      }
    }
    tvPlayer = null;
    if (tvObj) {
      cssScene.remove(tvObj);
      tvObj = null;
    }
    if (tvHole) {
      scene.remove(tvHole);
      disposeGeometrySafe(tvHole.geometry);
      disposeMaterialSafe(tvHole.material);
      tvHole = null;
    }
    if (tvBody) {
      scene.remove(tvBody);
      disposeGeometrySafe(tvBody.geometry);
      disposeMaterialSafe(tvBody.material);
      tvBody = null;
    }
  };

  const syncTvPlayback = () => {
    if (!tvState || !tvPlayer?.loadVideoById) return;
    const seekSec = tvState.play ? Math.max(0, (Date.now() - tvState.at) / 1000) : tvState.s;
    tvPlayer.loadVideoById(tvState.v, seekSec);
    if (!tvState.play) {
      mem.setTimeout(() => tvPlayer?.pauseVideo?.(), 600);
    }
  };

  const buildTV = () => {
    const s = spots.tv;
    if (!s) return;
    destroyTV();

    const wrap = document.createElement('div');
    const inner = document.createElement('div');
    wrap.style.cssText = 'width:960px;height:540px;background:#000';
    wrap.appendChild(inner);

    tvObj = new CSS3DObject(wrap);
    tvObj.position.fromArray(s.p);
    tvObj.lookAt(s.p[0] + s.n[0], s.p[1] + s.n[1], s.p[2] + s.n[2]);
    tvObj.scale.setScalar(s.w / 960);
    cssScene.add(tvObj);

    tvHole = new THREE.Mesh(
      new THREE.PlaneGeometry(s.w, (s.w * 9) / 16),
      new THREE.MeshBasicMaterial({ color: 0, opacity: 0, blending: THREE.NoBlending, side: THREE.DoubleSide }),
    );
    tvHole.position.copy(tvObj.position);
    tvHole.quaternion.copy(tvObj.quaternion);
    scene.add(tvHole);
    tvObj.visible = tvHole.visible = Boolean(tvState);

    const nVec = new THREE.Vector3(...s.n).normalize();
    tvBody = new THREE.Mesh(
      new THREE.BoxGeometry(s.w + 0.05, (s.w * 9) / 16 + 0.05, 0.018),
      new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.25, metalness: 0.4 }),
    );
    tvBody.position.fromArray(s.p).addScaledVector(nVec, -0.012);
    tvBody.quaternion.copy(tvObj.quaternion);
    scene.add(tvBody);

    const bootPlayer = () => {
      if (isDisposed || !wrap.isConnected || !window.YT?.Player) return;
      tvPlayer = createYtPlayer(inner);
    };
    const waitConnected = () => {
      if (isDisposed) return;
      if (wrap.isConnected) bootPlayer();
      else requestAnimationFrame(waitConnected);
    };

    if (window.YT?.Player) {
      waitConnected();
    } else {
      window.onYouTubeIframeAPIReady = waitConnected;
      if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const sc = document.createElement('script');
        sc.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(sc);
      }
    }
  };

  // Interactions & camera
  const startCine = (sec: number, center: THREE.Vector3) => {
    cine = { t: 0, sec, c: center.clone() };
    document.body.classList.add('cine');
    emitHud();
  };

  const endCine = () => {
    cine = null;
    document.body.classList.remove('cine');
    emitHud();
  };

  const sitAt = (p: SeatTuple) => {
    if (state === 'walk') backPos.copy(pos);
    yaw = seatYaw = lookBaseYaw = p[3];
    pitch = 0;
    pos.set(p[0], p[1], p[2]);
    role = p[4];
    state = role === 'work' ? 'work' : 'sit';
    workSince = Date.now();
    if (me) {
      me.work = state === 'work';
      setAvatarState(me, state);
    }
    emitHud();
  };

  const faceSide = (h: THREE.Vector3, f: number) => {
    let best = PRESET.Modern.beds[0];
    let bestD = Infinity;
    for (const bed of PRESET.Modern.beds) {
      for (const [x, z] of bed.heads) {
        const d = Math.hypot(x - h.x, z - h.z);
        if (d < bestD) {
          bestD = d;
          best = bed;
        }
      }
    }
    const cx = best.heads.reduce((acc, pt) => acc + pt[0], 0) / best.heads.length;
    const cz = best.heads.reduce((acc, pt) => acc + pt[1], 0) / best.heads.length;
    return (cx - h.x) * Math.cos(f) - (cz - h.z) * Math.sin(f) >= 0 ? 1 : -1;
  };

  const placeOnBed = (a: AvatarActor, headPt: THREE.Vector3, f: number) => {
    a.mirror = a.lieAt[0].face !== faceSide(headPt, f);
    const metrics = a.lieAt[a.mirror ? 1 : 0];
    const t = f - metrics.ang;
    const c = Math.cos(t);
    const sn = Math.sin(t);
    const fx = -Math.sin(f);
    const fz = -Math.cos(f);
    const pillowY = groundY(headPt) ?? headPt.y;
    _v2.set(headPt.x + fx * 0.75, headPt.y, headPt.z + fz * 0.75);
    const surfY = groundY(_v2) ?? pillowY - 0.15;
    const y = surfY + 0.11 - metrics.hipY;
    const lift = THREE.MathUtils.clamp(pillowY + 0.07 - (y + metrics.headY), 0, 0.12);
    a.root.position.set(headPt.x - (metrics.x * c + metrics.z * sn), y + lift, headPt.z - (-metrics.x * sn + metrics.z * c));
    a.root.rotation.set(0, t, 0);
  };

  const lieAt = (bed: BedPreset, head: [number, number]) => {
    if (state === 'walk') backPos.copy(pos);
    seatYaw = bed.yaw;
    pitch = -0.15;
    pos.set(head[0], bed.y + 0.7, head[1]);
    yaw = lookBaseYaw = seatYaw - faceSide(pos, seatYaw) * 1.2;
    const gy = groundY(pos);
    if (gy !== undefined) pos.y = gy;
    state = 'sleep';
    if (me) setAvatarState(me, 'sleep');
    startCine(6, pos);
  };

  const standUp = () => {
    cuddle = false;
    activePanel = null;
    pieItems = null;
    state = 'walk';
    role = null;
    if (me) {
      me.work = false;
      setAvatarState(me, 'walk');
    }
    endCine();
    pos.copy(backPos);
    vy = 0;
    pitch = 0;
    requestLock();
    emitHud();
  };

  const openPie = (title: string, items: PieAction[]) => {
    unlockPointer();
    pieTitle = title;
    pieItems = items;
    emitHud();
  };

  const closePie = (relock = true) => {
    if (!pieItems) return;
    pieItems = null;
    emitHud();
    if (relock) requestLock();
  };

  const openPanel = (panel: HudSnapshot['panel']) => {
    closePie(false);
    unlockPointer();
    activePanel = panel;
    emitHud();
  };

  const closePanel = () => {
    activePanel = null;
    emitHud();
    requestLock();
  };

  const isSpotTaken = (x: number, z: number) =>
    Boolean(peer && peer.state !== 'walk' && peer.target && Math.hypot(peer.target.x - x, peer.target.z - z) < 0.36);

  const doorNear = (): string | undefined => {
    let bestId: string | undefined;
    let bestD = 1.3;
    for (const id in doors) {
      const c = doors[id].c;
      const d = Math.hypot(c.x - pos.x, c.z - pos.z);
      if (d < bestD && Math.abs(c.y - pos.y - 1) < 1.2) {
        bestD = d;
        bestId = id;
      }
    }
    return bestId;
  };

  const aimAt = (): AimResult | null => {
    if (state === 'hug' || state === 'kiss' || state === 'kissed') return null;
    camera.getWorldDirection(_v0);
    const origin = camera.position;
    const h = hit(origin, _v0, 8);
    const hd = h ? h.distance : 99;

    if (peer?.root) {
      for (const boneName of ['head', 'chest', 'hips'] as const) {
        const bone = getRawBone(peer, boneName);
        if (!bone) continue;
        bone.getWorldPosition(_v1);
        const proj = _v2.copy(_v1).sub(origin).dot(_v0);
        if (proj > 0 && proj < 3.2 && proj < hd + 0.35) {
          _v2.copy(origin).addScaledVector(_v0, proj);
          if (_v1.distanceTo(_v2) < 0.34) {
            return { kind: 'peer', label: peer.nick || 'Pasanganmu' };
          }
        }
      }
    }

    const tv = spots.tv;
    if (tv) {
      const n = _v1.fromArray(tv.n);
      const c = _v2.fromArray(tv.p);
      const den = _v0.dot(n);
      if (den < -1e-4) {
        const t = c.sub(origin).dot(n) / den;
        if (t > 0 && t < 8 && t < hd + 0.2) {
          const q = _v2.copy(origin).addScaledVector(_v0, t).sub(_v3.fromArray(tv.p));
          if (Math.abs(q.y) < (tv.w * 9) / 32 && Math.abs(q.x * n.z - q.z * n.x) < tv.w / 2) {
            return { kind: 'tv', label: 'TV' };
          }
        }
      }
    }

    if (state !== 'walk') return null;

    _ray.set(origin, _v0);
    for (const id in doors) {
      const b = doors[id].box;
      if (b && _ray.intersectBox(b, _v1)) {
        if (_v1.distanceTo(origin) < 3.2 && _v1.distanceTo(origin) < hd + 0.3) {
          return { kind: 'door', label: doorState[id] ? 'Tutup pintu' : 'Buka pintu', id };
        }
      }
    }

    if (!h || Math.hypot(h.point.x - pos.x, h.point.z - pos.z) > 2.8) {
      const near = doorNear();
      return near ? { kind: 'door', label: doorState[near] ? 'Tutup pintu' : 'Buka pintu', id: near } : null;
    }

    const pt = h.point;
    for (const id in doors) {
      let node: THREE.Object3D | null = h.object;
      while (node && node !== doors[id].g) node = node.parent;
      if (node) return { kind: 'door', label: doorState[id] ? 'Tutup pintu' : 'Buka pintu', id };
    }

    const inBox = (z: { box: [number, number, number, number]; y: number }, m: number, lo: number, hi: number) =>
      pt.x > z.box[0] - m && pt.x < z.box[1] + m && pt.z > z.box[2] - m && pt.z < z.box[3] + m && pt.y > z.y + lo && pt.y < z.y + hi;

    for (const bed of PRESET.Modern.beds) {
      if (inBox(bed, 0.1, 0.15, 1.4)) {
        const free = bed.heads
          .filter(([x, z]) => !isSpotTaken(x, z))
          .sort((a, b) => Math.hypot(a[0] - pt.x, a[1] - pt.z) - Math.hypot(b[0] - pt.x, b[1] - pt.z));
        if (free.length) return { kind: 'bed', label: 'Tiduran', bed, head: free[0] };
      }
    }

    let bestSeatDist = 0.55;
    let foundSeat: SeatTuple | null = null;
    for (const s of PRESET.Modern.seats) {
      const r = Math.hypot(s[0] - pt.x, s[2] - pt.z);
      if (r < bestSeatDist && pt.y > s[1] + 0.12 && pt.y < s[1] + 1.35 && !isSpotTaken(s[0], s[2])) {
        bestSeatDist = r;
        foundSeat = s;
      }
    }
    if (foundSeat) return { kind: 'seat', label: 'Duduk', seat: foundSeat };

    for (const k of PRESET.Modern.kitchen) {
      if (inBox(k, 0.2, 0.4, 1.6)) return { kind: 'kitchen', label: 'Masak bareng' };
    }

    const near = doorNear();
    return near ? { kind: 'door', label: doorState[near] ? 'Tutup pintu' : 'Buka pintu', id: near } : null;
  };

  const atKitchen = () =>
    PRESET.Modern.kitchen.some(
      (k) =>
        Math.abs(pos.y - k.y) < 1.2 &&
        Math.hypot(
          pos.x - Math.max(k.box[0], Math.min(k.box[1], pos.x)),
          pos.z - Math.max(k.box[2], Math.min(k.box[3], pos.z)),
        ) < 2.5,
    );

  const faceKitchen = () => {
    if (state !== 'walk' || !atKitchen()) return;
    const [x0, x1, z0, z1] = PRESET.Modern.kitchen[0].box;
    const ax: 'x' | 'z' = x1 - x0 < z1 - z0 ? 'x' : 'z';
    const other: 'x' | 'z' = ax === 'x' ? 'z' : 'x';
    const [a0, a1, b0, b1] = ax === 'x' ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
    const mid = (a0 + a1) / 2;
    const side = Math.sign(pos[ax] - mid) || 1;
    pos[ax] = mid + side * 0.62;
    pos[other] = THREE.MathUtils.clamp(pos[other], b0 + 0.4, b1 - 0.4);
    yaw = ax === 'x' ? (side * Math.PI) / 2 : side > 0 ? 0 : Math.PI;
    pitch = -0.65;
    if (me) me.moving = false;
  };

  const computeHint = (): { icon: string; label: string } | null => {
    if (pieItems || activePanel || cine) return null;
    if (state === 'sit') {
      if (role === 'tv') return aimAt()?.kind === 'tv' ? { icon: '📺', label: 'Nonton YouTube' } : null;
      if (role === 'card') {
        camera.getWorldDirection(_v0);
        const h = hit(camera.position, _v0, 1.9);
        if (h && h.point.y > pos.y + 0.45 && h.point.y < pos.y + 1.1) {
          return lastCook && lastCook.i >= 5 ? { icon: '🍽️', label: 'Makan / main' } : { icon: '🃏', label: 'Main kartu' };
        }
      }
      return null;
    }
    if (isInBedWithPartner() && !cuddle) return { icon: '🤗', label: 'Ajak peluk' };
    if (state !== 'walk') return null;
    const t = aimAt();
    if (!t) return null;
    if (t.kind === 'seat') {
      if (t.seat[4] === 'tv') return { icon: '📺', label: 'Duduk & nonton' };
      if (t.seat[4] === 'card') return { icon: '🃏', label: 'Duduk di meja main' };
      if (t.seat[4] === 'work') return { icon: '💻', label: 'Kerja di sini' };
      return { icon: '🪑', label: 'Duduk' };
    }
    return {
      peer: { icon: '💞', label: `Sapa ${t.label}` },
      tv: { icon: '📺', label: 'Nonton YouTube' },
      door: { icon: '🚪', label: t.label },
      bed: { icon: '🛏️', label: 'Tiduran' },
      kitchen: { icon: '🍳', label: 'Masak bareng' },
    }[t.kind];
  };

  const startAsk = (kind: IntimateKind) => {
    if (!peer) {
      showToast('Tunggu pasanganmu masuk ke kamar yang sama dulu.');
      return;
    }
    if (kind !== 'cuddle' && (state !== 'walk' || peer.state !== 'walk')) {
      showToast('Kalian berdua harus berdiri dulu.');
      return;
    }
    if (kind !== 'cuddle' && pos.distanceTo(peer.root.position) > 2.4) {
      showToast('Dekati pasanganmu dulu.');
      return;
    }
    send({ t: 'ask', kind });
    showToast('Menunggu jawaban pasangan…');
  };

  const runIntimate = (kind: IntimateKind, lead: boolean, otherPos?: THREE.Vector3) => {
    if (!peer || state !== 'walk') return;
    const other = otherPos || peer.root.position;
    const mid = pos.clone().add(other).multiplyScalar(0.5);
    const d = pos.clone().sub(other).setY(0);
    if (d.lengthSq() < 0.01) d.set(myId ? 1 : -1, 0, 0);
    d.normalize();

    const gap = kind === 'kiss' ? ((lead ? me?.g : peer.g) === 'male' ? 0.34 : 0.42) : 0.24;
    const nextState: AvatarState = kind === 'kiss' ? (lead ? 'kiss' : 'kissed') : 'hug';
    const sec = kind === 'kiss' ? KISS_DURATION : 6;
    backPos.copy(pos);
    pos.copy(mid).addScaledVector(d, gap / 2);
    yaw = seatYaw = Math.atan2(d.x, d.z);
    state = nextState;
    if (me) setAvatarState(me, nextState);
    startCine(sec, mid);

    mem.setTimeout(() => {
      if (state === nextState) standUp();
    }, sec * 1000);
  };

  const eatMeal = (mine: boolean) => {
    if (role !== 'card') {
      if (!mine) showToast('Pasanganmu mengajak makan. Duduk di meja makan dulu.');
      return;
    }
    doAct('eat', 16);
    pitch = -0.58;
    showToast('Selamat makan 🍽️');
    if (mine) send({ t: 'eat' });
    mem.setTimeout(() => {
      lastCook = null;
    }, 500);
  };

  const openCooking = (c: CookState) => {
    lastCook = c;
    const isMine = c.i % 2 === myId || !peer;
    if (c.i < 5 && isMine) {
      faceKitchen();
      doAct('cook', 6);
    }
    openPanel({ type: 'cook', data: c, isMine });
  };

  const interact = () => {
    if (state === 'sit') {
      if (!computeHint()) return;
      if (role === 'tv') return openPanel({ type: 'yt' });
      const items: PieAction[] = [
        {
          icon: '🎴',
          label: 'UNO',
          run: () => {
            if (lastUno && lastUno.win === null) return openPanel({ type: 'uno', data: lastUno });
            doAct('card', 1.2);
            send({ t: 'unoNew' });
          },
        },
        {
          icon: '🃏',
          label: 'Adu kartu',
          run: () => {
            doAct('card', 1.2);
            send({ t: 'war' });
            showToast('Kartumu ditaruh, menunggu pasangan…');
          },
        },
      ];
      if (lastCook && lastCook.i >= 5) {
        items.push({ icon: '🍽️', label: 'Makan bareng', run: () => eatMeal(true) });
      }
      return openPie('Meja makan', items);
    }

    if (isInBedWithPartner() && !cuddle) {
      startAsk('cuddle');
      return;
    }
    if (state !== 'walk') return;

    const target = aimAt();
    if (!target) return;
    if (target.kind === 'peer') {
      openPie(peer?.nick || 'Pasanganmu', [
        { icon: '🤗', label: 'Peluk', run: () => startAsk('hug') },
        { icon: '💋', label: 'Cium', run: () => startAsk('kiss') },
      ]);
    } else if (target.kind === 'tv') {
      openPanel({ type: 'yt' });
    } else if (target.kind === 'seat') {
      sitAt(target.seat);
    } else if (target.kind === 'bed') {
      lieAt(target.bed, target.head);
    } else if (target.kind === 'door') {
      doorState[target.id] = !doorState[target.id];
      doAct('reach', 0.7);
      send({ t: 'door', k: target.id, open: doorState[target.id] });
    } else if (target.kind === 'kitchen') {
      doAct('cook', 3);
      if (lastCook && lastCook.i < 5) {
        openCooking(lastCook);
      } else {
        const next: CookState = { i: 0, score: 0 };
        send({ t: 'cook', i: 0, score: 0 });
        openCooking(next);
      }
    }
  };

  // Capture screenshot for shared memory album
  const captureShot = () => {
    if (!me) return;
    const savedPos = camera.position.clone();
    const savedQuat = camera.quaternion.clone();
    if (peer?.root && me.root.position.distanceTo(peer.root.position) < 2.6) {
      const mid = me.root.position
        .clone()
        .add(peer.root.position)
        .multiplyScalar(0.5)
        .add(new THREE.Vector3(0, state === 'walk' ? 1.15 : 0.5, 0));
      const d = new THREE.Vector3(-Math.sin(yaw), 0.15, -Math.cos(yaw)).normalize();
      const h = hit(mid, d, 2.2);
      camera.position.copy(mid).addScaledVector(d, h ? Math.max(0.6, h.distance - 0.15) : 2.2);
      camera.lookAt(mid);
      if (me.vrm.firstPerson) {
        camera.layers.enable(me.vrm.firstPerson.thirdPersonOnlyLayer);
        camera.layers.disable(me.vrm.firstPerson.firstPersonOnlyLayer);
      }
    }
    postPipeline.render(currentTier());
    const shotCanvas = document.createElement('canvas');
    shotCanvas.width = 400;
    shotCanvas.height = Math.max(180, Math.floor((400 * window.innerHeight) / Math.max(1, window.innerWidth)));
    shotCanvas.getContext('2d')?.drawImage(renderer.domElement, 0, 0, shotCanvas.width, shotCanvas.height);
    const dataUrl = shotCanvas.toDataURL('image/jpeg', 0.64);
    camera.position.copy(savedPos);
    camera.quaternion.copy(savedQuat);
    send({ t: 'mem', item: { img: dataUrl, at: new Date().toLocaleDateString('id-ID') } });
    showToast('📸 Foto disimpan ke Kenangan! Tekan K untuk melihat.');
  };

  // Incoming WebSocket message handler
  const handleNetMessage = async (m: NetMessage) => {
    if (isDisposed) return;

    if (m.t === 'welcome') {
      myId = Number(m.id) || 0;
      curMap = String(m.map || 'Modern');
      spots = { ...PRESET.Modern.spots, ...((m.spots as SpotsMap) || {}) };
      tvState = (m.tv as TvState) || null;
      doorState = (m.doors as Record<string, boolean>) || {};
      lastCook = (m.cook as CookState) || null;

      try {
        await ensureMapLoaded();
        if (!me) {
          loadText = myGender === 'female' ? 'Memuat karakter cewek…' : 'Memuat karakter cowok…';
          emitHud();
          me = await loadVrmAvatar(myGender, scene, (txt) => {
            loadText = txt;
            emitHud();
          });
          if (me.vrm.firstPerson) {
            me.vrm.firstPerson.setup();
            camera.layers.enable(me.vrm.firstPerson.firstPersonOnlyLayer);
          }
        }
      } catch (err) {
        console.error('Failed loading assets:', err);
        screen = 'title';
        showToast('Gagal memuat aset 3D. Muat ulang halaman.', 0);
        return;
      }

      if (isDisposed) return;
      syncPlacedDoors(spots, scene, solids, doors);
      buildTV();
      renderer.domElement.style.opacity = '1';
      camera.fov = 70;
      camera.clearViewOffset();
      camera.updateProjectionMatrix();
      timeSys.apply();
      screen = 'playing';
      loadText = '';
      clearToast();
      emitHud();
      if (myId === 0 && !peerConnected) {
        showToast(`Kamar <b>${roomCode}</b> siap. Bagikan kode ini ke pasanganmu!`, 6000);
      }
      return;
    }

    if (m.t === 'count') {
      peerConnected = Number(m.n) >= 2;
      emitHud();
      return;
    }

    if (m.t === 'pose') {
      const pArr = m.p as [number, number, number];
      if (!Array.isArray(pArr) || pArr.length !== 3) return;
      const g: Gender = m.g === 'male' ? 'male' : 'female';
      if (!peer && !peerLoading) {
        peerLoading = true;
        try {
          const loaded = await loadVrmAvatar(g, scene);
          if (isDisposed || !net) {
            disposeAvatar(loaded, scene);
            peerLoading = false;
            return;
          }
          peer = loaded;
          peer.root.position.fromArray(pArr);
          peerTargetPos.fromArray(pArr);
          peerConnected = true;
          emitHud();
        } catch (err) {
          console.error('Failed loading partner VRM:', err);
        } finally {
          peerLoading = false;
        }
      }
      if (peer) {
        peer.nick = cleanNick(String(m.n || ''));
        peerTargetPos.fromArray(pArr);
        peer.target = peerTargetPos;
        peerTargetYaw = Number(m.yaw) || 0;
        peer.moving = Boolean(m.mv);
        peer.work = m.s === 'work';
        peer.lk = Number(m.lk) || 0;
        peer.sp = Number(m.sp) || 1.5;
        peer.climbing = Boolean(m.cl);
        peer.act = (m.act as ActKind) || null;
        peer.actEnd = peer.act ? performance.now() + 350 : 0;
        const pState = (m.s === 'work' ? 'sit' : m.s) as AvatarState;
        setAvatarState(peer, pState);
        peerConnected = true;
      }
      return;
    }

    if (m.t === 'left') {
      if (peer) {
        showToast(`${peer.nick || 'Pasanganmu'} keluar dari kamar.`);
        kitchenSys.clearActor(peer);
        disposeAvatar(peer, scene);
        peer = null;
      }
      peerConnected = false;
      cuddle = false;
      emitHud();
      return;
    }

    if (m.t === 'spots') {
      const oldTv = JSON.stringify(spots.tv);
      spots = { ...PRESET.Modern.spots, ...((m.spots as SpotsMap) || {}) };
      syncPlacedDoors(spots, scene, solids, doors);
      if (JSON.stringify(spots.tv) !== oldTv) buildTV();
      return;
    }

    if (m.t === 'tv') {
      tvState = (m.tv as TvState) || null;
      if (tvObj && tvHole) {
        tvObj.visible = tvHole.visible = Boolean(tvState);
      }
      syncTvPlayback();
      return;
    }

    if (m.t === 'door') {
      doorState[String(m.k)] = Boolean(m.open);
      return;
    }

    if (m.t === 'uno') {
      const data: UnoView = {
        hand: (m.hand as [string, string][]) || [],
        other: Number(m.other) || 0,
        top: (m.top as [string, string]) || ['R', '0'],
        color: String(m.color || 'R'),
        mine: Boolean(m.mine),
        win: m.win === null || m.win === undefined ? null : Boolean(m.win),
      };
      lastUno = data;
      if (role === 'card') {
        openPanel({ type: 'uno', data });
      } else {
        showToast('Pasanganmu bermain UNO. Duduk di meja makan, lalu tekan E.');
      }
      return;
    }

    if (m.t === 'cook') {
      const next: CookState = { i: Number(m.i) || 0, score: Number(m.score) || 0 };
      lastCook = next;
      if (atKitchen()) openCooking(next);
      else showToast('Pasanganmu sedang memasak! Pergi ke dapur dan tekan E.');
      return;
    }

    if (m.t === 'war') {
      const mine = Number(m.me) || 0;
      const yours = Number(m.you) || 0;
      const verdict = mine > yours ? 'Kamu menang!' : mine < yours ? 'Pasangan menang.' : 'Seri!';
      showToast(`Adu kartu: ${mine} vs ${yours}. ${verdict}`, 5000);
      return;
    }

    if (m.t === 'ask') {
      const kind = m.kind as IntimateKind;
      pendingAsk = kind;
      const msgText =
        kind === 'kiss'
          ? 'ingin menciummu'
          : kind === 'cuddle'
            ? 'ingin memelukmu sambil tiduran'
            : 'ingin memelukmu';
      showToast(`${peer?.nick || 'Pasanganmu'} ${msgText} — tekan Y (Mau) atau N (Nanti)`, 0, kind);
      return;
    }

    if (m.t === 'ok') {
      const kind = m.kind as IntimateKind;
      if (kind === 'cuddle') cuddle = isInBedWithPartner();
      else {
        const pArr = m.p as [number, number, number] | undefined;
        runIntimate(kind, true, pArr ? new THREE.Vector3(...pArr) : undefined);
      }
      return;
    }

    if (m.t === 'eat') {
      eatMeal(false);
      return;
    }

    if (m.t === 'mems') {
      memories = (m.list as MemoryItem[]) || [];
      if (activePanel?.type === 'album') {
        activePanel = { type: 'album', list: memories };
        emitHud();
      }
    }
  };

  // Input listeners
  mem.addListener(window, 'keydown', (e) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }
    if (screen !== 'playing' || !me) return;
    keys.add(e.code);
    if (e.repeat) return;

    if (['sit', 'work', 'sleep'].includes(state) && e.code === 'Space') {
      e.preventDefault();
      standUp();
      return;
    }
    if (pieItems) {
      const idx = Number(e.key);
      if (idx >= 1 && idx <= pieItems.length) {
        const fn = pieItems[idx - 1].run;
        closePie();
        fn();
      } else if (e.code === 'KeyE' || e.code === 'Escape') {
        closePie();
      }
      return;
    }
    if (activePanel) {
      if (e.code === 'Escape' || e.code === 'KeyE') closePanel();
      return;
    }
    if (e.code === 'KeyF') return captureShot();
    if (e.code === 'KeyK') return openPanel({ type: 'album', list: memories });
    if (e.code === 'KeyE') return interact();
    if (e.code === 'KeyY' && pendingAsk) return engine.answerAsk(true);
    if (e.code === 'KeyN' && pendingAsk) return engine.answerAsk(false);
    if (e.code === 'KeyT' && state === 'walk') {
      return openPanel({ type: 'setup', tvWidth: spots.tv?.w || 1.14 });
    }
  });

  mem.addListener(window, 'keyup', (e) => keys.delete(e.code));
  mem.addListener(window, 'blur', () => keys.clear());
  mem.addListener(document, 'visibilitychange', () => {
    if (document.hidden) keys.clear();
  });

  // Mouse look (supports both Pointer Lock and drag fallback for laptops/accessibility!)
  let dragging = false;
  let lastClientX = 0;
  let lastClientY = 0;
  const applyLookDelta = (dx: number, dy: number) => {
    yaw -= dx * 0.0024;
    pitch = Math.max(-1.25, Math.min(1.25, pitch - dy * 0.0024));
    if (state !== 'walk') {
      const lim = state === 'sleep' ? 1.0 : 1.65;
      yaw = lookBaseYaw + THREE.MathUtils.clamp(wrapAngle(yaw - lookBaseYaw), -lim, lim);
    }
  };

  mem.addListener(window, 'mousemove', (e) => {
    if (screen !== 'playing' || cine || pieItems || activePanel) return;
    if (document.pointerLockElement) {
      applyLookDelta(e.movementX, e.movementY);
    } else if (dragging) {
      applyLookDelta(e.clientX - lastClientX, e.clientY - lastClientY);
      lastClientX = e.clientX;
      lastClientY = e.clientY;
    }
  });

  const onCanvasDown = (e: MouseEvent) => {
    if (screen !== 'playing' || pieItems || activePanel) return;
    dragging = true;
    lastClientX = e.clientX;
    lastClientY = e.clientY;
    requestLock();
  };
  const onCanvasUp = () => {
    dragging = false;
  };
  cssMount.addEventListener('mousedown', onCanvasDown);
  mem.addListener(window, 'mouseup', onCanvasUp);
  mem.onCleanup(() => cssMount.removeEventListener('mousedown', onCanvasDown));

  // Player movement
  const movePlayer = (dt: number) => {
    if (!me) return;
    const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    _v0.set(-Math.sin(yaw) * f + Math.cos(yaw) * r, 0, -Math.cos(yaw) * f - Math.sin(yaw) * r);
    me.moving = _v0.lengthSq() > 0;
    if (me.moving) {
      _v0.normalize();
      const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const step = (run ? 4.2 : 2.8) * dt;
      me.sp = run ? 2.1 : 1.45;
      for (const ax of ['x', 'z'] as const) {
        const dirVal = _v0[ax];
        if (Math.abs(dirVal) < 1e-4) continue;
        _v1.set(ax === 'x' ? Math.sign(dirVal) : 0, 0, ax === 'z' ? Math.sign(dirVal) : 0);
        const blocked = [0.5, 1.0, 1.4].some((h) => {
          _v2.set(pos.x, pos.y + h, pos.z);
          return Boolean(hit(_v2, _v1, 0.26 + step));
        });
        if (!blocked) pos[ax] += dirVal * step;
      }
      _v2.copy(pos).addScaledVector(_v0, 0.45);
      const nextY = groundY(_v2);
      if (nextY !== undefined && nextY - pos.y > 0.1) me.climbT = 0.3;
    }

    me.climbT -= dt;
    me.climbing = me.climbT > 0;
    const gy = groundY(pos);
    vy -= 9.8 * dt;
    pos.y += vy * dt;
    if (gy !== undefined && (pos.y <= gy || (vy > -0.5 && pos.y - gy < 0.3))) {
      pos.y = damp(pos.y, gy, 15, dt);
      vy = 0;
    }
    if (pos.y < -25) {
      pos.copy(spawn);
      vy = 0;
    }
  };

  // Spatialized TV audio attenuation
  const updateTvAudio = (dt: number) => {
    tvVolTimer -= dt;
    if (tvVolTimer > 0) return;
    tvVolTimer = 0.12;
    if (!tvObj || !tvPlayer?.setVolume) return;
    camera.getWorldDirection(_v0);
    _v1.copy(tvObj.position).sub(camera.position);
    const dist = _v1.length();
    _v1.normalize();
    const blocked = dist > 0.4 && Boolean(hit(camera.position, _v1, dist - 0.25));
    const targetVol = computeTvVolume(dist, _v1.dot(_v0), blocked);
    tvVol += (targetVol - tvVol) * 0.35;
    tvPlayer.setVolume(Math.round(tvVol));
  };

  // Main render loop (afterDraw pacing on software WebGL; 60fps rAF on GPUs)
  let frameId = 0;
  let lastFrameMs = performance.now();
  const previewDur = 11;

  const scheduleAfterDraw = (cb: () => void) => {
    const glCtx = renderer.getContext() as WebGL2RenderingContext;
    const sync = glCtx.fenceSync?.(glCtx.SYNC_GPU_COMMANDS_COMPLETE, 0);
    glCtx.flush();
    const poll = () => {
      if (isDisposed) {
        if (sync) glCtx.deleteSync(sync);
        return;
      }
      const stateVal = sync ? glCtx.getSyncParameter(sync, glCtx.SYNC_STATUS) : glCtx.SIGNALED;
      if (stateVal === glCtx.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) glCtx.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  };

  const tick = () => {
    if (isDisposed) return;
    const nowMs = performance.now();
    const rawDtMs = nowMs - lastFrameMs;
    lastFrameMs = nowMs;
    const dt = Math.min(rawDtMs * 0.001, 0.05);

    if (rawDtMs > 1 && rawDtMs < 500) {
      fpsSmooth = fpsSmooth * 0.9 + (1000 / rawDtMs) * 0.1;
    }

    // Quality auto-scaler (never runs on software WebGL or manual preset)
    if (qualityPreset === 'auto' && !isSoftwareGl && stepQualityScaler(scaler, rawDtMs, nowMs, false)) {
      applyQualitySettings();
    }

    uTime.value += dt;

    // Smooth door animations
    for (const id in doors) {
      const d = doors[id];
      d.t = damp(d.t, doorState[id] ? 1 : 0, 7, dt);
      if (d.slide) d.g.position[d.slide] = d.t * (d.dist || 1);
      else d.g.rotation.y = d.t * 1.58 * (d.dir || 1);
    }

    if (screen !== 'playing' || !me) {
      // Live camera tour of Modern house
      if (houseGroup) {
        shotT += _prefersReducedMotion ? 0 : dt;
        const shot = PREVIEW_SHOTS[Math.floor(shotT / previewDur) % PREVIEW_SHOTS.length];
        const k = (shotT % previewDur) / previewDur;
        _v0.fromArray(shot[0]);
        _v1.fromArray(shot[1]);
        camera.position.lerpVectors(_v0, _v1, k);
        camera.lookAt(shot[2][0], shot[2][1], shot[2][2]);
        camera.fov = 62;
        if (window.innerWidth > 860 && screen === 'title') {
          camera.setViewOffset(window.innerWidth, window.innerHeight, window.innerWidth * 0.14, 0, window.innerWidth, window.innerHeight);
        } else {
          camera.clearViewOffset();
        }
        camera.updateProjectionMatrix();
        const fade = _prefersReducedMotion ? 1 : Math.min(1, k * previewDur, (1 - k) * previewDur);
        renderer.domElement.style.opacity = String(fade);
      }
    } else {
      if (renderer.domElement.style.opacity !== '1') {
        renderer.domElement.style.opacity = '1';
      }
      updateTvAudio(dt);
      if (state === 'walk') movePlayer(dt);
      else me.moving = false;

      const bodyYaw = state === 'walk' ? yaw : seatYaw;
      me.lk = state === 'sleep' ? 0 : wrapAngle(yaw - bodyYaw);

      if (state === 'sleep') {
        placeOnBed(me, nearPartnerInBed(pos, peer?.target), seatYaw);
      } else {
        me.root.position.copy(pos);
        me.root.rotation.set(0, bodyYaw + Math.PI, 0);
      }

      animateAvatar(me, dt, groundY);
      kitchenSys.update(me, dt);

      if (cine) {
        if (state === 'sleep' && cine.t === 0) {
          cine.c.x -= Math.sin(seatYaw) * 0.7;
          cine.c.y -= 0.1;
          cine.c.z -= Math.cos(seatYaw) * 0.7;
        }
        cine.t += dt;
        const ang = seatYaw + 1.4 + cine.t * 0.12;
        const hOff = state === 'sleep' ? 1.5 : 1.35;
        const rad = state === 'sleep' ? 1.8 : 1.3;
        camera.position.set(cine.c.x + Math.sin(ang) * rad, cine.c.y + hOff, cine.c.z + Math.cos(ang) * rad);
        camera.lookAt(cine.c.x, cine.c.y + (state === 'sleep' ? 0.1 : 1.2), cine.c.z);
        if (me.vrm.firstPerson) {
          camera.layers.enable(me.vrm.firstPerson.thirdPersonOnlyLayer);
          camera.layers.disable(me.vrm.firstPerson.firstPersonOnlyLayer);
        }
        if (cine.t >= cine.sec) endCine();
      } else {
        me.root.updateMatrixWorld(true);
        const head = getRawBone(me, 'head');
        if (head) {
          head.getWorldPosition(_v0);
          camera.position.set(_v0.x - Math.sin(yaw) * 0.08, _v0.y + (state === 'sleep' ? 0.14 : 0.07), _v0.z - Math.cos(yaw) * 0.08);
        }
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
        if (me.vrm.firstPerson) {
          camera.layers.disable(me.vrm.firstPerson.thirdPersonOnlyLayer);
          camera.layers.enable(me.vrm.firstPerson.firstPersonOnlyLayer);
        }
      }

      // Send pose updates at 20 Hz for low-latency smooth multiplayer
      sendPoseAccum += dt;
      if (sendPoseAccum >= 0.05) {
        sendPoseAccum = 0;
        send({
          t: 'pose',
          n: myNick,
          g: me.g,
          p: [pos.x, pos.y, pos.z],
          yaw: bodyYaw,
          lk: me.lk,
          cl: me.climbing,
          sp: me.sp,
          s: state,
          mv: me.moving,
          act: performance.now() < me.actEnd ? me.act : null,
        });
      }

      hintTimer -= dt;
      if (hintTimer <= 0) {
        hintTimer = 0.1;
        currentHint = computeHint();
      }
    }

    // Remote partner interpolation + kiss IK sync
    if (peer?.root) {
      if (peer.state === 'sleep') {
        placeOnBed(peer, nearPartnerInBed(peerTargetPos, pos), peerTargetYaw);
      } else {
        if (peer.wasLying) {
          peer.root.position.copy(peerTargetPos);
        } else {
          peer.root.position.x = damp(peer.root.position.x, peerTargetPos.x, 14, dt);
          peer.root.position.y = damp(peer.root.position.y, peerTargetPos.y, 14, dt);
          peer.root.position.z = damp(peer.root.position.z, peerTargetPos.z, 14, dt);
        }
        peer.yaw = dampAngle(peer.yaw, peerTargetYaw, 14, dt);
        peer.root.rotation.set(0, peer.yaw + Math.PI, 0);
      }
      peer.wasLying = peer.state === 'sleep';
      const savedPeerPos = _v2.copy(peer.root.position);
      animateAvatar(peer, dt, groundY);
      kitchenSys.update(peer, dt);
      updateAvatarNameTag(peer, scene);
      if (me) {
        if (me.state === 'kissed') followKissPartner(me, peer);
        if (peer.state === 'kissed') followKissPartner(peer, me);
      }
      postPipeline.render(currentTier());
      peer.root.position.copy(savedPeerPos);
    } else {
      postPipeline.render(currentTier());
    }

    cssRenderer.render(cssScene, camera);

    // Automatic memory watchdog + throttled HUD update (max 4 Hz)
    lastRenderStats = mem.tick(dt, renderer);
    hudTimer += dt;
    if (hudTimer >= 0.25) {
      hudTimer = 0;
      emitHud();
    }

    if (isSoftwareGl) scheduleAfterDraw(tick);
    else frameId = window.requestAnimationFrame(tick);
  };

  if (isSoftwareGl) {
    frameId = window.setTimeout(tick, 16);
  } else {
    frameId = window.requestAnimationFrame(tick);
  }

  emitHud();

  const engine: GameEngine = {
    joinRoom({ nick, gender, roomCode: rawCode }) {
      const code = normalizeRoomCode(rawCode);
      if (!code) {
        showToast('Isi kode kamar dulu.');
        return;
      }
      myNick = cleanNick(nick);
      myGender = gender;
      roomCode = code;
      screen = 'loading';
      loadText = 'Menyambungkan ke kamar…';
      emitHud();

      try {
        localStorage.setItem('rumahkita-nama', myNick);
        localStorage.setItem('rumahkita-kode', code);
        const url = new URL(window.location.href);
        url.searchParams.set('room', code);
        window.history.replaceState({}, '', url.toString());
      } catch {
        // ignore storage errors
      }

      net?.close();
      net = connectMultiplayer({
        code,
        map: 'Modern',
        nick: myNick,
        gender: myGender,
        onMessage: handleNetMessage,
        onConnectionChange: (info) => {
          connected = info.connected;
          reconnecting = info.reconnecting;
          rttMs = info.rttMs;
          emitHud();
        },
        onError: (text) => {
          net?.close();
          net = null;
          screen = 'title';
          showToast(text, 0);
        },
      });
    },

    leaveRoom() {
      net?.close();
      net = null;
      unlockPointer();
      endCine();
      activePanel = null;
      pieItems = null;
      pendingAsk = null;
      cuddle = false;
      peerConnected = false;
      connected = false;
      reconnecting = false;
      rttMs = null;

      if (peer) {
        kitchenSys.clearActor(peer);
        disposeAvatar(peer, scene);
        peer = null;
      }
      if (me) {
        kitchenSys.clearActor(me);
        disposeAvatar(me, scene);
        me = null;
      }
      destroyTV();
      state = 'walk';
      role = null;
      screen = 'title';
      clearToast();
      emitHud();
    },

    setTimePreset(preset) {
      timeSys.setPreset(preset);
      emitHud();
    },

    setQualityPreset(preset) {
      qualityPreset = preset;
      applyQualitySettings();
      emitHud();
    },

    openShot: captureShot,
    openAlbum: () => openPanel({ type: 'album', list: memories }),
    openSetup: () => openPanel({ type: 'setup', tvWidth: spots.tv?.w || 1.14 }),
    closePanel,
    pickPie(idx) {
      const it = pieItems?.[idx];
      if (!it) return;
      closePie();
      it.run();
    },
    closePie: () => closePie(),
    answerAsk(ok) {
      if (!pendingAsk) return;
      const kind = pendingAsk;
      pendingAsk = null;
      clearToast();
      if (ok) {
        send({ t: 'ok', kind, p: [pos.x, pos.y, pos.z] });
        if (kind === 'cuddle') cuddle = isInBedWithPartner();
        else runIntimate(kind, false);
      }
      emitHud();
    },
    saveSpot(kind, tvWidth) {
      if (kind === 'pintu') {
        send({ t: 'spot', k: `pintu${Date.now()}`, v: { p: [pos.x, pos.y, pos.z], yaw } });
        showToast('Pintu dipasang. Arahkan ke pintu lalu tekan E.');
        return;
      }
      camera.getWorldDirection(_v0);
      const h = hit(camera.position, _v0, 8);
      if (!h || !h.face) {
        showToast('Arahkan titik tengah ke dinding dulu.');
        return;
      }
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      if (n.dot(_v0) > 0) n.negate();
      const p = h.point.clone().addScaledVector(n, 0.025);
      send({ t: 'spot', k: 'tv', v: { p: [p.x, p.y, p.z], n: [n.x, n.y, n.z], w: Math.max(0.6, Math.min(4, tvWidth || 1.14)) } });
      showToast('Layar TV dipindah!');
    },
    resetSpots() {
      send({ t: 'reset' });
      showToast('Tata letak dikembalikan ke bawaan.');
    },
    async searchOrPlayYouTube(query) {
      const trimmed = query.trim();
      if (!trimmed) {
        return { error: 'Tempel link YouTube terlebih dahulu.' };
      }
      const id = extractYouTubeId(trimmed);
      if (id) {
        send({ t: 'tv', v: id, s: 0, play: true });
        return {};
      }
      return {
        error: 'Masukkan link YouTube yang valid (youtube.com/watch, youtu.be, atau shorts).',
      };
    },
    playYouTubeId(id) {
      send({ t: 'tv', v: id, s: 0, play: true });
    },
    toggleYouTubePause() {
      if (tvState && tvPlayer?.getCurrentTime) {
        doAct('reach', 0.8);
        send({ t: 'tv', v: tvState.v, s: tvPlayer.getCurrentTime(), play: !tvState.play });
      } else {
        showToast('Belum ada video diputar.');
      }
    },
    unoPlay(i, color) {
      doAct('card', 1.2);
      send({ t: 'unoPlay', i, color });
    },
    unoDraw() {
      doAct('card', 1.2);
      send({ t: 'unoDraw' });
    },
    unoNew() {
      doAct('card', 1.2);
      send({ t: 'unoNew' });
    },
    cookKeepAlive() {
      if (state === 'walk' && me) {
        doAct('cook', 1.5);
        me.kendali = COOK_CONTROL;
        COOK_CONTROL.sampai = performance.now() + 300;
      }
    },
    cookComplete(stars) {
      const cur = lastCook?.i ?? 0;
      const sc = lastCook?.score ?? 0;
      const next: CookState = { i: cur + 1, score: sc + stars };
      lastCook = next;
      send({ t: 'cook', i: next.i, score: next.score });
      openCooking(next);
    },
    saveNote(text) {
      const clean = text.trim().slice(0, 200);
      if (clean) {
        send({ t: 'mem', item: { text: clean, at: new Date().toLocaleDateString('id-ID') } });
      }
    },
    deleteMemory(id) {
      send({ t: 'memDel', id });
    },
    requestLock,
    dispose() {
      if (isDisposed) return;
      isDisposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      net?.close();
      net = null;
      destroyTV();
      if (peer) {
        kitchenSys.clearActor(peer);
        disposeAvatar(peer, scene);
        peer = null;
      }
      if (me) {
        kitchenSys.clearActor(me);
        disposeAvatar(me, scene);
        me = null;
      }
      kitchenSys.dispose();
      clearAnimationCache();
      postPipeline.dispose();
      timeSys.dispose();
      mem.disposeAll();
      renderer.dispose();
      glMount.replaceChildren();
      cssMount.replaceChildren();
    },
  };

  return engine;
}
