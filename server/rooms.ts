// Server-authoritative real-time multiplayer room engine for Rumah Kita
import { normalizeRoomCode, cleanNick, canPlayUnoCard, quantize } from '../src/game/logic';

export type ServerSend = (msg: Record<string, unknown>) => void;

export interface RoomPlayer {
  id: 0 | 1;
  send: ServerSend;
  nick: string;
  gender: 'female' | 'male';
  lastPose: Record<string, unknown> | null;
  connectedAt: number;
}

interface UnoGame {
  d: [string, string][];
  h: [[string, string][], [string, string][]];
  top: [string, string];
  color: string;
  turn: 0 | 1;
  win: 0 | 1 | null;
}

export interface RoomState {
  code: string;
  map: string;
  players: [RoomPlayer | null, RoomPlayer | null];
  spots: Record<string, unknown>;
  doors: Record<string, boolean>;
  tv: { v: string; at: number; play: boolean; s: number } | null;
  uno: UnoGame | null;
  war: Partial<Record<0 | 1, number>> | null;
  cook: { i: number; score: number } | null;
  memories: Array<{ id: number; img?: string; text?: string; at: string; by?: string }>;
  emptySince: number | null;
}

const MAX_ROOMS = 200;
const MAX_MEMORIES = 20;
const MAX_IMG_BYTES = 180_000;
const ROOM_EMPTY_TTL_MS = 5 * 60 * 1000; // 5 minutes grace TTL on disconnect/reload

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function makeDeck(): [string, string][] {
  const d: [string, string][] = [];
  for (const c of ['R', 'G', 'B', 'Y']) {
    d.push([c, '0']);
    for (const v of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Skip', 'Balik', '+2']) {
      d.push([c, v], [c, v]);
    }
  }
  for (let i = 0; i < 4; i++) {
    d.push(['W', 'Warna'], ['W', '+4']);
  }
  return shuffle(d);
}

function createUno(): UnoGame {
  const d = makeDeck();
  const h: [[string, string][], [string, string][]] = [d.splice(0, 7), d.splice(0, 7)];
  const idx = d.findIndex((c) => c[0] !== 'W' && c[1].length === 1);
  const top = d.splice(idx >= 0 ? idx : 0, 1)[0];
  return { d, h, top, color: top[0], turn: 0, win: null };
}

function drawCards(g: UnoGame, p: 0 | 1, count: number): void {
  for (let i = 0; i < count; i++) {
    if (!g.d.length) g.d = makeDeck();
    const card = g.d.pop();
    if (card) g.h[p].push(card);
  }
}

function sanitizePose(m: Record<string, unknown>, id: 0 | 1): Record<string, unknown> | null {
  const p = Array.isArray(m.p) && m.p.length === 3 ? m.p : null;
  if (!p || p.some((x) => typeof x !== 'number' || !Number.isFinite(x))) return null;
  const g = m.g === 'male' ? 'male' : 'female';
  const allowedStates = ['walk', 'sit', 'work', 'sleep', 'hug', 'kiss', 'kissed'];
  const s = typeof m.s === 'string' && allowedStates.includes(m.s) ? m.s : 'walk';
  const allowedActs = ['cook', 'eat', 'card', 'reach'];
  const act = typeof m.act === 'string' && allowedActs.includes(m.act) ? m.act : null;

  return {
    t: 'pose',
    from: id,
    n: cleanNick(String(m.n || '')),
    g,
    p: [quantize(p[0], 3), quantize(p[1], 3), quantize(p[2], 3)],
    yaw: quantize(Number(m.yaw) || 0, 3),
    lk: quantize(Number(m.lk) || 0, 3),
    cl: Boolean(m.cl),
    sp: quantize(Math.max(0.5, Math.min(3.5, Number(m.sp) || 1.6)), 2),
    s,
    mv: Boolean(m.mv),
    act,
  };
}

export class RoomManager {
  private rooms = new Map<string, RoomState>();

  get roomCount(): number {
    return this.rooms.size;
  }

  getRoom(rawCode: string): RoomState | undefined {
    const code = normalizeRoomCode(rawCode);
    return this.rooms.get(code);
  }

  sweepExpired(now = Date.now()): number {
    let removed = 0;
    for (const [code, room] of this.rooms) {
      if (room.emptySince !== null && now - room.emptySince >= ROOM_EMPTY_TTL_MS) {
        this.rooms.delete(code);
        removed++;
      }
    }
    return removed;
  }

  private sendTo(room: RoomState, id: 0 | 1, msg: Record<string, unknown>): void {
    const p = room.players[id];
    if (!p) return;
    const packed = msg.tv && typeof msg.tv === 'object'
      ? { ...msg, age: Math.max(0, Date.now() - Number((msg.tv as { at: number }).at || Date.now())) }
      : msg;
    p.send(packed);
  }

  private broadcast(room: RoomState, msg: Record<string, unknown>, excludeId?: 0 | 1): void {
    if (excludeId !== 0) this.sendTo(room, 0, msg);
    if (excludeId !== 1) this.sendTo(room, 1, msg);
  }

  private broadcastUno(room: RoomState): void {
    const g = room.uno;
    if (!g) return;
    ([0, 1] as const).forEach((i) => {
      this.sendTo(room, i, {
        t: 'uno',
        hand: g.h[i],
        other: g.h[1 - i].length,
        top: g.top,
        color: g.color,
        mine: g.turn === i,
        win: g.win === null ? null : g.win === i,
      });
    });
  }

  join(
    rawCode: string,
    mapName: string,
    send: ServerSend,
    nick = '',
    gender: 'female' | 'male' = 'female',
  ): { ok: true; room: RoomState; id: 0 | 1 } | { ok: false; error: string } {
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      return { ok: false, error: 'Kode kamar tidak valid.' };
    }

    let room = this.rooms.get(code);
    if (!room) {
      if (this.rooms.size >= MAX_ROOMS) {
        this.sweepExpired();
        if (this.rooms.size >= MAX_ROOMS) {
          return { ok: false, error: 'Server kamar sedang penuh. Coba lagi sebentar.' };
        }
      }
      room = {
        code,
        map: mapName === 'Modern' ? 'Modern' : 'Modern',
        players: [null, null],
        spots: {},
        doors: {},
        tv: null,
        uno: null,
        war: null,
        cook: null,
        memories: [],
        emptySince: null,
      };
      this.rooms.set(code, room);
    }

    const slot: 0 | 1 | -1 = room.players[0] === null ? 0 : room.players[1] === null ? 1 : -1;
    if (slot === -1) {
      return { ok: false, error: 'Kamar sudah berisi dua orang.' };
    }

    room.emptySince = null;
    room.players[slot] = {
      id: slot,
      send,
      nick: cleanNick(nick),
      gender: gender === 'male' ? 'male' : 'female',
      lastPose: null,
      connectedAt: Date.now(),
    };

    const count = (room.players[0] ? 1 : 0) + (room.players[1] ? 1 : 0);

    this.sendTo(room, slot, {
      t: 'welcome',
      id: slot,
      code: room.code,
      map: room.map,
      spots: room.spots,
      tv: room.tv,
      doors: room.doors,
      cook: room.cook,
      serverTime: Date.now(),
    });
    this.sendTo(room, slot, { t: 'mems', list: room.memories });
    if (room.uno) {
      this.sendTo(room, slot, {
        t: 'uno',
        hand: room.uno.h[slot],
        other: room.uno.h[1 - slot].length,
        top: room.uno.top,
        color: room.uno.color,
        mine: room.uno.turn === slot,
        win: room.uno.win === null ? null : room.uno.win === slot,
      });
    }

    const otherId = (1 - slot) as 0 | 1;
    const otherPlayer = room.players[otherId];
    if (otherPlayer?.lastPose) {
      this.sendTo(room, slot, otherPlayer.lastPose);
    }

    this.broadcast(room, { t: 'count', n: count });
    return { ok: true, room, id: slot };
  }

  leave(room: RoomState, id: 0 | 1): void {
    if (!room.players[id]) return;
    room.players[id] = null;
    const remaining = (room.players[0] ? 1 : 0) + (room.players[1] ? 1 : 0);
    if (remaining === 0) {
      room.emptySince = Date.now();
    } else {
      this.broadcast(room, { t: 'left', from: id });
      this.broadcast(room, { t: 'count', n: remaining });
    }
  }

  handleMessage(room: RoomState, id: 0 | 1, raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const m = raw as Record<string, unknown>;
    const t = typeof m.t === 'string' ? m.t : '';
    const otherId = (1 - id) as 0 | 1;

    if (t === 'ping') {
      this.sendTo(room, id, { t: 'pong', ts: Number(m.ts) || 0, st: Date.now() });
      return;
    }

    if (t === 'pose') {
      const sanitized = sanitizePose(m, id);
      if (!sanitized) return;
      const p = room.players[id];
      if (p) {
        p.nick = sanitized.n as string;
        p.gender = sanitized.g as 'female' | 'male';
        p.lastPose = sanitized;
      }
      this.sendTo(room, otherId, sanitized);
      return;
    }

    if (t === 'spot') {
      const k = typeof m.k === 'string' ? m.k.slice(0, 32) : '';
      if (!k || !m.v || typeof m.v !== 'object') return;
      room.spots[k] = m.v;
      this.broadcast(room, { t: 'spots', spots: room.spots });
      return;
    }

    if (t === 'reset') {
      room.spots = {};
      this.broadcast(room, { t: 'spots', spots: {} });
      return;
    }

    if (t === 'door') {
      const k = typeof m.k === 'string' ? m.k.slice(0, 32) : '';
      if (!k) return;
      room.doors[k] = Boolean(m.open);
      this.sendTo(room, otherId, { t: 'door', k, open: room.doors[k], from: id });
      return;
    }

    if (t === 'tv') {
      const v = typeof m.v === 'string' ? m.v.slice(0, 16) : '';
      if (!/^[\w-]{11}$/.test(v)) return;
      const s = Math.max(0, Number(m.s) || 0);
      room.tv = { v, at: Date.now() - s * 1000, play: Boolean(m.play), s };
      this.broadcast(room, { t: 'tv', tv: room.tv });
      return;
    }

    if (t === 'mem') {
      const item = m.item as Record<string, unknown> | undefined;
      if (!item || typeof item !== 'object') return;
      const text = typeof item.text === 'string' ? item.text.trim().slice(0, 200) : undefined;
      const img =
        typeof item.img === 'string' &&
        item.img.startsWith('data:image/jpeg;base64,') &&
        item.img.length <= MAX_IMG_BYTES
          ? item.img
          : undefined;
      if (!text && !img) return;
      const at = typeof item.at === 'string' ? item.at.slice(0, 32) : new Date().toLocaleDateString('id-ID');
      const entry = {
        id: Date.now() + Math.floor(Math.random() * 1000),
        text,
        img,
        at,
        by: room.players[id]?.nick || undefined,
      };
      room.memories = [entry, ...room.memories].slice(0, MAX_MEMORIES);
      this.broadcast(room, { t: 'mems', list: room.memories });
      return;
    }

    if (t === 'memDel') {
      const targetId = Number(m.id);
      room.memories = room.memories.filter((x) => x.id !== targetId);
      this.broadcast(room, { t: 'mems', list: room.memories });
      return;
    }

    if (t === 'unoNew') {
      room.uno = createUno();
      this.broadcastUno(room);
      return;
    }

    if (t === 'unoPlay') {
      const g = room.uno;
      if (!g || g.turn !== id || g.win !== null) return;
      const i = Number(m.i);
      if (!Number.isInteger(i) || i < 0 || i >= g.h[id].length) return;
      const c = g.h[id][i];
      if (!canPlayUnoCard(c, g.top, g.color)) return;
      g.h[id].splice(i, 1);
      g.top = c;
      const chosen = String(m.color || 'R');
      g.color = c[0] === 'W' ? (['R', 'G', 'B', 'Y'].includes(chosen) ? chosen : 'R') : c[0];
      const extra = c[1] === '+2' ? 2 : c[1] === '+4' ? 4 : 0;
      if (extra) drawCards(g, otherId, extra);
      if (!g.h[id].length) {
        g.win = id;
      } else if (!extra && c[1] !== 'Skip' && c[1] !== 'Balik') {
        g.turn = otherId;
      }
      this.broadcastUno(room);
      return;
    }

    if (t === 'unoDraw') {
      const g = room.uno;
      if (!g || g.turn !== id || g.win !== null) return;
      drawCards(g, id, 1);
      g.turn = otherId;
      this.broadcastUno(room);
      return;
    }

    if (t === 'war') {
      room.war ??= {};
      room.war[id] ??= 2 + Math.floor(Math.random() * 13);
      if (room.war[0] !== undefined && room.war[1] !== undefined) {
        const v0 = room.war[0]!;
        const v1 = room.war[1]!;
        room.war = null;
        this.sendTo(room, 0, { t: 'war', me: v0, you: v1 });
        this.sendTo(room, 1, { t: 'war', me: v1, you: v0 });
      }
      return;
    }

    if (t === 'cook') {
      const i = Math.max(0, Math.min(5, Math.floor(Number(m.i) || 0)));
      const score = Math.max(0, Math.min(15, Math.floor(Number(m.score) || 0)));
      room.cook = { i, score };
      this.sendTo(room, otherId, { t: 'cook', i, score, from: id });
      return;
    }

    if (t === 'ask' || t === 'ok' || t === 'eat') {
      this.sendTo(room, otherId, { ...m, from: id });
    }
  }
}
