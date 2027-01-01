// Packs a lap into text short enough to put in a web address, and back. Only distance along the track, distance from
// its centre and lean are stored, about four times a second; the rest of the pose is rebuilt from the circuit.
import { wrapAngle } from './track.js';
import { DT } from './race.js';
import { Lap, F, STEP, EVERY, signature } from './ghost.js';

const SKIP = 4, TICKS = EVERY * SKIP, UNIT = [0.02, 0.02, 0.02], MAX_TICKS = 300 / DT, KINDS = ['standing', 'flying'], VERSION = 1; // laps over 5 minutes make links too long to send
const hash = (a) => { let h = 0xffff; for (const b of a) { h ^= b << 8; for (let i = 0; i < 8; i++) h = h & 0x8000 ? ((h << 1) ^ 0x1021) & 0xffff : (h << 1) & 0xffff; } return h; };
const trackHash = (t) => hash(new TextEncoder().encode(signature(t)));
export const cleanName = (s) => [...String(s ?? '').replace(/[\p{C}\p{Z}]+/gu, ' ').trim()].slice(0, 16).join('');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function encodeLap(lap, kind, name, track) {
  const ticks = Math.round(lap.time / DT); if (ticks > MAX_TICKS) return null;
  const out = [VERSION, 0, 0, KINDS.indexOf(kind)], o = {}, l = {}, last = Math.ceil(ticks / TICKS), rows = [], down = [];
  const uint = (v) => { while (v > 127) { out.push((v & 127) | 128); v = Math.floor(v / 128); } out.push(v); }, int = (v) => uint(v < 0 ? -2 * v - 1 : 2 * v);
  const h = trackHash(track); out[1] = h >> 8; out[2] = h & 255;
  const who = new TextEncoder().encode(cleanName(name)); uint(who.length); out.push(...who); uint(ticks);
  for (let i = 0; i <= last; i++) { lap.pose(Math.min(ticks, i * TICKS) * DT, o); track.locate(o.x, o.z, o.s / track.ds, l); rows.push([o.s, l.d, o.lean].map((v, k) => Math.round(v / UNIT[k]))); if (o.blink) { if (down.at(-1)?.[1] === i - 1) down.at(-1)[1] = i; else down.push([i, i]); } }
  uint(down.length); for (const [a, b] of down) { uint(a); uint(b - a); }
  for (let k = 0; k < 3; k++) for (let i = 0; i <= last; i++) { const v = (j) => (j < 0 ? 0 : rows[j][k]); int(v(i) - 2 * v(i - 1) + v(i - 2)); } // change of change: mostly single bytes
  const c = hash(out); out.push(c >> 8, c & 255);
  return btoa(String.fromCharCode(...out)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

// Returns { lap, kind, name }, or null if the text is damaged, tampered with or for a different circuit.
export function decodeLap(text, track) {
  try {
    if (typeof text !== 'string' || text.length > 20000) return null;
    const b = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)), end = b.length - 2, th = trackHash(track); let p = 4;
    if (end < 8 || hash(b.subarray(0, end)) !== b[end] * 256 + b[end + 1] || b[0] !== VERSION || b[1] * 256 + b[2] !== th || !KINDS[b[3]]) return null;
    const uint = () => { let v = 0, m = 1, c; do { if (p >= end || m > 2 ** 35) throw 0; c = b[p++]; v += (c & 127) * m; m *= 128; } while (c & 128); return v; }, int = () => { const v = uint(); return v % 2 ? -(v + 1) / 2 : v / 2; };
    const n = uint(); if (n > 64 || p + n > end) return null;
    const name = cleanName(new TextDecoder().decode(b.subarray(p, p + n))); p += n;
    const ticks = uint(); if (ticks < 120 || ticks > MAX_TICKS) return null;
    const last = Math.ceil(ticks / TICKS), down = new Set(), nd = uint(); if (nd > last) return null;
    for (let i = 0; i < nd; i++) { const a = uint(), len = uint(); if (a + len > last) return null; for (let q = a; q <= a + len; q++) down.add(q); }
    const col = UNIT.map((u) => { const a = []; for (let i = 0; i <= last; i++) a.push(int() + 2 * (a[i - 1] ?? 0) - (a[i - 2] ?? 0)); return a.map((v) => v * u); });
    if (p !== end) return null;
    const [S, D, L] = col, at = (i) => Math.min(ticks, i * TICKS) * DT;
    for (let i = 0; i <= last; i++) if (Math.abs(D[i]) > 60 || Math.abs(L[i]) > 3.2 || S[i] < -200 || S[i] > track.length + 60 || (i && Math.abs(S[i] - S[i - 1]) > 36)) return null; // nothing a bike could do
    if (S[last] < track.length - 5) return null;
    return { lap: rebuild(track, ticks, last, S, D, L, at, down), kind: KINDS[b[3]], name };
  } catch { return null; }
}

function rebuild(track, ticks, last, S, D, L, at, down) {
  // Rate of change at a sample, without looking across the start or end of a crash.
  const slope = (a, i) => { let lo = Math.max(0, i - 1), hi = Math.min(last, i + 1); if (!down.has(i)) { if (down.has(lo) && hi > i) lo = i; else if (down.has(hi) && lo < i) hi = i; } return (a[hi] - a[lo]) / (at(hi) - at(lo)); };
  const curve = (a, i, f) => { const h = at(i + 1) - at(i), f2 = f * f, f3 = f2 * f; return Math.abs(a[i + 1] - a[i]) > 40 ? a[i] : a[i] * (2 * f3 - 3 * f2 + 1) + slope(a, i) * h * (f3 - 2 * f2 + f) + a[i + 1] * (3 * f2 - 2 * f3) + slope(a, i + 1) * h * (f3 - f2); };
  const time = ticks * DT, count = Math.ceil(ticks / EVERY - 1e-9), rows = [];
  for (let j = 0; j <= count; j++) {
    const t = Math.min(time, j * STEP), i = Math.min(last - 1, Math.floor(t / (TICKS * DT) + 1e-9)), f = clamp((t - at(i)) / (at(i + 1) - at(i)), 0, 1), s = curve(S, i, f), d = curve(D, i, f), o = track.place(s / track.ds, d, {});
    rows.push({ ...o, s, lean: curve(L, i, f), t, road: o.psi, down: down.has(i) || down.has(i + 1) ? 1 : 0, u: s / track.ds });
  }
  rows.forEach((r, j) => { // a bike points the way it moves
    const a = rows[Math.max(0, j - 1)], b = rows[Math.min(count, j + 1)], dx = b.x - a.x, dz = b.z - a.z, dt = b.t - a.t || 1, v = Math.hypot(dx, dz) / dt; r.v = v;
    r.psi = v > 2 ? Math.atan2(dz, dx) : j ? rows[j - 1].psi : r.road;
  });
  const data = [];
  rows.forEach((r, j) => {
    const a = rows[Math.max(0, j - 2)], b = rows[Math.min(count, j + 2)], acc = (b.v - a.v) / (b.t - a.t || 1);
    Object.assign(r, { pitch: 0, slide: 0, steer: 0, slope: Math.atan(track.sample(track.slope, r.u) * Math.cos(wrapAngle(r.psi - r.road))), hang: clamp(r.lean / 0.8, -1, 1), tuck: Math.abs(r.lean) < 0.3 && acc > -1 ? clamp((r.v - 25) / 20, 0, 1) : 0, brake: clamp(-acc / 9 - 0.1, 0, 1) });
    for (const [k, u] of F) data.push(Math.round(r[k] / u));
  });
  return new Lap(time, Int32Array.from(data));
}
