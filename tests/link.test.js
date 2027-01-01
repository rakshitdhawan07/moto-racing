import test from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/sim/track.js';
import { Race } from '../src/sim/race.js';
import { Ghosts } from '../src/sim/ghost.js';
import { encodeLap, decodeLap, cleanName } from '../src/sim/link.js';

const track = new Track(), race = new Race(track, { laps: 2, opponents: 0, playerAI: true }), g = new Ghosts(track);
while (!race.player.finished && race.time < 300) { race.step(); g.step(race); }
const code = encodeLap(g.best.flying, 'flying', 'Asha', track);

for (const kind of ['standing', 'flying']) test(`${kind} lap survives a link`, () => {
  const lap = g.best[kind], c = encodeLap(lap, kind, 'Asha', track), r = decodeLap(c, track), a = {}, b = {}; let off = 0, turn = 0, gap = 0;
  assert.match(c, /^[\w-]+$/); assert.ok(c.length < 3000, `${c.length} characters`); assert.equal(r.kind, kind); assert.equal(r.name, 'Asha'); assert.ok(Math.abs(r.lap.time - lap.time) < 1e-6);
  for (let t = 0; t < lap.time; t += 0.05) { lap.pose(t, a); r.lap.pose(t, b); off = Math.max(off, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)); if (t > 1) { turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(a.psi - b.psi), Math.cos(a.psi - b.psi)))); gap = Math.max(gap, Math.abs(t - r.lap.timeAt(a.s))); } }
  console.log(kind, { chars: c.length, off, turn, gap }); assert.ok(off < 0.4, `off ${off} m`); assert.ok(turn < 0.08, `heading ${turn}`); assert.ok(gap < 0.02, `gap ${gap}`);
});
test('a lap with a crash still works, hidden while down', () => {
  const r = new Race(track, { laps: 2, opponents: 0, playerAI: true }), q = new Ghosts(track); let hit = false;
  while (!r.player.laps.length && r.time < 300) { if (!hit && r.time > 30) { r.player.bike.doCrash('lowside'); hit = true; } r.step(); q.step(r); }
  const lap = q.best.standing, d = decodeLap(encodeLap(lap, 'standing', '', track), track).lap; assert.ok(lap.pose(31, {}).blink && d.pose(31, {}).blink && !d.pose(20, {}).blink);
  let off = 0; const a = {}, b = {}; for (let t = 0; t < lap.time; t += 0.1) { lap.pose(t, a); d.pose(t, b); if (!a.blink && !b.blink) off = Math.max(off, Math.hypot(a.x - b.x, a.z - b.z)); } assert.ok(off < 1, `off ${off} m`);
});
test('damaged, cut short or made-up links are refused, never thrown', () => {
  let seed = 7; const R = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (const x of [null, undefined, '', 'hello', '%%%', code.slice(0, -3), code.slice(0, 200), code + 'AAAA', 'A'.repeat(30000)]) assert.equal(decodeLap(x, track), null);
  for (let i = 0; i < 300; i++) { const c = [...code], k = R(c.length - 1); c[k] = c[k] === 'A' ? 'B' : 'A'; assert.equal(decodeLap(c.join(''), track), null, `character ${k}`); }
  assert.equal(decodeLap(code, { ...track, n: track.n, length: track.length + 5 }), null);
});
test('names are trimmed to something safe to show', () => {
  assert.equal(cleanName('  A\u202Eb\n\tc  '), 'A b c'); assert.equal([...cleanName('🏍'.repeat(40))].length, 16); assert.equal(cleanName(null), '');
  assert.equal(decodeLap(encodeLap(g.best.flying, 'flying', 'रक्षित 🏍', track), track).name, 'रक्षित 🏍');
});
test('a challenge replaces the rival only on its own kind of lap', () => {
  const q = new Ghosts(track); q.challenge = decodeLap(code, track); assert.equal(q.rival, null); q.laps = 1; assert.equal(q.rival, q.challenge.lap); assert.ok(q.dared);
});
test('a lap on the other circuit has its own links', () => {
  const k = new Track('kestrel'), r = new Race(k, { laps: 2, opponents: 0, playerAI: true }), q = new Ghosts(k); while (!r.player.finished && r.time < 300) { r.step(); q.step(r); }
  const lap = q.best.flying, c = encodeLap(lap, 'flying', 'Asha', k), d = decodeLap(c, k), a = {}, b = {}; let off = 0;
  for (let t = 0; t < lap.time; t += 0.1) { lap.pose(t, a); d.lap.pose(t, b); off = Math.max(off, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)); } assert.ok(off < 0.4, `off ${off} m`);
  assert.equal(decodeLap(c, track), null); assert.equal(decodeLap(code, k), null);
});
