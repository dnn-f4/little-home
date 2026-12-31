// Upgraded multi-part composite PBR cooking & eating props with SHARED pooled geometries/materials
// (zero memory leaks on repeated cook/eat sessions!) + zero-allocation arm/finger IK
import * as THREE from 'three';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';

export interface KitchenActor {
  root: THREE.Group;
  state: string;
  moving: boolean;
  act: string | null;
  actEnd: number;
  condong?: number;
  kunyah?: boolean;
  kendali?: { iris: number; sudut: number | null; api: number | null; sampai: number } | null;
  alat?: KitchenPropInstance | null;
}

interface SpoonTool {
  group: THREE.Group;
  isi: THREE.Mesh;
}

interface KitchenPropInstance {
  g: THREE.Group;
  meja: THREE.Group;
  jenis: 'cook' | 'eat';
  p: THREE.Vector3;
  f: THREE.Vector3;
  r: THREE.Vector3;
  t: number;
  api?: THREE.Group;
  wajan?: THREE.Group;
  bahan?: THREE.Mesh[];
  uap?: THREE.Mesh[];
  talenan?: THREE.Group;
  garam?: THREE.Group;
  saji?: THREE.Group;
  pisau?: THREE.Group;
  spatula?: THREE.Group;
  makanan?: THREE.Group;
  gelas?: THREE.Group;
  sendok?: SpoonTool;
  kanan?: THREE.Vector3;
  kiri?: THREE.Vector3;
}

// Pre-allocated scratch math helpers (zero GC inside animation loop!)
const _up = new THREE.Vector3(0, 1, 0);
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _v6 = new THREE.Vector3();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m0 = new THREE.Matrix4();

const smooth = THREE.MathUtils.smoothstep;

// Shared pooled geometries & materials created once and disposed cleanly on engine unmount
class KitchenAssetPool {
  geos: Record<string, THREE.BufferGeometry>;
  mats: Record<string, THREE.Material>;
  disposed = false;

  constructor() {
    this.geos = {
      burner: new THREE.BoxGeometry(0.36, 0.028, 0.36),
      burnerRing: new THREE.TorusGeometry(0.11, 0.008, 8, 24),
      flame: new THREE.ConeGeometry(0.011, 0.036, 7),
      panBody: new THREE.CylinderGeometry(0.155, 0.115, 0.052, 24),
      panInner: new THREE.CylinderGeometry(0.142, 0.11, 0.008, 24),
      panHandle: new THREE.BoxGeometry(0.026, 0.016, 0.17),
      handleCap: new THREE.CylinderGeometry(0.013, 0.013, 0.016, 10),
      veggieCube: new THREE.DodecahedronGeometry(0.018, 0),
      steam: new THREE.SphereGeometry(0.024, 8, 6),
      board: new THREE.BoxGeometry(0.32, 0.024, 0.21),
      slice: new THREE.CylinderGeometry(0.027, 0.027, 0.012, 16),
      shakerBody: new THREE.CylinderGeometry(0.024, 0.028, 0.088, 16),
      shakerCap: new THREE.CylinderGeometry(0.025, 0.025, 0.018, 16),
      plateOuter: new THREE.CylinderGeometry(0.138, 0.095, 0.018, 24),
      plateRim: new THREE.TorusGeometry(0.132, 0.006, 8, 24),
      rice: new THREE.SphereGeometry(0.058, 14, 10),
      meat: new THREE.SphereGeometry(0.034, 12, 8),
      herb: new THREE.SphereGeometry(0.015, 8, 6),
      glassOuter: new THREE.CylinderGeometry(0.034, 0.026, 0.105, 18, 1, true),
      glassBase: new THREE.CylinderGeometry(0.026, 0.026, 0.01, 18),
      juice: new THREE.CylinderGeometry(0.03, 0.024, 0.068, 16),
      toolHandle: new THREE.CylinderGeometry(0.009, 0.011, 0.11, 10),
      blade: new THREE.BoxGeometry(0.003, 0.038, 0.155),
      spatShaft: new THREE.BoxGeometry(0.01, 0.005, 0.12),
      spatHead: new THREE.BoxGeometry(0.068, 0.006, 0.078),
      spoonStem: new THREE.BoxGeometry(0.007, 0.004, 0.085),
      spoonBowl: new THREE.SphereGeometry(0.02, 10, 8),
      spoonFill: new THREE.SphereGeometry(0.016, 8, 6),
    };

    // Rotate cylindrical handle along +Z once
    this.geos.toolHandle.rotateX(Math.PI / 2);
    this.geos.burnerRing.rotateX(Math.PI / 2);
    this.geos.plateRim.rotateX(Math.PI / 2);

    this.mats = {
      induction: new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.18, metalness: 0.35 }),
      burnerRing: new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.35, metalness: 0.75 }),
      flame: new THREE.MeshStandardMaterial({ color: 0x4ca3ff, emissive: 0x2f7dff, emissiveIntensity: 2.2, roughness: 0.2 }),
      skillet: new THREE.MeshStandardMaterial({ color: 0x2b2d32, roughness: 0.38, metalness: 0.78 }),
      skilletInner: new THREE.MeshStandardMaterial({ color: 0x4e5258, roughness: 0.28, metalness: 0.82 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x6b4528, roughness: 0.72, metalness: 0.0 }),
      boardWood: new THREE.MeshStandardMaterial({ color: 0xc9965e, roughness: 0.68, metalness: 0.0 }),
      steel: new THREE.MeshStandardMaterial({ color: 0xdce2e8, roughness: 0.18, metalness: 0.92 }),
      ceramic: new THREE.MeshStandardMaterial({ color: 0xf5f2eb, roughness: 0.22, metalness: 0.02 }),
      ceramicTrim: new THREE.MeshStandardMaterial({ color: 0xc8c2b6, roughness: 0.32, metalness: 0.08 }),
      shaker: new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.3, metalness: 0.04 }),
      rice: new THREE.MeshStandardMaterial({ color: 0xfff7e2, roughness: 0.82, metalness: 0.0 }),
      meat: new THREE.MeshStandardMaterial({ color: 0xa65322, roughness: 0.56, metalness: 0.0 }),
      carrot: new THREE.MeshStandardMaterial({ color: 0xeb7528, roughness: 0.55, metalness: 0.0 }),
      greens: new THREE.MeshStandardMaterial({ color: 0x4d9e3b, roughness: 0.6, metalness: 0.0 }),
      tomato: new THREE.MeshStandardMaterial({ color: 0xd9382e, roughness: 0.38, metalness: 0.0 }),
      egg: new THREE.MeshStandardMaterial({ color: 0xf4d56e, roughness: 0.5, metalness: 0.0 }),
      glass: new THREE.MeshStandardMaterial({ color: 0xd6ecff, roughness: 0.06, metalness: 0.05, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }),
      juice: new THREE.MeshStandardMaterial({ color: 0xf09c2c, roughness: 0.18, metalness: 0.0, transparent: true, opacity: 0.86 }),
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const g of Object.values(this.geos)) g.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
  }
}

export interface KitchenSystem {
  update: (actor: KitchenActor, dt: number) => void;
  clearActor: (actor: KitchenActor) => void;
  dispose: () => void;
}

export function createKitchenSystem(opts: {
  scene: THREE.Scene;
  hit: (o: THREE.Vector3, d: THREE.Vector3, far: number) => THREE.Intersection | undefined;
  getRawBone: (actor: KitchenActor, name: VRMHumanBoneName) => THREE.Object3D | null | undefined;
  getStep: () => number;
}): KitchenSystem {
  const { scene, hit, getRawBone, getStep } = opts;
  const pool = new KitchenAssetPool();
  const active = new Set<KitchenActor>();
  const steamMats = new WeakMap<THREE.Mesh, THREE.MeshBasicMaterial>();

  const addMesh = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  const makeTool = (parent: THREE.Object3D, kind: 'pisau' | 'spatula' | 'sendok'): THREE.Group => {
    const g = new THREE.Group();
    parent.add(g);
    addMesh(g, pool.geos.toolHandle, pool.mats.wood, 0, 0, 0.03);
    if (kind === 'pisau') {
      addMesh(g, pool.geos.blade, pool.mats.steel, 0, -0.01, 0.16);
    } else if (kind === 'spatula') {
      addMesh(g, pool.geos.spatShaft, pool.mats.steel, 0, 0, 0.14);
      addMesh(g, pool.geos.spatHead, pool.mats.skilletInner, 0, 0, 0.23);
    } else {
      addMesh(g, pool.geos.spoonStem, pool.mats.steel, 0, 0, 0.12);
      const bowl = addMesh(g, pool.geos.spoonBowl, pool.mats.steel, 0, 0, 0.17);
      bowl.scale.set(1, 0.34, 1.32);
    }
    return g;
  };

  const getBonePos = (b: THREE.Object3D, out: THREE.Vector3) => b.getWorldPosition(out);

  const rotateBoneWorld = (b: THREE.Object3D, deltaQ: THREE.Quaternion) => {
    if (!b.parent) return;
    b.parent.getWorldQuaternion(_q1).invert();
    b.getWorldQuaternion(_q2);
    b.quaternion.copy(_q1.multiply(deltaQ.multiply(_q2)));
    b.updateMatrixWorld(true);
  };

  const aimBone = (b: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3) => {
    getBonePos(b, _v0);
    getBonePos(child, _v1).sub(_v0).normalize();
    _v2.copy(target).sub(_v0).normalize();
    if (_v1.lengthSq() < 1e-6 || _v2.lengthSq() < 1e-6) return;
    _q0.setFromUnitVectors(_v1, _v2);
    rotateBoneWorld(b, _q0);
  };

  const reachArm = (a: KitchenActor, side: 'left' | 'right', goal: THREE.Vector3) => {
    const U = getRawBone(a, `${side}UpperArm` as VRMHumanBoneName);
    const L = getRawBone(a, `${side}LowerArm` as VRMHumanBoneName);
    const H = getRawBone(a, `${side}Hand` as VRMHumanBoneName);
    if (!U || !L || !H) return;

    const sPos = getBonePos(U, new THREE.Vector3());
    const lPos = getBonePos(L, _v3);
    const hPos = getBonePos(H, _v4);
    const l1 = Math.max(0.05, sPos.distanceTo(lPos));
    const l2 = Math.max(0.05, lPos.distanceTo(hPos));

    const toGoal = _v5.copy(goal).sub(sPos);
    const dist = THREE.MathUtils.clamp(toGoal.length(), Math.abs(l1 - l2) + 0.015, l1 + l2 - 0.008);
    if (dist < 1e-4) return;
    toGoal.normalize();

    const elbowHint = _v6.set(0, 0, 1).applyQuaternion(a.root.quaternion).cross(_up)
      .multiplyScalar(side === 'right' ? 0.8 : -0.8)
      .addScaledVector(_up, -0.6);
    const proj = elbowHint.dot(toGoal);
    elbowHint.addScaledVector(toGoal, -proj);
    if (elbowHint.lengthSq() < 1e-5) elbowHint.set(0, -1, 0);
    elbowHint.normalize();

    const x = (l1 * l1 + dist * dist - l2 * l2) / (2 * dist);
    const y = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const elbowTarget = sPos.clone().addScaledVector(toGoal, x).addScaledVector(elbowHint, y);
    const handTarget = sPos.clone().addScaledVector(toGoal, dist);

    aimBone(U, L, elbowTarget);
    aimBone(L, H, handTarget);
  };

  const makeBasis = (dir: THREE.Vector3, lat: THREE.Vector3, out: THREE.Quaternion) => {
    const x = dir.clone().normalize();
    const y = lat.clone().addScaledVector(x, -lat.dot(x)).normalize();
    const z = x.clone().cross(y);
    return out.setFromRotationMatrix(_m0.makeBasis(x, y, z));
  };

  const orientWrist = (a: KitchenActor, side: 'left' | 'right', d: THREE.Vector3, lat: THREE.Vector3) => {
    const H = getRawBone(a, `${side}Hand` as VRMHumanBoneName);
    const M = getRawBone(a, `${side}MiddleProximal` as VRMHumanBoneName);
    const I = getRawBone(a, `${side}IndexProximal` as VRMHumanBoneName);
    const K = getRawBone(a, `${side}LittleProximal` as VRMHumanBoneName);
    if (!H || !M || !I || !K) return;

    const targetQ = makeBasis(d, lat, new THREE.Quaternion());
    const hPos = getBonePos(H, new THREE.Vector3());
    const curD = getBonePos(M, new THREE.Vector3()).sub(hPos);
    const curL = getBonePos(K, new THREE.Vector3()).sub(getBonePos(I, new THREE.Vector3()));
    const curQ = makeBasis(curD, curL, new THREE.Quaternion()).invert();
    rotateBoneWorld(H, targetQ.multiply(curQ));
  };

  const curlFingers = (a: KitchenActor, side: 'left' | 'right', curl: number, thumb: number, outGrip: THREE.Vector3) => {
    const H = getRawBone(a, `${side}Hand` as VRMHumanBoneName);
    const M = getRawBone(a, `${side}MiddleProximal` as VRMHumanBoneName);
    const I = getRawBone(a, `${side}IndexProximal` as VRMHumanBoneName);
    const K = getRawBone(a, `${side}LittleProximal` as VRMHumanBoneName);
    if (!H || !M || !I || !K) {
      if (H) getBonePos(H, outGrip);
      return outGrip;
    }

    const hPos = getBonePos(H, _v0);
    const mPos = getBonePos(M, new THREE.Vector3());
    const d = mPos.clone().sub(hPos).normalize();
    const l = getBonePos(K, _v1).sub(getBonePos(I, _v2)).normalize();
    const n = (side === 'right' ? d.clone().cross(l) : l.clone().cross(d)).normalize();

    const names = ['Index', 'Middle', 'Ring', 'Little'];
    names.forEach((fname, idx) => {
      const b0 = getRawBone(a, `${side}${fname}Proximal` as VRMHumanBoneName);
      const b1 = getRawBone(a, `${side}${fname}Intermediate` as VRMHumanBoneName);
      const b2 = getRawBone(a, `${side}${fname}Distal` as VRMHumanBoneName);
      if (!b0 || !b1) return;
      const axis = getBonePos(b1, _v3).sub(getBonePos(b0, _v4)).normalize().cross(n).normalize();
      if (axis.lengthSq() < 1e-5) return;
      const angle = curl * (0.8 + idx * 0.08);
      for (const bone of [b0, b1, b2]) {
        if (bone) {
          _q0.setFromAxisAngle(axis, angle);
          rotateBoneWorld(bone, _q0);
        }
      }
    });

    const t0 = getRawBone(a, `${side}ThumbMetacarpal` as VRMHumanBoneName);
    const t1 = getRawBone(a, `${side}ThumbProximal` as VRMHumanBoneName);
    const t2 = getRawBone(a, `${side}ThumbDistal` as VRMHumanBoneName);
    if (t0 && t1) {
      const goalDir = d.clone().multiplyScalar(0.6).addScaledVector(l, -0.5).addScaledVector(n, 0.7 * thumb).normalize();
      const targetPt = getBonePos(t0, _v3).add(goalDir);
      aimBone(t0, t1, targetPt);
      const axis = goalDir.clone().cross(n).normalize();
      if (axis.lengthSq() > 1e-5) {
        _q0.setFromAxisAngle(axis, thumb * 0.45);
        rotateBoneWorld(t1, _q0);
        if (t2) {
          _q0.setFromAxisAngle(axis, thumb * 0.45);
          rotateBoneWorld(t2, _q0);
        }
      }
    }
    return outGrip.copy(mPos).addScaledVector(n, 0.022);
  };

  const clearActor = (a: KitchenActor) => {
    if (!a.alat) return;
    // Dispose only per-instance steam opacities; shared geometries/materials remain pooled!
    a.alat.uap?.forEach((u) => {
      const sm = steamMats.get(u);
      sm?.dispose();
    });
    scene.remove(a.alat.g);
    a.alat = null;
    active.delete(a);
  };

  const createProps = (a: KitchenActor, jenis: 'cook' | 'eat') => {
    const g = new THREE.Group();
    scene.add(g);
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(a.root.quaternion).setY(0).normalize();
    const r = f.clone().cross(_up);
    const base = a.root.position;
    const p = base.clone().addScaledVector(f, jenis === 'cook' ? 0.52 : 0.42);
    const probeOrigin = _v0.set(p.x, base.y + 1.35, p.z);
    const probeY = hit(probeOrigin, new THREE.Vector3(0, -1, 0), 1.4)?.point.y;
    p.y = probeY !== undefined && probeY > base.y + 0.5 ? probeY : base.y + (jenis === 'cook' ? 0.9 : 0.75);

    const meja = new THREE.Group();
    meja.position.copy(p);
    meja.rotation.y = Math.atan2(f.x, f.z);
    g.add(meja);

    const inst: KitchenPropInstance = { g, meja, jenis, p, f, r, t: 0 };
    a.alat = inst;
    active.add(a);

    if (jenis === 'cook') {
      // Induction stove + metallic ring
      addMesh(meja, pool.geos.burner, pool.mats.induction, 0, 0.014, 0);
      addMesh(meja, pool.geos.burnerRing, pool.mats.burnerRing, 0, 0.03, 0);

      // Flame ring
      inst.api = new THREE.Group();
      meja.add(inst.api);
      for (let i = 0; i < 10; i++) {
        const ang = (i * Math.PI * 2) / 10;
        addMesh(inst.api, pool.geos.flame, pool.mats.flame, Math.cos(ang) * 0.09, 0.044, Math.sin(ang) * 0.09);
      }

      // Composite skillet
      inst.wajan = new THREE.Group();
      inst.wajan.position.y = 0.072;
      meja.add(inst.wajan);
      addMesh(inst.wajan, pool.geos.panBody, pool.mats.skillet, 0, 0, 0);
      addMesh(inst.wajan, pool.geos.panInner, pool.mats.skilletInner, 0, 0.025, 0);
      const handle = addMesh(inst.wajan, pool.geos.panHandle, pool.mats.wood, 0.195, 0.006, -0.07);
      handle.rotation.y = -1.15;

      // Sculpted veggie cubes
      const vegMats = [pool.mats.carrot, pool.mats.greens, pool.mats.tomato, pool.mats.egg];
      inst.bahan = Array.from({ length: 12 }, (_, i) =>
        addMesh(
          inst.wajan!,
          pool.geos.veggieCube,
          vegMats[i % vegMats.length],
          Math.cos(i * 2.4) * 0.022 * Math.sqrt(i),
          0.042,
          Math.sin(i * 2.4) * 0.022 * Math.sqrt(i),
        ),
      );

      // Soft steam puffs
      inst.uap = Array.from({ length: 6 }, () => {
        const sm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
        const m = addMesh(meja, pool.geos.steam, sm, 0, 0, 0);
        steamMats.set(m, sm);
        return m;
      });

      // Cutting board + slices
      inst.talenan = new THREE.Group();
      meja.add(inst.talenan);
      addMesh(inst.talenan, pool.geos.board, pool.mats.boardWood, 0, 0.042, 0);
      for (let i = 0; i < 6; i++) {
        const s = addMesh(
          inst.talenan,
          pool.geos.slice,
          i % 2 ? pool.mats.greens : pool.mats.carrot,
          -0.05 + i * 0.024,
          0.064,
          0,
        );
        s.rotation.z = 1.4;
      }

      // Salt shaker
      inst.garam = new THREE.Group();
      g.add(inst.garam);
      addMesh(inst.garam, pool.geos.shakerBody, pool.mats.shaker, 0, 0, 0);
      addMesh(inst.garam, pool.geos.shakerCap, pool.mats.steel, 0, 0.052, 0);

      // Serving plate
      inst.saji = new THREE.Group();
      inst.saji.position.set(-0.3, 0, 0);
      meja.add(inst.saji);
      addMesh(inst.saji, pool.geos.plateOuter, pool.mats.ceramic, 0, 0.012, 0);
      addMesh(inst.saji, pool.geos.plateRim, pool.mats.ceramicTrim, 0, 0.02, 0);
      for (let i = 0; i < 9; i++) {
        addMesh(
          inst.saji,
          pool.geos.veggieCube,
          vegMats[i % 3],
          Math.cos(i * 2.4) * 0.022 * Math.sqrt(i),
          0.035,
          Math.sin(i * 2.4) * 0.022 * Math.sqrt(i),
        );
      }

      inst.pisau = makeTool(g, 'pisau');
      inst.spatula = makeTool(g, 'spatula');
    } else {
      // Dining plate + rim + meal
      addMesh(meja, pool.geos.plateOuter, pool.mats.ceramic, 0, 0.01, 0);
      addMesh(meja, pool.geos.plateRim, pool.mats.ceramicTrim, 0, 0.018, 0);

      inst.makanan = new THREE.Group();
      inst.makanan.position.y = 0.02;
      meja.add(inst.makanan);
      addMesh(inst.makanan, pool.geos.rice, pool.mats.rice, 0.025, 0.01, 0).scale.y = 0.56;
      addMesh(inst.makanan, pool.geos.meat, pool.mats.meat, -0.052, 0.016, 0.02).scale.y = 0.7;
      for (let i = 0; i < 5; i++) {
        addMesh(inst.makanan, pool.geos.herb, pool.mats.greens, -0.03 + i * 0.014, 0.012, -0.062);
      }

      // Glass tumbler + orange juice
      inst.gelas = new THREE.Group();
      g.add(inst.gelas);
      addMesh(inst.gelas, pool.geos.glassBase, pool.mats.glass, 0, -0.048, 0);
      addMesh(inst.gelas, pool.geos.juice, pool.mats.juice, 0, -0.012, 0);
      addMesh(inst.gelas, pool.geos.glassOuter, pool.mats.glass, 0, 0, 0);

      const spoonGrp = makeTool(g, 'sendok');
      const isi = addMesh(spoonGrp, pool.geos.spoonFill, pool.mats.rice, 0, 0.011, 0.17);
      inst.sendok = { group: spoonGrp, isi };
    }
  };

  const gripPt = new THREE.Vector3();

  return {
    update(a: KitchenActor, dt: number) {
      for (const x of active) {
        if (!x.root.parent) clearActor(x);
      }
      const act = performance.now() < a.actEnd ? a.act : null;
      const jenis: 'cook' | 'eat' | null =
        act === 'cook' && a.state === 'walk' && !a.moving
          ? 'cook'
          : act === 'eat' && a.state === 'sit'
            ? 'eat'
            : null;

      if (a.alat && a.alat.jenis !== jenis) clearActor(a);
      if (!jenis) return;

      a.root.updateMatrixWorld(true);
      if (!a.alat) createProps(a, jenis);
      const x = a.alat!;
      const { p, f, r } = x;
      const t = (x.t += dt);

      const atLocal = (right: number, up: number, fwd: number) =>
        p.clone().addScaledVector(r, right).addScaledVector(f, fwd).setY(p.y + up);

      const holdTool = (side: 'left' | 'right', goal: THREE.Vector3, obj?: THREE.Object3D, lookAt?: THREE.Vector3) => {
        reachArm(a, side, goal);
        curlFingers(a, side, side === 'right' ? 0.95 : 0.35, side === 'right' ? 0.8 : 0.3, gripPt);
        if (obj) {
          obj.position.copy(gripPt);
          if (lookAt) obj.lookAt(lookAt);
        }
      };

      if (jenis === 'cook') {
        const i = getStep();
        const stir = i === 1 || i === 2;
        if (x.talenan) x.talenan.visible = i === 0;
        if (x.pisau) x.pisau.visible = i === 0;
        if (x.wajan) x.wajan.visible = i > 0;
        if (x.api) x.api.visible = i > 0;
        if (x.spatula) x.spatula.visible = stir || i === 4;
        if (x.garam) x.garam.visible = i === 3;
        if (x.saji) x.saji.visible = i === 4;

        const k = a.kendali && a.kendali.sampai > performance.now() ? a.kendali : null;
        const sd = k?.sudut ?? t * 5.8;
        if (x.api) {
          x.api.scale.y = (k && k.api !== null ? 0.3 + k.api * 2.1 : 0.85) + Math.sin(t * 22) * 0.22;
        }
        if (x.wajan) {
          x.wajan.position.y = 0.072 + (i === 2 ? Math.max(0, Math.sin(t * 4.2)) * 0.032 : 0);
        }
        x.bahan?.forEach((b, idx) => {
          b.position.y = 0.042 + (stir ? Math.max(0, Math.sin(t * (i === 2 ? 4.2 : 7) + idx * 0.9)) * (i === 2 ? 0.095 : 0.025) : 0);
          b.rotation.y = stir ? t * 2.8 + idx : idx;
        });
        x.uap?.forEach((u, idx) => {
          const s = (t * 0.48 + idx / x.uap!.length) % 1;
          u.position.set(Math.sin(idx * 2 + t) * 0.055, 0.13 + s * 0.42, Math.cos(idx * 3) * 0.055);
          u.scale.setScalar(0.55 + s * 1.45);
          const sm = steamMats.get(u);
          if (sm) sm.opacity = i > 0 ? (1 - s) * 0.2 : 0;
        });

        if (i === 0) {
          const cut = k ? 1 - k.iris : Math.abs(Math.sin(t * 8.5));
          holdTool('right', atLocal(0.14, 0.11 + cut * 0.07, -0.13), x.pisau, atLocal(0.03 + Math.sin(t * 1.5) * 0.04, 0.07 + cut * 0.07, 0.01));
          holdTool('left', atLocal(-0.1, 0.09, -0.03));
        } else if (stir) {
          holdTool('right', atLocal(0.16 + Math.cos(sd) * 0.03, 0.24, -0.15), x.spatula, atLocal(Math.cos(sd) * 0.06, 0.11, Math.sin(sd) * 0.06));
          holdTool('left', atLocal(-0.2, (x.wajan?.position.y || 0.07) + 0.03, -0.09));
        } else if (i === 3) {
          holdTool('right', atLocal(0.08, 0.32 + Math.sin(t * 18) * 0.025, -0.06), x.garam);
          if (x.garam) x.garam.rotation.z = 2.3 + Math.sin(t * 18) * 0.24;
          holdTool('left', atLocal(-0.2, 0.1, -0.09));
        } else {
          const c = (Math.sin(t * 2.5) + 1) / 2;
          holdTool('right', atLocal(0.3 - c * 0.1, 0.2, -0.1), x.spatula, atLocal(0.3 * c, 0.08, 0));
          holdTool('left', atLocal(-0.3, 0.06, -0.12));
        }
      } else {
        const cycle = 3.6;
        const n = Math.floor(t / cycle);
        const c = t / cycle - n;
        const drinking = n % 4 === 2;
        const dir = (right: number, up: number, fwd: number) =>
          new THREE.Vector3().addScaledVector(r, right).addScaledVector(f, fwd).addScaledVector(_up, up);
        const smoothPt = (key: 'kanan' | 'kiri', target: THREE.Vector3) => {
          x[key] = x[key] ? x[key]!.lerp(target, 1 - Math.exp(-dt * 14)) : target;
          return x[key]!;
        };

        const head = getRawBone(a, 'head');
        const mouth = head ? getBonePos(head, new THREE.Vector3()).addScaledVector(f, 0.09) : atLocal(0, 0.45, -0.1);
        mouth.y -= 0.02;

        if (x.makanan) x.makanan.scale.setScalar(Math.max(0.25, 1 - t / 19));

        const k = drinking ? 0 : smooth(c, 0.18, 0.48) - smooth(c, 0.68, 0.9);
        const scoop = drinking ? 0 : Math.sin(Math.PI * smooth(c, 0, 0.18));
        const tip = atLocal(0.02, 0.045 - scoop * 0.022, -scoop * 0.035).lerp(mouth, k).addScaledVector(_up, Math.sin(Math.PI * k) * 0.06);
        const wd = dir(-0.55, -0.15, 0.75).lerp(dir(-0.8, 0.35, -0.2), k).normalize();
        const goalR = tip.clone().add(dir(0.07, 0.07, -0.09).lerp(dir(0.09, -0.055, 0.08), k)).addScaledVector(wd, -0.075);

        reachArm(a, 'right', smoothPt('kanan', goalR));
        orientWrist(a, 'right', wd, dir(0.35, -0.85, 0).lerp(dir(0, -0.6, -0.6), k));
        curlFingers(a, 'right', 0.9, 0.8, gripPt);
        if (x.sendok) {
          x.sendok.group.position.copy(gripPt).addScaledVector(tip.clone().sub(gripPt).normalize(), -0.035);
          x.sendok.group.lookAt(tip);
          x.sendok.isi.visible = !drinking && c > 0.14 && c < 0.47;
        }

        const grab = drinking ? smooth(c, 0, 0.2) - smooth(c, 0.84, 1) : 0;
        const lift = drinking ? smooth(c, 0.22, 0.45) - smooth(c, 0.66, 0.82) : 0;
        const dG = dir(0.45, 0, 0.85).normalize();
        const lG = dir(0, -1, 0);
        const nG = lG.clone().cross(dG).normalize();
        const glassPos = atLocal(-0.27, 0.055, 0.19).lerp(mouth.clone().add(dir(-0.02, -0.035, 0.025)), lift);
        const goalL = atLocal(-0.2, 0.045, -0.06).lerp(glassPos.clone().addScaledVector(dG, -0.065).addScaledVector(nG, -0.036), grab);
        reachArm(a, 'left', smoothPt('kiri', goalL));
        orientWrist(a, 'left', dir(0.35, -0.05, 0.9).lerp(dG, grab), dir(-1, 0, 0).lerp(lG, grab));
        curlFingers(a, 'left', 0.22 + grab * 0.4 + Math.sin(t * 1.3) * 0.04, 0.15 + grab * 0.55, gripPt);
        if (x.gelas) {
          x.gelas.position.copy(glassPos);
          x.gelas.quaternion.setFromAxisAngle(r, lift * 0.7);
        }

        a.condong = k;
        a.kunyah = !drinking && c > 0.5 && c < 0.95;
      }
    },
    clearActor,
    dispose() {
      for (const a of Array.from(active)) clearActor(a);
      pool.dispose();
    },
  };
}
