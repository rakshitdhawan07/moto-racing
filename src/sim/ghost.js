// Records the player's laps and replays the best ones. Two are kept: a standing-start lap (lap 1) and a
// flying lap (all others), so a lap is only ever compared with one that began the same way.
import { wrapAngle } from './track.js';
import { DT } from './race.js';

export const EVERY = 8, STEP = EVERY * DT, MAX = 60 * 8 / STEP; // 15 samples a second; laps over 8 minutes are not kept
// field, units per stored integer
export const F = [['x', 0.01], ['y', 0.01], ['z', 0.01], ['s', 0.01], ['psi', 1e-4], ['lean', 1e-3], ['pitch', 1e-3], ['slide', 1e-3], ['slope', 1e-3], ['hang', 0.01], ['tuck', 0.01], ['steer', 1e-3], ['brake', 0.01], ['down', 1]], W = F.length, S = 3, DOWN = W - 1;
export const signature = (track) => `${track.n}:${track.length.toFixed(1)}`;

export class Lap {
  constructor(time, data) {
    this.time = time; this.d = data; this.n = data.length / W; this.far = new Float64Array(this.n); // furthest point reached by each sample
    for (let i = 0, m = -Infinity; i < this.n; i++) this.far[i] = m = Math.max(m, data[i * W + S] * F[S][1]);
  }
  #t(i) { return i >= this.n - 1 ? this.time : i * STEP; }
  // Pose at t seconds into the lap, in the form Fleet.pose() takes.
  pose(t, o) {
    const c = Math.max(0, Math.min(this.time, t)), i = Math.max(0, Math.min(this.n - 2, Math.floor(c / STEP))), a = Math.min(1, (c - this.#t(i)) / (this.#t(i + 1) - this.#t(i) || 1)), p = i * W, q = p + W, d = this.d;
    F.forEach(([k, u], j) => { const A = d[p + j] * u, B = d[q + j] * u; o[k] = k === 'psi' ? A + wrapAngle(B - A) * a : A + (B - A) * a; });
    o.blink = !!(d[p + DOWN] || d[q + DOWN]); // out of sight while it was crashed
    o.wheelF = o.s / 0.3; o.wheelR = o.s / 0.32; o.susF = o.susR = 0; o.crash = null; return o;
  }
  // When this lap had covered s metres: the gap to it is your lap time minus this.
  timeAt(s) {
    const f = this.far; let lo = 0, hi = this.n - 1; if (s <= f[0]) return 0; if (s >= f[hi]) return this.time;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (f[m] <= s) lo = m; else hi = m; }
    return this.#t(lo) + ((s - f[lo]) / (f[hi] - f[lo] || 1)) * (this.#t(hi) - this.#t(lo));
  }
}
export const pack = (lap, track) => ({ v: 1, track: signature(track), time: lap.time, d: Array.from(lap.d) });
// Null for anything damaged or from a circuit that has since changed.
export function unpack(o, track) {
  if (o?.v !== 1 || o.track !== signature(track) || !(o.time > 1) || !Array.isArray(o.d) || o.d.length % W || !o.d.every(Number.isFinite)) return null;
  return Math.abs(o.d.length / W - o.time / STEP) < 3 ? new Lap(o.time, Int32Array.from(o.d)) : null;
}

export class Ghosts {
  constructor(track, { load = () => null, save = () => {} } = {}) { this.track = track; this.save = save; this.best = { standing: unpack(load('standing'), track), flying: unpack(load('flying'), track) }; this.challenge = null; this.begin(); }
  begin() { this.buf = []; this.k = 0; this.laps = 0; }
  kind() { return this.laps ? 'flying' : 'standing'; }
  get rival() { return this.dared ? this.challenge.lap : this.best[this.kind()]; }
  get dared() { return this.challenge?.kind === this.kind(); } // racing a friend's ghost on this lap
  #sample(e) {
    const b = e.bike, l = b.loc, t = this.track, o = { s: e.progress - this.laps * t.length, steer: b.steerAngle, brake: b.crash ? 0 : b.brakeOut * Math.min(1, b.v / 20), down: b.crash ? 1 : 0, slope: Math.atan(t.at(t.slope, l.i, l.f) * Math.cos(b.psi - Math.atan2(t.tz[l.i], t.tx[l.i]))) };
    for (const [k, u] of F) this.buf.push(Math.round((o[k] ?? b[k]) / u));
  }
  // Call after every physics step. Returns what happened when a lap is completed.
  step(race) {
    if (race.phase === 'grid') return null;
    const e = race.player; let done = null;
    if (e.laps.length > this.laps) {
      const time = e.laps.at(-1), kind = this.kind(), old = this.best[kind], dare = this.dared ? time - this.challenge.lap.time : null; this.#sample(e);
      done = { kind, time, gap: old ? time - old.time : null, saved: false, dare };
      if (this.buf.length / W <= MAX && (!old || time < old.time)) { const lap = (this.best[kind] = new Lap(time, Int32Array.from(this.buf))); this.save(kind, pack(lap, this.track)); done.saved = true; }
      this.buf = []; this.k = 0; this.laps = e.laps.length;
    }
    if (this.k++ % EVERY === 0 && this.buf.length / W <= MAX) this.#sample(e);
    return done;
  }
}
