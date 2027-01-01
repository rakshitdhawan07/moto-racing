import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, CIRCUITS } from '../src/sim/track.js';
import { Race } from '../src/sim/race.js';
for (const id of Object.keys(CIRCUITS)) for (const level of ['easy', 'medium', 'hard']) test(`${id}: 12 NPCs race 2 laps: ${level}`, () => {
  const t = new Track(id), r = new Race(t, { laps: 2, opponents: 11, level, playerAI: true });
  let steps = 0, passes = 0, last = ''; const t0 = performance.now(), where = [];
  while (!r.entries.every((e) => e.finished) && steps < 120 * 330) {
    r.step(); steps++;
    for (const e of r.entries) if (e.bike.crash && e.bike.crash.t < 0.009 && e.bike.crash.t > 0) where.push(`${e.bike.crash.type}@${e.bike.loc.s | 0} v${(e.bike.v * 3.6) | 0} d${e.bike.loc.d.toFixed(1)}`);
    if (steps % 30 === 0) { const o = r.order.map((e) => e.slot).join(); if (o !== last) passes++; last = o; }
  }
  console.log(level, { best: r.entries.map((e) => e.best.toFixed(1)).join(' '), top: (Math.max(...r.entries.map((e) => e.maxSpeed)) * 3.6) | 0, passes, where, usPerStep: (((performance.now() - t0) * 1000) / steps).toFixed(1) });
  assert.ok(r.entries.every((e) => e.finished)); assert.ok(where.length <= 4);
});
