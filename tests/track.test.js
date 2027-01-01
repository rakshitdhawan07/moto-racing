import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, CIRCUITS, HALF_WIDTH } from '../src/sim/track.js';
for (const id of Object.keys(CIRCUITS)) {
const t = new Track(id);

test(`${id}: circuit has sane dimensions`, () => {
  const minR = 1 / Math.max(...t.k.map(Math.abs));
  console.log({ length: t.length | 0, minR: minR.toFixed(1), slope: Math.max(...t.slope.map(Math.abs)).toFixed(3), vmin: (Math.min(...t.lineSpeed) * 3.6) | 0, vmax: (Math.max(...t.lineSpeed) * 3.6) | 0 });
  assert.ok(t.length > 3000 && t.length < 6000);
  assert.ok(minR > 22);
});
test(`${id}: separate parts of the circuit never overlap`, () => {
  for (let i = 0; i < t.n; i += 4) for (let j = i + 4; j < t.n; j += 4) {
    const along = Math.min(j - i, t.n - (j - i)) * t.ds;
    if (along < 200) continue;
    const dist = Math.hypot(t.x[i] - t.x[j], t.z[i] - t.z[j]);
    assert.ok(dist > Math.max(t.wallL[i], t.wallR[i]) + Math.max(t.wallL[j], t.wallR[j]), `${i} ${j} ${dist}`);
  }
});
test(`${id}: locate is the inverse of place, off-centre too`, () => {
  const p = {}, q = {};
  for (let u = 0.3; u < t.n; u += 7.1) for (const d of [-9, -4, 0, 5, 9]) {
    t.place(u, d, p); t.locate(p.x, p.z, u, q);
    assert.ok(Math.abs(q.d - d) < 0.05, `u${u} d${d} got ${q.d}`);
    assert.ok(Math.abs(q.u - u) < 0.3 || Math.abs(q.u - u) > t.n - 1, `u${u} got ${q.u}`);
  }
});
test(`${id}: racing line stays on tarmac`, () => assert.ok(t.line.every((d) => Math.abs(d) <= HALF_WIDTH - 0.8)));
test(`${id}: the straight leaves room for the pits and stands`, () => {
  assert.ok(Math.hypot(t.x[0], t.z[0]) < 1 && Math.abs(t.psi[0]) < 0.01);
  for (let i = 0; i < t.n; i++) if (t.x[i] > -262 && t.x[i] < 262) assert.ok(t.z[i] > 40 + Math.max(t.wallL[i], t.wallR[i]) || (Math.abs(t.z[i]) < 2.5 && Math.abs(t.y[i]) < 1.5), `${t.x[i]} ${t.z[i]} ${t.y[i]}`);
});
}
test('the original circuit is unchanged, so saved ghosts and sent links still fit', () => { const t = new Track(); assert.equal(`${t.n}:${t.length.toFixed(1)}`, '1974:3948.6'); });
