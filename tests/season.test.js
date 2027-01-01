import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, CIRCUITS } from '../src/sim/track.js';
import { Race } from '../src/sim/race.js';
import { ROUNDS, POINTS, ME, newSeason, gridFor, addResult, standings, finished, readSeason } from '../src/sim/season.js';

const tracks = Object.fromEntries(Object.keys(CIRCUITS).map((id) => [id, new Track(id)]));
test('a whole season can be raced', () => {
  let s = newSeason({ laps: 1, opponents: 7, level: 'medium' }, 42); const winners = [];
  while (!finished(s)) {
    const grid = gridFor(s), r = new Race(tracks[ROUNDS[s.results.length]], { laps: s.laps, level: s.level, grid, playerAI: true });
    assert.deepEqual(r.entries.map((e) => e.rider), grid.map((g) => g.rider)); assert.equal(r.player.rider, ME); assert.equal(r.player.slot, grid.findIndex((g) => g.rider === ME)); assert.equal(new Set(r.entries.map((e) => e.name)).size, 8);
    while (!r.entries.every((e) => e.finished) && r.time < 300) r.step();
    assert.ok(r.entries.every((e) => e.finished)); s = addResult(s, r.order.map((e) => e.rider)); winners.push(s.results.at(-1)[0]); assert.ok(readSeason(JSON.parse(JSON.stringify(s))));
  }
  const t = standings(s); console.log({ winners, table: t.map((r) => `${r.name} ${r.points}`).join(', ') });
  assert.equal(t.reduce((a, r) => a + r.points, 0), ROUNDS.length * POINTS.slice(0, 8).reduce((a, b) => a + b)); assert.ok(t.every((r, i) => !i || t[i - 1].points >= r.points));
});
test('grid: you start last, then everyone starts where they finished', () => {
  const s = newSeason({ laps: 3, opponents: 3, level: 'easy' }, 1); const g = gridFor(s); assert.equal(g[3].rider, ME); assert.ok(g[0].q <= g[1].q && g[1].q <= g[2].q);
  assert.deepEqual(gridFor(addResult(s, [ME, 2, 0, 1])).map((g) => g.rider), [ME, 2, 0, 1]); assert.deepEqual(gridFor(s), gridFor(s));
});
test('rivals have good and bad days, but better riders are usually quicker', () => {
  const sum = Array(7).fill(0), best = new Set(); for (let seed = 0; seed < 300; seed++) { const g = gridFor(newSeason({ laps: 1, opponents: 7, level: 'easy' }, seed)).filter((x) => x.rider >= 0); g.forEach((x) => { assert.ok(x.q >= 0 && x.q <= 1); sum[x.rider] += x.q / 300; }); best.add([...g].sort((a, b) => a.q - b.q)[0].rider); }
  for (let i = 1; i < 7; i++) assert.ok(sum[i] > sum[i - 1], sum.join()); assert.ok(best.size >= 3, [...best].join());
});
test('ties go to the rider with the better results', () => {
  let s = newSeason({ laps: 1, opponents: 3, level: 'easy' }, 1); s = addResult(addResult(s, [ME, 0, 1, 2]), [0, ME, 2, 1]); assert.equal(standings(s)[0].points, standings(s)[1].points); assert.equal(standings(s)[0].rider, 0); // level on everything: latest race decides
  s = { ...s, results: [[0, 1, ME, 2], [1, 0, ME, 2], [ME, 2, 0, 1]] }; assert.ok(standings(s).every((r, i, a) => !i || a[i - 1].points >= r.points));
});
test('damaged saves are refused', () => {
  const s = addResult(newSeason({ laps: 3, opponents: 3, level: 'easy' }, 5), [0, ME, 1, 2]); assert.equal(readSeason(s), s);
  for (const b of [null, 3, {}, { ...s, level: 'toString' }, { ...s, opponents: 99 }, { ...s, results: [[0, 1, 2]] }, { ...s, results: [[0, 0, 1, ME]] }, { ...s, results: 'x' }, { ...s, laps: 0 }, { ...s, seed: NaN }]) assert.equal(readSeason(b), null);
});
