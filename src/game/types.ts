export type Gender = 'female' | 'male';
export type TimePreset = 'auto' | 'pagi' | 'siang' | 'sore' | 'malam';
export type QualityPreset = 'auto' | 'high' | 'balanced' | 'eco';
export type AvatarState = 'walk' | 'sit' | 'work' | 'sleep' | 'hug' | 'kiss' | 'kissed';
export type ActKind = 'cook' | 'eat' | 'card' | 'reach' | null;
export type IntimateKind = 'hug' | 'kiss' | 'cuddle';

export interface TvSpot {
  p: [number, number, number];
  n: [number, number, number];
  w: number;
}

export interface DoorSpot {
  p: [number, number, number];
  yaw: number;
}

export interface SpotsMap {
  tv?: TvSpot;
  [key: string]: TvSpot | DoorSpot | undefined;
}

export interface TvState {
  v: string;
  at: number;
  play: boolean;
  s: number;
}

export interface UnoCard {
  0: 'R' | 'G' | 'B' | 'Y' | 'W';
  1: string;
}

export interface UnoView {
  hand: [string, string][];
  other: number;
  top: [string, string];
  color: string;
  mine: boolean;
  win: boolean | null;
}

export interface CookState {
  i: number;
  score: number;
}

export interface MemoryItem {
  id: number;
  img?: string;
  text?: string;
  at: string;
  by?: string;
}

export interface PosePayload {
  t: 'pose';
  n: string;
  g: Gender;
  p: [number, number, number];
  yaw: number;
  lk: number;
  cl: boolean;
  sp: number;
  s: AvatarState;
  mv: boolean;
  act: ActKind;
  from?: number;
}

export interface NetMessage {
  t: string;
  [key: string]: unknown;
}

export interface HudSnapshot {
  screen: 'title' | 'loading' | 'playing';
  loadText: string;
  roomCode: string;
  myId: number;
  partnerConnected: boolean;
  partnerName: string;
  rttMs: number | null;
  connected: boolean;
  reconnecting: boolean;
  timePreset: TimePreset;
  activeTimeName: 'pagi' | 'siang' | 'sore' | 'malam';
  qualityPreset: QualityPreset;
  activeQualityTier: number;
  isSoftwareGl: boolean;
  workSeconds: number | null;
  state: AvatarState;
  hint: { icon: string; label: string } | null;
  inBedWithPartner: boolean;
  toast: { id: number; text: string; persistent: boolean; askKind?: IntimateKind } | null;
  pie: { title: string; items: { icon: string; label: string }[] } | null;
  panel:
    | null
    | { type: 'yt' }
    | { type: 'uno'; data: UnoView }
    | { type: 'cook'; data: CookState; isMine: boolean }
    | { type: 'album'; list: MemoryItem[] }
    | { type: 'setup'; tvWidth: number };
  fps: number;
  memGeos: number;
  memTex: number;
  drawCalls: number;
}
