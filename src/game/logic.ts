// Pure game logic, math helpers, validation, and auto-scaler (unit-testable with node:test)

export function normalizeRoomCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 20);
}

export function generateRoomCode(prefix = 'rumah'): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `${prefix}-${out}`;
}

export function cleanNick(raw: string): string {
  return String(raw || '')
    .replace(/[<>&"'`]/g, '')
    .trim()
    .slice(0, 16);
}

export function wrapAngle(rad: number): number {
  return Math.atan2(Math.sin(rad), Math.cos(rad));
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0) return current;
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0) return current;
  const diff = wrapAngle(target - current);
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export function quantize(n: number, decimals = 3): number {
  const m = Math.pow(10, decimals);
  return Math.round(n * m) / m;
}

export function smoothRtt(prev: number | null, sampleMs: number): number {
  const clamped = Math.max(0, Math.min(2000, Math.round(sampleMs)));
  if (prev === null) return clamped;
  return Math.round(prev * 0.72 + clamped * 0.28);
}

export function extractYouTubeId(input: string): string | null {
  const s = String(input || '').trim();
  const m = s.match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/);
  return m ? m[1] : null;
}

export function canPlayUnoCard(
  card: [string, string],
  top: [string, string],
  activeColor: string,
): boolean {
  if (!card || card.length < 2) return false;
  return card[0] === 'W' || card[0] === activeColor || card[1] === top[1];
}

export function resolveTimeOfDay(
  preset: 'auto' | 'pagi' | 'siang' | 'sore' | 'malam',
  hour: number,
): 'pagi' | 'siang' | 'sore' | 'malam' {
  if (preset !== 'auto') return preset;
  if (hour >= 5 && hour < 10) return 'pagi';
  if (hour >= 10 && hour < 15) return 'siang';
  if (hour >= 15 && hour < 18) return 'sore';
  return 'malam';
}

export function computeTvVolume(
  distance: number,
  dotFacing: number,
  occluded: boolean,
): number {
  const d = Math.max(1.5, distance);
  let v = 100 * Math.pow(1.5 / d, 1.3) * (0.85 + 0.15 * dotFacing);
  if (occluded) v *= 0.35;
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function kissBlendFactor(elapsedSec: number, durationSec = 7.07): number {
  const u = elapsedSec / durationSec;
  if (u <= 0 || u >= 1) return 0;
  const smooth = (x: number) => {
    const t = Math.max(0, Math.min(1, x));
    return t * t * (3 - 2 * t);
  };
  return smooth(u / 0.22) * smooth((1 - u) / 0.22);
}

// Quality auto-scaler with hysteresis to prevent frame thrashing
export interface QualityScalerState {
  tier: 0 | 1 | 2; // 0 = high, 1 = balanced, 2 = eco
  accumMs: number;
  frames: number;
  cooldownUntilMs: number;
}

export function createQualityScaler(initialTier: 0 | 1 | 2 = 0): QualityScalerState {
  return { tier: initialTier, accumMs: 0, frames: 0, cooldownUntilMs: 0 };
}

export function stepQualityScaler(
  state: QualityScalerState,
  deltaMs: number,
  nowMs: number,
  locked: boolean,
): boolean {
  if (locked || nowMs < state.cooldownUntilMs || deltaMs > 250 || deltaMs <= 0) {
    return false;
  }
  state.accumMs += deltaMs;
  state.frames += 1;
  if (state.accumMs < 3000) return false;

  const fps = (state.frames * 1000) / state.accumMs;
  state.accumMs = 0;
  state.frames = 0;

  if (fps < 42 && state.tier < 2) {
    state.tier = (state.tier + 1) as 0 | 1 | 2;
    state.cooldownUntilMs = nowMs + 6000;
    return true;
  }
  if (fps > 58 && state.tier > 0) {
    state.tier = (state.tier - 1) as 0 | 1 | 2;
    state.cooldownUntilMs = nowMs + 10000;
    return true;
  }
  return false;
}
