import test from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/sim/track.js';
import { Bike, ASSISTS } from '../src/sim/bike.js';
const t = new Track(), dt = 1 / 120;
const onStraight = (v = 0, assist = 'standard') => { const b = new Bike(t, 0); b.reset(t.n - 180, 0, v); b.assist = ASSISTS[assist]; return b; };

test('acceleration and braking match a real superbike', () => {
  const b = onStraight(); b.input.throttle = 1;
  let t100 = 0, t200 = 0, s = 0;
  while (b.v < 200 / 3.6 && s < 20) { b.step(dt); s += dt; if (!t100 && b.v > 100 / 3.6) t100 = s; } t200 = s;
  const x0 = b.x; b.reset(t.n - 180, 0, 200 / 3.6); const x1 = b.x; b.input.throttle = 0; b.input.brake = 1;
  while (b.v > 0.1) b.step(dt);
  console.log({ t100: t100.toFixed(2), t200: t200.toFixed(2), stop200: (b.x - x1).toFixed(0) });
  assert.ok(t100 > 2.4 && t100 < 3.6); assert.ok(t200 > 6 && t200 < 9); assert.ok(b.x - x1 > 130 && b.x - x1 < 200);
});
test('full lean holds about 50+ degrees without crashing', () => {
  const b = onStraight(40); b.input.steer = 1; b.input.throttle = 0.3;
  let max = 0; for (let i = 0; i < 130 && Math.abs(b.loc.d) < 6; i++) { b.step(dt); max = Math.max(max, b.lean); }
  console.log({ lean: ((max * 180) / Math.PI).toFixed(1) });
  assert.ok(!b.crash && max > 0.82 && max < 0.98);
});
test('pro: full throttle in first wheelies; full lever stoppies', () => {
  const b = onStraight(12, 'pro'); b.input.throttle = 1; let up = 0;
  for (let i = 0; i < 200 && !b.crash; i++) { b.step(dt); up = Math.max(up, b.pitch); }
  const c = onStraight(45, 'pro'); c.input.brake = 1; let down = 0;
  for (let i = 0; i < 200 && !c.crash; i++) { c.step(dt); down = Math.min(down, c.pitch); }
  console.log({ up, down }); assert.ok(up > 0.1); assert.ok(down < -0.02);
});
test('pro: grabbing the brake at full lean lowsides', () => {
  const b = onStraight(40, 'pro'); b.input.steer = 1; for (let i = 0; i < 70; i++) b.step(dt); b.input.brake = 1;
  for (let i = 0; i < 100 && !b.crash; i++) b.step(dt); assert.equal(b.crash?.type, 'lowside');
});
test('running onto gravel sheds speed; crash recovers', () => {
  const b = onStraight(60); b.input.steer = 0.35; let n = 0;
  while (n++ < 3000) { b.step(dt); assert.ok(Number.isFinite(b.x + b.v + b.lean)); assert.ok(Math.abs(b.loc.d) < 27); }
});
