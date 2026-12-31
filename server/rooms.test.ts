import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from './rooms';

test('RoomManager matches two remote players with normalized room code and relays poses', () => {
  const manager = new RoomManager();
  const inbox0: Record<string, unknown>[] = [];
  const inbox1: Record<string, unknown>[] = [];

  const j0 = manager.join('  RUMAH-77  ', 'Modern', (m) => inbox0.push(m), 'Dina', 'female');
  assert.equal(j0.ok, true);
  if (!j0.ok) return;

  const j1 = manager.join('rumah-77', 'Modern', (m) => inbox1.push(m), 'Bima', 'male');
  assert.equal(j1.ok, true);
  if (!j1.ok) return;

  assert.equal(j0.room, j1.room);
  assert.equal(j0.id, 0);
  assert.equal(j1.id, 1);

  // Third player rejected cleanly
  const j2 = manager.join('rumah-77', 'Modern', () => {}, 'Tamu', 'male');
  assert.equal(j2.ok, false);

  // Pose relay quantized and forwarded only to partner
  manager.handleMessage(j0.room, 0, {
    t: 'pose',
    n: 'Dina',
    g: 'female',
    p: [1.23456, 0.30001, -2.9999],
    yaw: 1.57089,
    lk: 0.1234,
    cl: false,
    sp: 1.6,
    s: 'walk',
    mv: true,
    act: null,
  });

  const relayed = inbox1.find((m) => m.t === 'pose');
  assert.ok(relayed);
  assert.equal(relayed!.from, 0);
  assert.deepEqual(relayed!.p, [1.235, 0.3, -3]);
  assert.equal(inbox0.some((m) => m.t === 'pose'), false);
});

test('RoomManager runs server-authoritative UNO and card war', () => {
  const manager = new RoomManager();
  const inbox0: Record<string, unknown>[] = [];
  const inbox1: Record<string, unknown>[] = [];
  const j0 = manager.join('uno-room', 'Modern', (m) => inbox0.push(m), 'A', 'female');
  const j1 = manager.join('uno-room', 'Modern', (m) => inbox1.push(m), 'B', 'male');
  assert.ok(j0.ok && j1.ok);
  if (!j0.ok || !j1.ok) return;

  manager.handleMessage(j0.room, 0, { t: 'unoNew' });
  const u0 = inbox0.filter((m) => m.t === 'uno').pop() as { hand: [string, string][]; mine: boolean };
  const u1 = inbox1.filter((m) => m.t === 'uno').pop() as { hand: [string, string][]; mine: boolean };
  assert.equal(u0.hand.length, 7);
  assert.equal(u1.hand.length, 7);
  assert.equal(u0.mine, true);
  assert.equal(u1.mine, false);

  // Out-of-turn play is ignored
  manager.handleMessage(j0.room, 1, { t: 'unoDraw' });
  assert.equal((inbox1.filter((m) => m.t === 'uno').pop() as { hand: unknown[] }).hand.length, 7);

  // Card war resolves once both players play
  manager.handleMessage(j0.room, 0, { t: 'war' });
  assert.equal(inbox0.some((m) => m.t === 'war'), false);
  manager.handleMessage(j0.room, 1, { t: 'war' });
  assert.equal(inbox0.some((m) => m.t === 'war'), true);
  assert.equal(inbox1.some((m) => m.t === 'war'), true);
});

test('RoomManager sweeps expired empty rooms to prevent memory leaks', () => {
  const manager = new RoomManager();
  const j0 = manager.join('temp-room', 'Modern', () => {}, 'A', 'female');
  assert.ok(j0.ok);
  if (!j0.ok) return;
  manager.leave(j0.room, 0);
  assert.equal(manager.roomCount, 1);
  // Not expired yet
  assert.equal(manager.sweepExpired(Date.now() + 1000), 0);
  // Expired after 6 minutes
  assert.equal(manager.sweepExpired(Date.now() + 6 * 60 * 1000), 1);
  assert.equal(manager.roomCount, 0);
});
