// VRM Avatar loader, shared FBX clip cache, gender-accurate poses (fixes Male_Laying_Pose!),
// zero-allocation foot IK, smooth exponential crossfades, gestures, and clean disposable name tags
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import { damp, kissBlendFactor } from './logic';
import { disposeObjectTree } from './memoryManager';
import type { ActKind, AvatarState, Gender } from './types';

export interface LieMetrics {
  ang: number;
  x: number;
  z: number;
  hipY: number;
  headY: number;
  face: number;
}

export interface AvatarActor {
  g: Gender;
  vrm: VRM;
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  walk: THREE.AnimationAction;
  sit: THREE.AnimationAction;
  idle: THREE.AnimationAction;
  lie: THREE.AnimationAction;
  lieM: THREE.AnimationAction;
  climb: THREE.AnimationAction;
  kiss: THREE.AnimationAction;
  mirror: boolean;
  lieAt: LieMetrics[];
  ankle: number;
  sp: number;
  c: number;
  s: number;
  l: number;
  k: number;
  w: number;
  lk: number;
  climbT: number;
  climbing: boolean;
  moving: boolean;
  work: boolean;
  yaw: number;
  t0: number;
  act: ActKind;
  actEnd: number;
  state: AvatarState;
  undo: Array<[THREE.Object3D, THREE.Quaternion]>;
  condong?: number;
  kunyah?: boolean;
  kendali?: { iris: number; sudut: number | null; api: number | null; sampai: number } | null;
  nick?: string;
  tagText?: string;
  tag?: THREE.Sprite | null;
  target?: THREE.Vector3;
  wasLying?: boolean;
  plate?: THREE.Object3D | null;
}

const BONE_MAP: Record<string, VRMHumanBoneName> = {
  Hips: 'hips',
  Spine: 'spine',
  Spine1: 'chest',
  Spine2: 'upperChest',
  Neck: 'neck',
  Head: 'head',
  LeftShoulder: 'leftShoulder',
  LeftArm: 'leftUpperArm',
  LeftForeArm: 'leftLowerArm',
  LeftHand: 'leftHand',
  LeftUpLeg: 'leftUpperLeg',
  LeftLeg: 'leftLowerLeg',
  LeftFoot: 'leftFoot',
  LeftToeBase: 'leftToes',
  RightShoulder: 'rightShoulder',
  RightArm: 'rightUpperArm',
  RightForeArm: 'rightLowerArm',
  RightHand: 'rightHand',
  RightUpLeg: 'rightUpperLeg',
  RightLeg: 'rightLowerLeg',
  RightFoot: 'rightFoot',
  RightToeBase: 'rightToes',
};

// Shared raw FBX cache so Standing_Idle, Ascending_Stairs, etc. are downloaded & parsed ONCE!
const fbxLoader = new FBXLoader();
const fbxCache = new Map<string, Promise<THREE.Group>>();
function loadFbxCached(url: string): Promise<THREE.Group> {
  let p = fbxCache.get(url);
  if (!p) {
    p = fbxLoader.loadAsync(url).catch((err) => {
      fbxCache.delete(url);
      throw err;
    });
    fbxCache.set(url, p);
  }
  return p;
}

export function clearAnimationCache(): void {
  fbxCache.clear();
}

// Pre-allocated scratch math helpers (zero GC inside animation loop!)
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e0 = new THREE.Euler();
const _up = new THREE.Vector3(0, 1, 0);

export const getNormBone = (a: AvatarActor, n: VRMHumanBoneName) =>
  a.vrm.humanoid.getNormalizedBoneNode(n);
export const getRawBone = (a: AvatarActor, n: VRMHumanBoneName) =>
  a.vrm.humanoid.getRawBoneNode(n);

async function retargetClip(
  vrm: VRM,
  url: string,
  moveHips = false,
  inPlace = false,
): Promise<THREE.AnimationClip> {
  const fbx = await loadFbxCached(url);
  const clip = fbx.animations.reduce((a, b) => (b.duration > a.duration ? b : a));
  const tracks: THREE.KeyframeTrack[] = [];
  const v0 = vrm.meta.metaVersion === '0';
  fbx.updateMatrixWorld(true);

  const hipsSrc = fbx.getObjectByName('mixamorigHips');
  const hipY = hipsSrc ? hipsSrc.getWorldPosition(_v0).y : 1;
  const restHipsY = vrm.humanoid.normalizedRestPose.hips?.position?.[1] ?? 1;
  const scale = hipY > 1e-4 ? restHipsY / hipY : 1;

  for (const t of clip.tracks) {
    const dot = t.name.indexOf('.');
    if (dot < 0) continue;
    const rawName = t.name.slice(0, dot);
    const prop = t.name.slice(dot + 1);
    const boneName = BONE_MAP[rawName.replace('mixamorig', '')];
    if (!boneName) continue;
    const node = vrm.humanoid.getNormalizedBoneNode(boneName);
    const src = fbx.getObjectByName(rawName);
    if (!node || !src) continue;

    if (prop === 'quaternion') {
      const inv = src.getWorldQuaternion(_q0).invert().clone();
      const par = src.parent ? src.parent.getWorldQuaternion(_q1).clone() : new THREE.Quaternion();
      const out = new Float32Array(t.values.length);
      for (let i = 0; i < t.values.length; i += 4) {
        _q2.fromArray(t.values, i).premultiply(par).multiply(inv);
        out[i] = v0 ? -_q2.x : _q2.x;
        out[i + 1] = _q2.y;
        out[i + 2] = v0 ? -_q2.z : _q2.z;
        out[i + 3] = _q2.w;
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${node.name}.quaternion`, t.times, out));
    } else if (prop === 'position' && boneName === 'hips') {
      const k = scale * (src.parent ? src.parent.getWorldScale(_v1).y : 1);
      const n3 = t.values.length;
      const first = t.values[1];
      const rise = t.values[n3 - 2] - first;
      const end = t.times[t.times.length - 1] || 1;
      const out = new Float32Array(n3);
      for (let i = 0; i < n3; i++) {
        const val = t.values[i];
        if (i % 3 === 1) {
          out[i] = inPlace
            ? restHipsY + (val - first - (rise * t.times[(i / 3) | 0]) / end) * k
            : val * k;
        } else {
          out[i] = moveHips ? (val - t.values[i % 3]) * k * (v0 ? -1 : 1) : 0;
        }
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${node.name}.position`, t.times, out));
    }
  }

  return new THREE.AnimationClip(url, clip.duration, tracks);
}

function mirrorClip(vrm: VRM, clip: THREE.AnimationClip): THREE.AnimationClip {
  const pair: Record<string, string> = {};
  for (const n of Object.values(BONE_MAP)) {
    const node = vrm.humanoid.getNormalizedBoneNode(n);
    if (!node) continue;
    const oppName = (
      n.startsWith('left')
        ? 'right' + n.slice(4)
        : n.startsWith('right')
          ? 'left' + n.slice(5)
          : n
    ) as VRMHumanBoneName;
    const opp = vrm.humanoid.getNormalizedBoneNode(oppName);
    if (opp) pair[node.name] = opp.name;
  }
  return new THREE.AnimationClip(
    `${clip.name}-mirror`,
    clip.duration,
    clip.tracks.map((t) => {
      const idx = t.name.lastIndexOf('.');
      const bone = t.name.slice(0, idx);
      const prop = t.name.slice(idx);
      const isQ = prop === '.quaternion';
      const vals = new Float32Array(t.values.length);
      for (let j = 0; j < t.values.length; j++) {
        const v = t.values[j];
        vals[j] = isQ ? (j % 4 === 1 || j % 4 === 2 ? -v : v) : j % 3 === 0 ? -v : v;
      }
      const TrackCtor = isQ ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
      return new TrackCtor((pair[bone] || bone) + prop, t.times, vals);
    }),
  );
}

export async function loadVrmAvatar(
  g: Gender,
  scene: THREE.Scene,
  onProgress?: (label: string) => void,
): Promise<AvatarActor> {
  onProgress?.(g === 'female' ? 'Memuat karakter cewek…' : 'Memuat karakter cowok…');
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync(`/assets/character/${g}.vrm`);
  const vrm = gltf.userData.vrm as VRM;
  VRMUtils.rotateVRM0(vrm);

  // Optimize VRM skeleton meshes once
  vrm.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
    }
  });

  const root = new THREE.Group();
  root.add(vrm.scene);
  scene.add(root);

  const mixer = new THREE.AnimationMixer(vrm.scene);

  // Load clips in parallel & use the correct gender-specific laying pose!
  const layFile = g === 'male' ? '/anim/Male_Laying_Pose.fbx' : '/anim/Female_Laying_Pose.fbx';
  const [walkClip, sitClip, idleClip, lieClip, climbClip, kissClip] = await Promise.all([
    retargetClip(vrm, `/assets/character/animation/${g} Walking.fbx`),
    retargetClip(vrm, `/assets/character/animation/${g} Sitting.fbx`),
    retargetClip(vrm, '/anim/Standing_Idle.fbx'),
    retargetClip(vrm, layFile),
    retargetClip(vrm, '/anim/Ascending_Stairs.fbx', false, true),
    retargetClip(vrm, `/anim/${g}_kiss.fbx`, true),
  ]);

  const walk = mixer.clipAction(walkClip);
  const sit = mixer.clipAction(sitClip);
  const idle = mixer.clipAction(idleClip);
  const lie = mixer.clipAction(lieClip);
  const lieM = mixer.clipAction(mirrorClip(vrm, lieClip));
  const climb = mixer.clipAction(climbClip);
  const kiss = mixer.clipAction(kissClip);

  idle.play();
  walk.play();
  walk.setEffectiveWeight(0);
  climb.play();
  climb.setEffectiveWeight(0);
  lie.play();
  lie.setEffectiveWeight(0);
  lieM.play();
  lieM.setEffectiveWeight(0);
  sit.setLoop(THREE.LoopOnce, 1);
  sit.clampWhenFinished = true;
  kiss.setLoop(THREE.LoopOnce, 1);
  kiss.clampWhenFinished = true;

  root.updateMatrixWorld(true);
  const foot = vrm.humanoid.getRawBoneNode('leftFoot');
  const ankle = foot ? foot.getWorldPosition(_v0).y : 0.08;

  // Measure body orientation on laying poses for exact pillow alignment
  idle.setEffectiveWeight(0);
  const atBone = (n: VRMHumanBoneName) =>
    vrm.humanoid.getRawBoneNode(n)?.getWorldPosition(new THREE.Vector3()) || new THREE.Vector3();

  const lieAt: LieMetrics[] = [lie, lieM].map((clip) => {
    lie.setEffectiveWeight(0);
    lieM.setEffectiveWeight(0);
    clip.setEffectiveWeight(1);
    mixer.update(0);
    vrm.update(0);
    root.updateMatrixWorld(true);
    const hp = atBone('hips');
    const hd = atBone('head');
    const U = hd.clone().sub(hp);
    const front = atBone('leftUpperArm').sub(atBone('rightUpperArm')).cross(U);
    return {
      ang: Math.atan2(U.x, U.z),
      x: hd.x,
      z: hd.z,
      hipY: hp.y,
      headY: hd.y,
      face: front.x * U.z - front.z * U.x >= 0 ? 1 : -1,
    };
  });

  lie.setEffectiveWeight(0);
  lieM.setEffectiveWeight(0);
  idle.setEffectiveWeight(1);
  mixer.update(0);

  return {
    g,
    vrm,
    root,
    mixer,
    walk,
    sit,
    idle,
    lie,
    lieM,
    climb,
    kiss,
    mirror: false,
    lieAt,
    ankle,
    sp: 1.5,
    c: 0,
    s: 0,
    l: 0,
    k: 0,
    w: 0,
    lk: 0,
    climbT: 0,
    climbing: false,
    moving: false,
    work: false,
    yaw: 0,
    t0: 0,
    act: null,
    actEnd: 0,
    state: 'walk',
    undo: [],
  };
}

export function disposeAvatar(actor: AvatarActor | null | undefined, scene: THREE.Scene): void {
  if (!actor) return;
  actor.mixer.stopAllAction();
  actor.mixer.uncacheRoot(actor.vrm.scene);
  if (actor.tag) {
    scene.remove(actor.tag);
    actor.tag.material.map?.dispose();
    actor.tag.material.dispose();
    actor.tag = null;
  }
  if (actor.plate) {
    scene.remove(actor.plate);
    actor.plate = null;
  }
  disposeObjectTree(actor.root, true);
}

export function setAvatarState(a: AvatarActor, next: AvatarState): void {
  if (a.state === next) return;
  if (next === 'sit' || next === 'work') a.sit.reset().play();
  if (next === 'walk') {
    a.sit.stop();
    a.s = 0;
    a.l = 0;
  }
  if (next === 'kiss') a.kiss.reset().play();
  if (next === 'kiss' || next === 'kissed') a.t0 = performance.now();
  a.state = next;
}

function applyGestures(a: AvatarActor, t: number): void {
  const s = a.vrm.meta.metaVersion === '0' ? 1 : -1;
  const st = a.state;
  const act = performance.now() < a.actEnd ? a.act : null;

  const add = (n: VRMHumanBoneName, x: number, y = 0, z = 0) => {
    const b = getNormBone(a, n);
    if (!b) return;
    a.undo.push([b, b.quaternion.clone()]);
    _e0.set(x * s, y, z * s);
    _q0.setFromEuler(_e0);
    b.quaternion.premultiply(_q0);
  };

  // Gentle breathing motion
  add('chest', Math.sin(t * 1.65) * 0.022);

  if (st === 'sit' || st === 'work' || st === 'sleep') {
    add('neck', 0, a.lk * 0.32);
    add('head', 0, a.lk * 0.48);
  }
  if (st === 'work' || (st === 'sit' && a.work)) {
    add('head', -0.18);
    add('leftUpperArm', 0.35);
    add('leftLowerArm', 0.5 + Math.sin(t * 11) * 0.1);
    add('rightUpperArm', 0.35);
    add('rightLowerArm', 0.5 + Math.sin(t * 11 + Math.PI) * 0.1);
  }
  if (st === 'hug') {
    add('spine', -0.1, Math.sin(t * 1.8) * 0.04);
    add('head', 0, 0, 0.14);
  }
  if (st === 'kissed') {
    const e = kissBlendFactor((performance.now() - a.t0) / 1000);
    const f = a.g === 'female';
    add('spine', -0.1 * e);
    add('head', (f ? 0.16 : -0.16) * e, 0, 0.18 * e);
  }
  if (act === 'cook') {
    add('spine', -0.09);
    add('head', -0.25);
  }
  if (act === 'card') {
    add('rightUpperArm', 0.75 + Math.sin(t * 7) * 0.2);
    add('rightLowerArm', 0.65);
    add('head', -0.14);
  }
  if (act === 'eat') {
    const k = a.condong || 0;
    add('spine', -0.07 - k * 0.12, Math.sin(t * 1.1) * 0.02);
    add('head', -0.13 - k * 0.07 + (a.kunyah ? Math.sin(t * 13) * 0.025 : 0), 0, Math.sin(t * 0.9) * 0.035);
  }

  a.vrm.expressionManager?.setValue(
    'aa',
    act === 'eat' && a.kunyah ? Math.abs(Math.sin(t * 7)) * 0.32 : 0,
  );
  if (act === 'reach') {
    add('rightUpperArm', 1.25);
    add('rightLowerArm', 0.15);
    add('spine', -0.07);
  }
}

export function followKissPartner(a: AvatarActor, lead: AvatarActor): void {
  const e = kissBlendFactor((performance.now() - a.t0) / 1000);
  if (e < 0.01) return;
  a.root.updateMatrixWorld(true);
  lead.root.updateMatrixWorld(true);

  const lArm = getRawBone(a, 'leftUpperArm');
  const rArm = getRawBone(a, 'rightUpperArm');
  if (!lArm || !rArm) return;

  const left = lArm.getWorldPosition(_v0).sub(rArm.getWorldPosition(_v1)).setY(0).normalize();
  const f = a.g === 'female';
  const targetBone = getRawBone(lead, f ? 'neck' : 'spine');
  const myBone = getRawBone(a, f ? 'neck' : 'spine');
  if (!targetBone || !myBone) return;

  const c = targetBone.getWorldPosition(new THREE.Vector3());
  const into = c.clone().sub(myBone.getWorldPosition(_v2)).setY(0).normalize();

  for (const [side, k] of [['left', 1], ['right', -1]] as const) {
    const hand = getRawBone(a, `${side}Hand` as VRMHumanBoneName);
    const lower = getRawBone(a, `${side}LowerArm` as VRMHumanBoneName);
    const upper = getRawBone(a, `${side}UpperArm` as VRMHumanBoneName);
    if (!hand || !lower || !upper) continue;

    const goal = hand
      .getWorldPosition(_v2)
      .lerp(c.clone().addScaledVector(left, k * (f ? 0.08 : 0.13)).addScaledVector(into, 0.05), e);

    for (let i = 0; i < 4; i++) {
      for (const b of [lower, upper]) {
        if (!b.parent) continue;
        b.getWorldPosition(_v3);
        const cur = hand.getWorldPosition(_v4).sub(_v3).normalize();
        const dst = _v0.copy(goal).sub(_v3).normalize();
        if (cur.lengthSq() < 1e-5 || dst.lengthSq() < 1e-5) continue;
        _q0.setFromUnitVectors(cur, dst);
        b.getWorldQuaternion(_q1);
        b.parent.getWorldQuaternion(_q2).invert();
        b.quaternion.copy(_q2.multiply(_q0.multiply(_q1)));
        b.updateMatrixWorld(true);
      }
    }
  }
}

function alignSittingLegs(a: AvatarActor): void {
  a.root.updateMatrixWorld(true);
  const f = _v0.set(0, 0, 1).applyQuaternion(a.root.quaternion).setY(0).normalize();
  const r = _v1.copy(f).cross(_up);

  const orient = (n: VRMHumanBoneName, childName: VRMHumanBoneName, targetDir: THREE.Vector3) => {
    const b = getRawBone(a, n);
    const c = getRawBone(a, childName);
    if (!b || !c || !b.parent) return;
    const from = c.getWorldPosition(_v2).sub(b.getWorldPosition(_v3)).normalize();
    const to = targetDir.normalize();
    if (from.lengthSq() < 1e-5 || to.lengthSq() < 1e-5) return;
    _q0.setFromUnitVectors(from, to);
    _q0.slerp(_q1.identity(), 1 - a.s);
    b.getWorldQuaternion(_q1);
    b.parent.getWorldQuaternion(_q2).invert();
    b.quaternion.copy(_q2.multiply(_q0.multiply(_q1)));
    b.updateMatrixWorld(true);
  };

  for (const [side, k] of [['left', -1], ['right', 1]] as const) {
    _v4.copy(f).addScaledVector(r, k * 0.095).addScaledVector(_up, 0.05);
    orient(`${side}UpperLeg` as VRMHumanBoneName, `${side}LowerLeg` as VRMHumanBoneName, _v4);
    _v4.copy(f).multiplyScalar(0.12).addScaledVector(_up, -1);
    orient(`${side}LowerLeg` as VRMHumanBoneName, `${side}Foot` as VRMHumanBoneName, _v4);
    _v4.copy(f).addScaledVector(_up, -0.55);
    orient(`${side}Foot` as VRMHumanBoneName, `${side}Toes` as VRMHumanBoneName, _v4);
  }
}

function plantFeetIk(a: AvatarActor, groundY: (p: THREE.Vector3) => number | undefined): void {
  for (const side of ['left', 'right'] as const) {
    const up = getRawBone(a, `${side}UpperLeg` as VRMHumanBoneName);
    const lo = getRawBone(a, `${side}LowerLeg` as VRMHumanBoneName);
    const ft = getRawBone(a, `${side}Foot` as VRMHumanBoneName);
    if (!up || !lo || !ft) continue;

    a.root.updateMatrixWorld(true);
    ft.getWorldPosition(_v0);
    const g = groundY(_v0);
    if (g === undefined || _v0.y > g + a.ankle + 0.03 || g - a.root.position.y > 0.42) continue;

    _v1.set(_v0.x, g + a.ankle, _v0.z);
    for (let i = 0; i < 3; i++) {
      for (const b of [lo, up]) {
        if (!b.parent) continue;
        b.getWorldPosition(_v2);
        const cur = ft.getWorldPosition(_v3).sub(_v2).normalize();
        const dst = _v4.copy(_v1).sub(_v2).normalize();
        if (cur.lengthSq() < 1e-5 || dst.lengthSq() < 1e-5) continue;
        _q0.setFromUnitVectors(cur, dst);
        // Clamp IK correction strength slightly so knees never pop
        _q0.slerp(_q1.identity(), 0.25);
        b.getWorldQuaternion(_q1);
        b.parent.getWorldQuaternion(_q2).invert();
        b.quaternion.copy(_q2.multiply(_q0.multiply(_q1)));
        b.updateMatrixWorld(true);
      }
    }
  }
}

export function animateAvatar(
  a: AvatarActor,
  dt: number,
  groundY: (p: THREE.Vector3) => number | undefined,
): void {
  const st = a.state;
  const isSit = st === 'sit' || st === 'work';
  a.w = damp(a.w, st === 'walk' && a.moving ? 1 : 0, 10, dt);
  a.c = damp(a.c, st === 'walk' && a.climbing ? 1 : 0, 9, dt);
  a.s = damp(a.s, isSit ? 1 : 0, 10, dt);
  a.l = damp(a.l, st === 'sleep' ? 1 : 0, 7, dt);
  a.k = damp(a.k, st === 'kiss' ? 1 : 0, 7, dt);

  const walkW = a.w * (1 - a.c);
  a.walk.setEffectiveWeight(walkW);
  a.climb.setEffectiveWeight(a.c);
  a.walk.timeScale = a.sp || 1.5;
  a.climb.timeScale = a.moving ? a.sp || 1.5 : 0;
  a.sit.setEffectiveWeight(a.s);
  a.lie.setEffectiveWeight(a.mirror ? 0 : a.l);
  a.lieM.setEffectiveWeight(a.mirror ? a.l : 0);
  a.kiss.setEffectiveWeight(a.k);
  a.idle.setEffectiveWeight(Math.max(0, 1 - walkW - a.c - a.s - a.l - a.k));

  for (let i = a.undo.length - 1; i >= 0; i--) {
    const [b, q] = a.undo[i];
    b.quaternion.copy(q);
  }
  a.undo.length = 0;

  a.mixer.update(dt);

  const t = performance.now() * 0.001;
  const sign = a.vrm.meta.metaVersion === '0' ? 1 : -1;

  if (st === 'hug') {
    for (const n of ['leftUpperArm', 'leftLowerArm', 'rightUpperArm', 'rightLowerArm', 'chest'] as const) {
      const b = getNormBone(a, n);
      if (b) a.undo.push([b, b.quaternion.clone()]);
    }
    for (const [side, k] of [['left', 1], ['right', -1]] as const) {
      const ua = getNormBone(a, `${side}UpperArm` as VRMHumanBoneName);
      const la = getNormBone(a, `${side}LowerArm` as VRMHumanBoneName);
      ua?.rotation.set(0, k * sign * 1.25, k * sign * 0.35);
      la?.rotation.set(0, k * sign * 0.9, 0);
    }
    getNormBone(a, 'chest')?.rotation.set(Math.sin(t * 1.6) * 0.015, 0, 0);
  }

  applyGestures(a, t);

  const blinking =
    ((st === 'kiss' || st === 'kissed') && kissBlendFactor((performance.now() - a.t0) / 1000) > 0.6) ||
    st === 'sleep' ||
    t % 4 < 0.12;
  a.vrm.expressionManager?.setValue('blink', blinking ? 1 : 0);

  a.vrm.update(dt);
  if (a.s > 0.02) alignSittingLegs(a);
  if (st === 'walk' && a.c < 0.1) plantFeetIk(a, groundY);
}

export function updateAvatarNameTag(a: AvatarActor, scene: THREE.Scene): void {
  if (a.nick !== a.tagText) {
    if (a.tag) {
      scene.remove(a.tag);
      a.tag.material.map?.dispose();
      a.tag.material.dispose();
      a.tag = null;
    }
    a.tagText = a.nick;
    if (a.nick) {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 96;
      const ctx = c.getContext('2d')!;
      ctx.font = '800 44px Nunito, sans-serif';
      const w = Math.min(490, ctx.measureText(a.nick).width + 64);
      ctx.fillStyle = 'rgba(24, 24, 28, 0.84)';
      ctx.beginPath();
      ctx.roundRect((512 - w) / 2, 10, w, 76, 38);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(a.nick, 256, 49, 430);

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map: tex, toneMapped: false, transparent: true, depthWrite: false });
      a.tag = new THREE.Sprite(mat);
      a.tag.scale.set(0.78, 0.146, 1);
      a.tag.renderOrder = 10;
      scene.add(a.tag);
    }
  }
  if (a.tag) {
    a.root.updateMatrixWorld(true);
    const head = getRawBone(a, 'head');
    if (head) {
      head.getWorldPosition(a.tag.position);
      a.tag.position.y += 0.36;
    }
  }
}
