import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, HALF_WIDTH } from '../src/sim/track.js';
const t = new Track();

test('circuit has sane dimensions', () => {
  const minR = 1 / Math.max(...t.k.map(Math.abs));
  console.log({ length: t.length | 0, minR: minR.toFixed(1), slope: Math.max(...t.slope.map(Math.abs)).toFixed(3), vmin: (Math.min(...t.lineSpeed) * 3.6) | 0, vmax: (Math.max(...t.lineSpeed) * 3.6) | 0 });
  assert.ok(t.length > 3000 && t.length < 6000);
  assert.ok(minR > 22);
});
test('separate parts of the circuit never overlap', () => {
  for (let i = 0; i < t.n; i += 4) for (let j = i + 4; j < t.n; j += 4) {
    const along = Math.min(j - i, t.n - (j - i)) * t.ds;
    if (along < 200) continue;
    const dist = Math.hypot(t.x[i] - t.x[j], t.z[i] - t.z[j]);
    assert.ok(dist > Math.max(t.wallL[i], t.wallR[i]) + Math.max(t.wallL[j], t.wallR[j]), `${i} ${j} ${dist}`);
  }
});
test('locate is the inverse of place, off-centre too', () => {
  const p = {}, q = {};
  for (let u = 0.3; u < t.n; u += 7.1) for (const d of [-9, -4, 0, 5, 9]) {
    t.place(u, d, p); t.locate(p.x, p.z, u, q);
    assert.ok(Math.abs(q.d - d) < 0.05, `u${u} d${d} got ${q.d}`);
    assert.ok(Math.abs(q.u - u) < 0.3 || Math.abs(q.u - u) > t.n - 1, `u${u} got ${q.u}`);
  }
});
test('racing line stays on tarmac', () => assert.ok(t.line.every((d) => Math.abs(d) <= HALF_WIDTH - 0.8)));
