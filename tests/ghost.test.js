import test from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/sim/track.js';
import { Race, DT } from '../src/sim/race.js';
import { Ghosts, pack, unpack } from '../src/sim/ghost.js';

const track = new Track(), saved = {}, race = new Race(track, { laps: 3, opponents: 0, playerAI: true });
const g = new Ghosts(track, { save: (k, v) => { saved[k] = JSON.parse(JSON.stringify(v)); } }), done = [], truth = [[], [], []], e = race.player;
while (!e.finished && race.time < 400) { // ride three laps, noting exactly where the bike was
  race.step(); const lap = e.laps.length, d = g.step(race); if (d) done.push(d);
  if (race.phase !== 'grid' && lap < 3) truth[lap].push([race.time - e.lapStart, e.bike.x, e.bike.y, e.bike.z, e.bike.lean, e.progress - lap * track.length]);
}

test('keeps one standing and one flying lap, and only replaces a slower one', () => {
  assert.deepEqual(done.map((d) => d.kind), ['standing', 'flying', 'flying']); assert.ok(done[0].saved && done[1].saved);
  assert.equal(done[2].saved, done[2].time < done[1].time); assert.equal(g.best.standing.time, e.laps[0]); assert.equal(g.best.flying.time, Math.min(e.laps[1], e.laps[2]));
});
test('replay follows the lap that was ridden', () => {
  for (const [lap, t] of [[g.best.standing, truth[0]], [g.best.flying, truth[e.laps[1] <= e.laps[2] ? 1 : 2]]]) {
    let off = 0, lean = 0, gap = 0; const o = {};
    for (const [time, x, y, z, l, s] of t) { lap.pose(time, o); off = Math.max(off, Math.hypot(o.x - x, o.y - y, o.z - z)); lean = Math.max(lean, Math.abs(o.lean - l)); if (time > 1) gap = Math.max(gap, Math.abs(time - lap.timeAt(s))); }
    assert.ok(off < 0.15, `position off by ${off} m`); assert.ok(lean < 0.05, `lean off by ${lean}`); assert.ok(gap < 0.02, `gap to itself ${gap} s`);
  }
});
test('the gap is the time lost or gained', () => {
  const lap = g.best.flying, o = lap.pose(40, {}); assert.ok(Math.abs(41.5 - lap.timeAt(o.s) - 1.5) < 0.02);
  assert.equal(lap.timeAt(-50), 0); assert.equal(lap.timeAt(1e6), lap.time); assert.ok(Number.isFinite(lap.pose(1e6, {}).x) && Number.isFinite(lap.pose(-5, {}).x));
});
test('survives saving, and rejects damaged or outdated data', () => {
  const again = unpack(saved.flying, track); assert.deepEqual(again.pose(30.3, {}), g.best.flying.pose(30.3, {}));
  const ok = pack(g.best.flying, track), bad = [null, {}, 'x', { ...ok, track: 'other' }, { ...ok, d: ok.d.slice(0, -1) }, { ...ok, d: ok.d.slice(0, 140) }, { ...ok, d: ok.d.map((v, i) => (i === 9 ? null : v)) }, { ...ok, time: NaN }];
  for (const b of bad) assert.equal(unpack(b, track), null);
  assert.ok(JSON.stringify(saved).length < 400e3, `${JSON.stringify(saved).length} bytes`); console.log('bytes', JSON.stringify(saved).length);
});
