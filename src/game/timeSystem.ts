// Dynamic time-of-day lighting system with procedural sky dome & single shadow-caster budget
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { resolveTimeOfDay } from './logic';
import { applyPoolWaterShader, createAtmosphericSkyDome, type SkyController } from './shaders';
import type { TimePreset } from './types';

type TimeName = 'pagi' | 'siang' | 'sore' | 'malam';

interface TimePalette {
  tint: string;
  sun: [string, number];
  dir: [number, number, number];
  hemi: [string, string, number];
  env: number;
  glow: number;
  lamp: number;
  lampColor: string;
  exp: number;
  zenith: string;
  horizon: string;
  cloudOpacity: number;
  starStrength: number;
  caustic: number;
  fogColor: string;
  fogDensity: number;
}

const PALETTES: Record<TimeName, TimePalette> = {
  pagi: {
    tint: '#ffe2c2',
    sun: ['#ffc27c', 2.0],
    dir: [1, 0.42, 0.48],
    hemi: ['#ffe2c4', '#5c4b3c', 0.62],
    env: 0.44,
    glow: 0.42,
    lamp: 1.2,
    lampColor: '#ffd9b0',
    exp: 0.92,
    zenith: '#648ec4',
    horizon: '#f7d3af',
    cloudOpacity: 0.44,
    starStrength: 0.0,
    caustic: 0.36,
    fogColor: '#e8ceb6',
    fogDensity: 0.0085,
  },
  siang: {
    tint: '#ffffff',
    sun: ['#fff6e8', 2.3],
    dir: [0.3, 1.0, 0.28],
    hemi: ['#dceaff', '#635648', 0.68],
    env: 0.48,
    glow: 0.45,
    lamp: 1.0,
    lampColor: '#fff8ec',
    exp: 0.95,
    zenith: '#4c88d6',
    horizon: '#cfe5fa',
    cloudOpacity: 0.42,
    starStrength: 0.0,
    caustic: 0.52,
    fogColor: '#c9e1f7',
    fogDensity: 0.007,
  },
  sore: {
    tint: '#ffd5a4',
    sun: ['#ffb86c', 2.1],
    dir: [-0.95, 0.38, 0.58],
    hemi: ['#cad6f5', '#5a4636', 0.58],
    env: 0.44,
    glow: 0.38,
    lamp: 2.8,
    lampColor: '#ffc88a',
    exp: 0.94,
    zenith: '#5468a2',
    horizon: '#f2be8c',
    cloudOpacity: 0.48,
    starStrength: 0.08,
    caustic: 0.34,
    fogColor: '#dfc0a0',
    fogDensity: 0.009,
  },
  malam: {
    tint: '#adc0ec',
    sun: ['#9eb8f2', 0.55],
    dir: [0.42, 0.82, -0.45],
    hemi: ['#4b65a6', '#231b26', 0.48],
    env: 0.34,
    glow: 0.28,
    lamp: 9.5,
    lampColor: '#ffc278',
    exp: 1.02,
    zenith: '#0a1230',
    horizon: '#243568',
    cloudOpacity: 0.2,
    starStrength: 1.0,
    caustic: 0.26,
    fogColor: '#1a274d',
    fogDensity: 0.0095,
  },
};

// Carefully budget 5 unshadowed warm interior PointLights (eliminates 36 cube-face shadow maps!)
const INTERIOR_LAMPS: [number, number, number][] = [
  [4.0, 2.35, -5.0],
  [-1.3, 2.35, -2.7],
  [-4.6, 2.35, -3.0],
  [-4.2, 4.9, -2.5],
  [3.9, 4.9, -0.8],
];

export interface TimeController {
  lamps: THREE.PointLight[];
  sky: SkyController;
  getPreset: () => TimePreset;
  getActiveName: () => TimeName;
  setPreset: (preset: TimePreset) => void;
  apply: () => void;
  bakeEnvironmentOnce: () => void;
  dispose: () => void;
}

export function createTimeSystem(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  sun: THREE.DirectionalLight,
  hemi: THREE.HemisphereLight,
  uTime: { value: number },
  onChange?: (name: TimeName) => void,
): TimeController {
  let preset: TimePreset = 'auto';
  const param = new URLSearchParams(window.location.search).get('waktu');
  if (param === 'pagi' || param === 'siang' || param === 'sore' || param === 'malam') {
    preset = param;
  }

  let activeName: TimeName = resolveTimeOfDay(preset, new Date().getHours());
  const uCaustic = { value: 0.4 };
  const sky = createAtmosphericSkyDome(uTime);
  scene.add(sky.mesh);

  const fog = new THREE.FogExp2(PALETTES[activeName].fogColor, PALETTES[activeName].fogDensity);
  scene.fog = fog;

  // Unshadowed warm interior lamps: silky smooth frame pacing on all GPUs & software WebGL!
  const lamps = INTERIOR_LAMPS.map((p) => {
    const l = new THREE.PointLight('#ffc278', 0, 10.5, 1.65);
    l.position.set(p[0], p[1], p[2]);
    l.castShadow = false;
    scene.add(l);
    return l;
  });

  // Fit tight directional shadow frustum to active house volume
  Object.assign(sun.shadow.camera, {
    left: -13,
    right: 13,
    top: 13,
    bottom: -13,
    near: 4,
    far: 70,
  });
  sun.shadow.camera.updateProjectionMatrix();

  let envRT: THREE.WebGLRenderTarget | null = null;
  const sunDirScratch = new THREE.Vector3();

  const bakeEnvironmentOnce = () => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const next = pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    pmrem.dispose();
    if (envRT) envRT.dispose();
    envRT = next;
    scene.environment = envRT.texture;
  };

  const apply = () => {
    activeName = resolveTimeOfDay(preset, new Date().getHours());
    const p = PALETTES[activeName];

    sun.color.set(p.sun[0]);
    sun.intensity = p.sun[1];
    sunDirScratch.set(p.dir[0], p.dir[1], p.dir[2]).normalize();
    sun.position.copy(sun.target.position).addScaledVector(sunDirScratch, 28);
    sun.shadow.needsUpdate = true;

    hemi.color.set(p.hemi[0]);
    hemi.groundColor.set(p.hemi[1]);
    hemi.intensity = p.hemi[2];

    for (const l of lamps) {
      l.intensity = p.lamp;
      l.color.set(p.lampColor);
    }

    renderer.toneMappingExposure = p.exp;
    scene.environmentIntensity = p.env;
    uCaustic.value = p.caustic;

    fog.color.set(p.fogColor);
    fog.density = p.fogDensity;
    scene.background = new THREE.Color(p.horizon);

    sky.update({
      zenith: p.zenith,
      horizon: p.horizon,
      sunColor: p.sun[0],
      sunDir: sunDirScratch,
      cloudOpacity: p.cloudOpacity,
      starStrength: p.starStrength,
    });

    scene.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      const mats = Array.isArray((o as THREE.Mesh).material)
        ? ((o as THREE.Mesh).material as THREE.Material[])
        : [(o as THREE.Mesh).material as THREE.Material];
      for (const m of mats) {
        if (!(m instanceof THREE.MeshStandardMaterial)) continue;
        if (/eau_piscine/i.test(m.name)) {
          applyPoolWaterShader(m, uTime, uCaustic);
          continue;
        }
        if (m.userData.baseGlow === undefined) {
          m.userData.baseGlow = m.emissiveIntensity;
        }
        if (m.userData.isWhiteEmissive === undefined) {
          m.userData.isWhiteEmissive = m.emissive.getHex() === 0xffffff;
        }
        if (m.userData.isWhiteEmissive) {
          m.emissive.set(p.tint);
        }
        m.emissiveIntensity = (m.userData.baseGlow as number) * p.glow;
      }
    });

    onChange?.(activeName);
  };

  bakeEnvironmentOnce();
  apply();

  const checkTimer = window.setInterval(() => {
    if (preset === 'auto' && resolveTimeOfDay('auto', new Date().getHours()) !== activeName) {
      apply();
    }
  }, 60_000);

  return {
    lamps,
    sky,
    getPreset: () => preset,
    getActiveName: () => activeName,
    setPreset(next: TimePreset) {
      preset = next;
      apply();
    },
    apply,
    bakeEnvironmentOnce,
    dispose() {
      window.clearInterval(checkTimer);
      sky.dispose();
      if (envRT) {
        envRT.dispose();
        envRT = null;
      }
      for (const l of lamps) scene.remove(l);
    },
  };
}
