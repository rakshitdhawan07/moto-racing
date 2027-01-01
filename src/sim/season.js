// Championship rules: calendar, points, standings and how each rival is going at each round.
import { LEVELS, NAMES } from './race.js';

export const ROUNDS = ['meridian', 'kestrel', 'meridian', 'kestrel'];
export const POINTS = [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4];
export const ME = -1;

// Repeatable random number from 0 to 1, so restarting a round meets the same rivals.
function chance(...k) { let h = 2166136261; for (const v of k) { h = Math.imul(h ^ (v + 0x9e37), 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; } return (h >>> 0) / 4294967296; }
const field = (s) => Array.from({ length: s.opponents }, (_, i) => i);

export const newSeason = ({ laps, opponents, level }, seed = Math.floor(Math.random() * 1e9)) => ({ v: 1, seed, laps, opponents, level, results: [] });
export const finished = (s) => s.results.length >= ROUNDS.length;

// 0 is the quickest rider in the field and 1 the slowest: mostly talent, then a liking for the circuit, then form on the day.
function pace(s, rider) {
  const round = s.results.length, circuit = ROUNDS[round] === ROUNDS[0] ? 0 : 1, talent = s.opponents > 1 ? rider / (s.opponents - 1) : 0;
  return Math.max(0, Math.min(1, talent * 0.5 + 0.25 + (chance(s.seed, rider, 50 + circuit) - 0.5) * 0.5 + (chance(s.seed, rider, round) - 0.5) * 0.8));
}
// Round one: rivals line up by pace and you start at the back. After that everyone starts where they finished the last race.
export function gridFor(s) {
  const q = field(s).map((rider) => pace(s, rider)), order = s.results.at(-1) ?? [...field(s).sort((a, b) => q[a] - q[b]), ME];
  return order.map((rider) => ({ rider, q: rider < 0 ? 0 : q[rider] }));
}
export const addResult = (s, order) => ({ ...s, results: [...s.results, order] });

// Most points first; level on points, the better set of results wins, then the latest race.
export function standings(s) {
  const rows = [ME, ...field(s)].map((rider) => { const places = s.results.map((o) => o.indexOf(rider)); return { rider, name: rider < 0 ? 'YOU' : NAMES[rider], places, points: places.reduce((a, p) => a + POINTS[p], 0), wins: places.filter((p) => p === 0).length }; });
  const count = (r, p) => r.places.filter((x) => x === p).length;
  return rows.sort((a, b) => { if (a.points !== b.points) return b.points - a.points; for (let p = 0; p < rows.length; p++) { const d = count(b, p) - count(a, p); if (d) return d; } return (a.places.at(-1) ?? 0) - (b.places.at(-1) ?? 0); });
}

// Saved seasons are checked before use; anything odd is dropped.
export function readSeason(o) {
  const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
  if (o?.v !== 1 || !int(o.seed, 0, 1e9) || !int(o.laps, 1, 50) || !int(o.opponents, 1, NAMES.length) || !Object.hasOwn(LEVELS, o.level) || !Array.isArray(o.results) || o.results.length > ROUNDS.length) return null;
  const want = [ME, ...field(o)].sort().join();
  return o.results.every((r) => Array.isArray(r) && [...r].sort().join() === want) ? o : null;
}
