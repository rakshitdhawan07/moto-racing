import test from 'node:test';
import assert from 'node:assert/strict';
import { screenRoll, tiltSteer, fullTilt, Tilt } from '../src/touch.js';

const R = Math.PI / 180;
// Hold a phone for real: screen leaning `back` degrees from vertical, turned `roll` degrees clockwise like a wheel,
// with the page rotated by `angle`. Returns the beta/gamma a browser would report (W3C ranges).
function hold(roll, back, angle) {
  const r = roll * R, p = back * R, a = angle * R;
  const sx = -Math.sin(r) * Math.cos(p), sy = Math.cos(r) * Math.cos(p), uz = Math.sin(p); // world up, seen by the screen
  const ux = sx * Math.cos(a) + sy * Math.sin(a), uy = -sx * Math.sin(a) + sy * Math.cos(a); // ... and by the device
  let beta = Math.asin(uy) / R, gamma = Math.atan2(-ux, uz) / R;
  if (gamma >= 90 || gamma < -90) { beta = (beta >= 0 ? 180 : -180) - beta; gamma += gamma > 0 ? -180 : 180; }
  return [beta, gamma, angle];
}

test('turning the phone clockwise reads positive in every orientation and hold', () => {
  for (const angle of [0, 90, 180, 270, -90]) for (const back of [-20, 0, 1, 30, 60]) for (const roll of [-40, -15, 0, 15, 40]) {
    const want = Math.asin(Math.sin(roll * R) * Math.cos(back * R)) / R, got = screenRoll(...hold(roll, back, angle));
    assert.ok(Math.abs(got - want) < 1e-6, `angle ${angle} back ${back} roll ${roll}: ${got} vs ${want}`);
  }
});
test('tilting back and forth does not steer', () => {
  for (let back = -60; back <= 85; back += 5) assert.ok(Math.abs(screenRoll(...hold(0, back, 90))) < 1e-6);
});
test('steering has a dead zone, is symmetric, rises steadily and saturates', () => {
  const f = fullTilt(5); assert.equal(tiltSteer(1, f), 0); assert.equal(tiltSteer(f, f), 1); assert.equal(tiltSteer(-80, f), -1);
  let last = 0; for (let d = 0; d <= 45; d++) { const s = tiltSteer(d, f); assert.ok(s >= last); assert.ok(Math.abs(s + tiltSteer(-d, f)) < 1e-12); last = s; }
  assert.ok(fullTilt(10) < fullTilt(5) && fullTilt(5) < fullTilt(1));
});
test('centring, smoothing and missing sensors', () => {
  const t = new Tilt(); t.sample(null, null, 0); t.centre(); assert.equal(t.update(0.016), 0);
  t.sample(...hold(8, 30, 90)); t.centre(); for (let i = 0; i < 60; i++) assert.equal(t.update(0.016), 0);
  t.sample(...hold(38, 30, 90)); const first = t.update(0.016); let s; for (let i = 0; i < 20; i++) s = t.update(0.016);
  assert.ok(first > 0 && first < s && s > 0.6, `${first} ${s}`);
  t.sample(...hold(0, 30, 270)); assert.equal(t.ref, 0);
});
