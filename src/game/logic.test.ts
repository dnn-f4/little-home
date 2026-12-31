import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeRoomCode,
  cleanNick,
  wrapAngle,
  damp,
  dampAngle,
  extractYouTubeId,
  canPlayUnoCard,
  resolveTimeOfDay,
  computeTvVolume,
  kissBlendFactor,
  createQualityScaler,
  stepQualityScaler,
  smoothRtt,
} from './logic';

test('normalizeRoomCode trims, lowercases, and strips invalid characters', () => {
  assert.equal(normalizeRoomCode('  RUMAH-AB12!! '), 'rumah-ab12');
  assert.equal(normalizeRoomCode('---test__code---'), 'testcode');
  assert.equal(normalizeRoomCode(''), '');
});

test('cleanNick removes HTML/script characters and caps length', () => {
  assert.equal(cleanNick('<script>Sayang</script>'), 'scriptSayang/scr');
  assert.equal(cleanNick('  Bintang  '), 'Bintang');
});

test('wrapAngle keeps angles inside [-PI, PI]', () => {
  assert.ok(Math.abs(wrapAngle(Math.PI * 3) - Math.PI) < 1e-6 || Math.abs(wrapAngle(Math.PI * 3) + Math.PI) < 1e-6);
  assert.ok(Math.abs(wrapAngle(0.5) - 0.5) < 1e-6);
});

test('damp and dampAngle move smoothly without overshooting', () => {
  const v = damp(0, 10, 10, 0.016);
  assert.ok(v > 0 && v < 10);
  const a = dampAngle(Math.PI - 0.1, -Math.PI + 0.1, 10, 0.05);
  assert.ok(Math.abs(wrapAngle(a - Math.PI)) < 0.15);
});

test('extractYouTubeId parses watch, youtu.be, and shorts links', () => {
  assert.equal(extractYouTubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://www.youtube.com/shorts/abc123DEF45'), 'abc123DEF45');
  assert.equal(extractYouTubeId('lagu romantis'), null);
});

test('canPlayUnoCard validates wild, color, and rank matches', () => {
  assert.equal(canPlayUnoCard(['W', '+4'], ['R', '5'], 'R'), true);
  assert.equal(canPlayUnoCard(['G', '2'], ['R', '5'], 'G'), true);
  assert.equal(canPlayUnoCard(['B', '5'], ['R', '5'], 'R'), true);
  assert.equal(canPlayUnoCard(['Y', '9'], ['R', '5'], 'R'), false);
});

test('resolveTimeOfDay handles auto hours and manual overrides', () => {
  assert.equal(resolveTimeOfDay('malam', 12), 'malam');
  assert.equal(resolveTimeOfDay('auto', 7), 'pagi');
  assert.equal(resolveTimeOfDay('auto', 12), 'siang');
  assert.equal(resolveTimeOfDay('auto', 16), 'sore');
  assert.equal(resolveTimeOfDay('auto', 21), 'malam');
});

test('computeTvVolume attenuates by distance and wall occlusion', () => {
  const closeOpen = computeTvVolume(1.5, 1, false);
  const farOpen = computeTvVolume(8, 1, false);
  const closeBlocked = computeTvVolume(1.5, 1, true);
  assert.equal(closeOpen, 100);
  assert.ok(farOpen < closeOpen);
  assert.ok(closeBlocked < closeOpen);
});

test('kissBlendFactor fades in and out cleanly', () => {
  assert.equal(kissBlendFactor(0), 0);
  assert.equal(kissBlendFactor(3.5), 1);
  assert.equal(kissBlendFactor(7.07), 0);
});

test('quality auto-scaler downgrades on sustained low FPS and upgrades on high FPS', () => {
  const scaler = createQualityScaler(0);
  // Simulate 3.1s at ~30 fps (33ms per frame)
  let changed = false;
  for (let i = 0; i < 95; i++) {
    if (stepQualityScaler(scaler, 33, i * 33, false)) changed = true;
  }
  assert.equal(changed, true);
  assert.equal(scaler.tier, 1);

  // During cooldown it must NOT thrash
  assert.equal(stepQualityScaler(scaler, 16, 4000, false), false);

  // After cooldown, 3.1s at ~62 fps (16ms per frame) upgrades back to 0
  changed = false;
  for (let i = 0; i < 200; i++) {
    if (stepQualityScaler(scaler, 16, 15000 + i * 16, false)) changed = true;
  }
  assert.equal(changed, true);
  assert.equal(scaler.tier, 0);
});

test('smoothRtt initializes and applies EWMA smoothing', () => {
  assert.equal(smoothRtt(null, 40), 40);
  const next = smoothRtt(40, 100);
  assert.ok(next > 40 && next < 100);
});
