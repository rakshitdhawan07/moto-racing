// NPC rider. Uses exactly the same Bike physics and inputs as the player:
// no scripted motion and no rubber-banding, only a better or worse rider.
import { ASSISTS } from './bike.js';
import { G, HALF_WIDTH, wrapAngle } from './track.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Rider {
  constructor(bike, { mu, brake, seed = 1, aggression = 0.5 }) {
    this.bike = bike; this.off = null; this.offTarget = 0; this.side = 0; this.sideT = 0;
    this.aggression = aggression; this.phase = seed * 1.7;
    this.profile = bike.track.speedProfile(mu, brake);
    this.react = 0.12 + ((seed * 37) % 17) / 60;
    bike.assist = ASSISTS.standard; bike.autoGears = true;
    this.p = {};
  }

  update(dt, bikes, time, racing) {
    const b = this.bike, t = b.track, inp = b.input;
    if (!racing || time < this.react) { inp.throttle = racing ? 0.4 : 0; inp.brake = racing ? 0 : 0.3; inp.steer = 0; return; }
    const l = b.loc, v = b.v;
    if (b.crash || this.off === null) { this.off = l.d - t.sample(t.line, l.u + (v * 0.5) / t.ds); if (b.crash) return; }

    // --- traffic: pick a side, or tuck in behind ---------------------------
    let limit = Infinity, want = 0, lo = -HALF_WIDTH + 1, hi = HALF_WIDTH - 1;
    this.sideT -= dt;
    let nearest = null, ng = Infinity;
    for (const o of bikes) {
      if (o === b || o.ghost > 0) continue;
      let gap = o.loc.s - l.s;
      if (gap > t.length / 2) gap -= t.length; else if (gap < -t.length / 2) gap += t.length;
      const dl = o.loc.d - l.d;
      if (Math.abs(gap) < 2.8 && !o.crash) { // alongside: leave racing room
        if (dl > 0) hi = Math.min(hi, o.loc.d - 1.15); else lo = Math.max(lo, o.loc.d + 1.15);
      } else if (gap > 0) {
        const closing = v - o.v, range = 7 + v * 0.18 + Math.max(0, closing) * 1.6;
        if (gap < range && gap < ng && Math.abs(dl) < 2.6) { ng = gap; nearest = o; }
      }
    }
    const lineD = t.sample(t.line, l.u + (v * 0.5) / t.ds);
    if (nearest) {
      const o = nearest, dl = o.loc.d - l.d, closing = v - o.v;
      if (this.sideT <= 0 || o.crash) {
        // Prefer the inside of the upcoming bend, else whichever side has room.
        const k = t.sample(t.k, l.u + 45 / t.ds + v * 0.3);
        let s = Math.abs(k) > 0.003 ? Math.sign(k) : Math.sign(-dl) || (this.phase % 2 > 1 ? 1 : -1);
        const room = s > 0 ? HALF_WIDTH - o.loc.d : HALF_WIDTH + o.loc.d;
        if (room < 2.3) s = -s;
        this.side = s; this.sideT = 1.6;
      }
      if (closing > -1.5 * this.aggression || o.crash || Math.abs(dl) > 0.8) want = o.loc.d + this.side * 1.75 - lineD;
      if (Math.abs(dl) < 0.95 && !o.crash) limit = o.v + Math.max(0, ng - 3.4) * 0.9;
      else if (o.crash && Math.abs(dl) < 1.4) limit = Math.max(12, ng * 1.2);
    }
    want += Math.sin(time * 0.23 + this.phase) * 0.25; // nobody hits the same line twice
    // Work out one legal lateral position, then drift to it at a human rate.
    if (lo > hi) lo = hi = clamp((lo + hi) / 2, -HALF_WIDTH + 1, HALF_WIDTH - 1);
    want = clamp(lineD + want, lo, hi) - lineD;
    const rate = time < 9 ? 1.1 : 2.2;
    this.off += clamp(want - this.off, -rate * dt, rate * dt);

    // --- steering: pure pursuit to a point on the (offset) racing line -------
    const look = 6 + v * 0.5, edge = HALF_WIDTH - 0.8, target = clamp(lineD + this.off, -edge, edge);
    const ahead = clamp(t.sample(t.line, l.u + look / t.ds) + this.off, -edge, edge);
    const p = t.place(l.u + look / t.ds, ahead, this.p);
    const dx = p.x - b.x, dz = p.z - b.z, dist = Math.hypot(dx, dz);
    const alpha = wrapAngle(Math.atan2(dz, dx) - b.psi);
    const k = (2 * Math.sin(alpha)) / dist;
    const base = Math.atan((v * v * t.sample(t.lineK, l.u + (v * 0.25) / t.ds)) / G);
    const lean = clamp(Math.atan((v * v * k) / G), base - 0.28, base + 0.28); // no panic swerves
    inp.steer = clamp(lean / Math.max(0.08, b.maxLean ?? 0.9), -1, 1);

    // --- speed ---------------------------------------------------------------
    const pu = l.u + (v * 0.1) / t.ds;
    let vt = t.sample(this.profile, pu) * (1 - 0.006 * Math.abs(target - lineD));
    if (Math.abs(b.lean) > 0.95 * (b.maxLean ?? 1)) vt = Math.min(vt, v - 0.4);
    if (Math.abs(l.d) > HALF_WIDTH + 0.5) vt = Math.min(vt, 24);
    vt = Math.min(vt, limit);
    const e = vt - v;
    inp.throttle = e > 0 ? clamp(0.15 + e * 0.55, 0, 1) : clamp(0.25 + e * 0.4, 0, 1) * 0.6;
    inp.brake = e < -0.5 ? clamp((-e - 0.5) * 0.38, 0, 1) : 0;
    if (inp.brake > 0) inp.throttle = 0;
  }
}
