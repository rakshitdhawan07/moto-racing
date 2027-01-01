// Reduced-order superbike model. Leaning is what turns the bike: the rider asks
// for a lean angle, the chassis rolls towards it with inertia, and yaw rate
// follows from balance. Tyre grip is a friction ellipse per wheel with
// longitudinal weight transfer, so trail-braking, wheelies, stoppies, lowsides
// and highsides all come out of the same numbers.
import { G, HALF_WIDTH, SURF, wrapAngle } from './track.js';

export const SPEC = {
  m: 268, h: 0.62, a: 0.72, b: 0.70, L: 1.42, rw: 0.32,
  gears: [11.4, 9.1, 7.7, 6.75, 6.05, 5.55],
  idle: 1300, redline: 14200, limiter: 14500,
  cdaTuck: 0.31, cdaUp: 0.46,
};
const TORQUE = [[0, 40], [3000, 62], [6000, 84], [8500, 102], [11000, 114], [13000, 109], [14200, 100], [14500, 90], [16000, 0]];
export function torqueAt(rpm) {
  for (let i = 1; i < TORQUE.length; i++) {
    if (rpm <= TORQUE[i][0]) {
      const [r0, t0] = TORQUE[i - 1], [r1, t1] = TORQUE[i];
      return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0);
    }
  }
  return 0;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (v, t, d) => (v < t ? Math.min(t, v + d) : Math.max(t, v - d));

export const ASSISTS = {
  beginner: { abs: true, tc: true, wheelie: true, stability: 1, autoBrake: true, slipLimit: 0.9 },
  standard: { abs: true, tc: true, wheelie: true, stability: 0.6, autoBrake: false, slipLimit: 0.6 },
  pro: { abs: false, tc: false, wheelie: false, stability: 0, autoBrake: false, slipLimit: 0.38 },
};

export class Bike {
  constructor(track, id) {
    this.track = track; this.id = id;
    this.loc = { u: 0, i: 0, f: 0, s: 0, d: 0 };
    this.input = { throttle: 0, brake: 0, rear: 0, steer: 0, up: false, down: false };
    this.assist = ASSISTS.standard;
    this.autoGears = true;
    this.grip = 1; this.power = 1;
    this.prev = {};
    this.crashCount = 0;
    this.reset(0, 0, 0);
  }

  reset(u, d, v) {
    const p = this.track.place(u, d, {});
    Object.assign(this, {
      x: p.x, z: p.z, y: p.y, psi: p.psi, v, lean: 0, leanRate: 0, ax: 0, ay: 0, yawRate: 0,
      pitch: 0, pitchRate: 0, slide: 0, slideRate: 0, slipT: 0, gear: 1, rpm: SPEC.idle, cut: 0, shiftWait: 0,
      wheelF: 0, wheelR: 0, spin: 0, lockF: false, tcActive: false, absActive: false, draft: 0,
      susF: 0, susR: 0, susFv: 0, susRv: 0, steerAngle: 0, tuck: 0, hang: 0, useF: 0, useR: 0,
      crash: null, ghost: 0, surf: SURF.tarmac, hit: 0, throttleOut: 0, brakeOut: 0,
    });
    this.track.locate(this.x, this.z, u, this.loc);
    while (this.gear < 6 && this.rpmIn(this.gear) > 11000) this.gear++;
    this.savePrev();
  }

  savePrev() {
    const p = this.prev;
    p.x = this.x; p.y = this.y; p.z = this.z; p.psi = this.psi; p.lean = this.lean; p.pitch = this.pitch;
    p.slide = this.slide; p.susF = this.susF; p.susR = this.susR; p.hang = this.hang; p.tuck = this.tuck;
  }

  rpmIn(g) { return ((this.v / SPEC.rw) * SPEC.gears[g - 1] * 60) / (2 * Math.PI); }

  doCrash(type) {
    if (this.crash) return;
    this.crash = {
      type, t: 0, side: Math.sign(this.lean) || 1, spin: (Math.sign(this.lean) || 1) * (type === 'highside' ? 5 : 2.4),
      vx: Math.cos(this.psi) * this.v, vz: Math.sin(this.psi) * this.v,
      rider: { x: this.x, z: this.z, y: this.y + 0.7, vx: Math.cos(this.psi) * this.v * 0.93, vz: Math.sin(this.psi) * this.v * 0.93, vy: type === 'lowside' ? 0.6 : 4.2, roll: 0, psi: this.psi },
    };
    this.crashCount++;
  }

  #stepCrash(dt) {
    const c = this.crash, t = this.track, r = c.rider;
    c.t += dt;
    const slow = (o, mu) => {
      const sp = Math.hypot(o.vx, o.vz), k = sp > 0 ? Math.max(0, sp - mu * G * dt) / sp : 0;
      o.vx *= k; o.vz *= k; return sp * k;
    };
    this.v = slow(c, this.surf.name === 'gravel' ? 1.0 : 0.62);
    this.psi += c.spin * dt * clamp(this.v / 12, 0, 1);
    this.lean = approach(this.lean, c.side * 1.42, 5 * dt);
    this.pitch = approach(this.pitch, 0, 3 * dt); this.slide = approach(this.slide, 0, 2 * dt);
    this.x += c.vx * dt; this.z += c.vz * dt;
    this.#wall(c, true);
    if (r.y <= 0.0001 + (r.ground ?? -1e9) || r.vy === 0) slow(r, 0.72);
    r.vy -= G * dt; r.y += r.vy * dt; r.x += r.vx * dt; r.z += r.vz * dt;
    const q = t.locate(r.x, r.z, r.u ?? this.loc.u, (r.loc ??= {}));
    r.u = q.u;
    const w = q.d > 0 ? t.wallR[q.i] - 0.6 : t.wallL[q.i] - 0.6;
    if (Math.abs(q.d) > w) {
      const p = t.place(q.u, Math.sign(q.d) * w, {}); r.x = p.x; r.z = p.z; r.vx *= 0.3; r.vz *= 0.3;
    }
    r.ground = t.heightAt(q.i, q.f, q.d);
    if (r.y < r.ground) { r.y = r.ground; r.vy = r.vy < -2 ? -r.vy * 0.25 : 0; }
    const rs = Math.hypot(r.vx, r.vz); r.speed = rs;
    r.roll += rs * dt * 0.55;
    this.rpm = approach(this.rpm, SPEC.idle, 9000 * dt);
    this.throttleOut = 0; this.brakeOut = 0; this.ax = 0; this.ay = 0;
    if ((c.t > 2.6 && this.v < 1 && rs < 1) || c.t > 5.5) {
      const u = this.loc.u, d = clamp(t.sample(t.line, u), -4, 4);
      this.reset(u, d, 13); this.ghost = 2.5;
    }
  }

  // Barriers. Returns after sliding the bike along the wall; hard hits crash.
  #wall(vel, crashed) {
    const t = this.track, l = t.locate(this.x, this.z, this.loc.u, this.loc);
    const lim = (l.d > 0 ? t.wallR[l.i] : t.wallL[l.i]) - 0.55;
    if (Math.abs(l.d) > lim) {
      const side = Math.sign(l.d), p = t.place(l.u, side * lim, {});
      this.x = p.x; this.z = p.z; l.d = side * lim;
      const nx = -Math.sin(p.psi) * side, nz = Math.cos(p.psi) * side; // outward
      if (crashed) {
        const vn = vel.vx * nx + vel.vz * nz;
        if (vn > 0) { vel.vx -= nx * vn * 1.25; vel.vz -= nz * vn * 1.25; if (vn > 3) this.hit = vn; }
      } else {
        const rel = wrapAngle(this.psi - p.psi), vn = this.v * Math.sin(rel) * side;
        if (vn > 0) {
          this.hit = vn;
          if (vn > 6.5) return this.doCrash('impact');
          const along = Math.cos(rel) >= 0 ? 0 : Math.PI;
          this.psi = p.psi + along - side * 0.03 * (along ? -1 : 1);
          this.v = Math.max(0, this.v - vn * 1.2);
          this.lean *= 0.5;
        }
      }
    }
    this.y = t.heightAt(l.i, l.f, l.d);
  }

  step(dt) {
    this.savePrev();
    this.hit = 0;
    if (this.ghost > 0) this.ghost -= dt;
    if (this.crash) return this.#stepCrash(dt);
    const S = SPEC, t = this.track, l = this.loc, inp = this.input, as = this.assist;
    const surf = (this.surf = t.surfaceAt(l.i, l.d));
    const mu = surf.mu * this.grip;
    const cp = Math.cos(this.psi), sp = Math.sin(this.psi);
    const txx = t.at(t.tx, l.i, l.f), tzz = t.at(t.tz, l.i, l.f);
    const dirDot = cp * txx + sp * tzz;
    const kv = t.at(t.kv, l.i, l.f), bank = t.at(t.bank, l.i, l.f) * dirDot, slope = t.at(t.slope, l.i, l.f) * dirDot;
    const v = this.v;
    const N = Math.max(0.25 * S.m * G, S.m * (G + v * v * kv));

    // --- gearbox -----------------------------------------------------------
    this.cut = Math.max(0, this.cut - dt); this.shiftWait = Math.max(0, this.shiftWait - dt);
    let want = 0;
    if (this.autoGears) {
      if (this.shiftWait <= 0) {
        if (this.rpm > 13700 && this.gear < 6 && inp.throttle > 0.3 && this.rpmIn(this.gear) > 13300) want = 1;
        else if (this.gear > 1 && this.rpmIn(this.gear - 1) < (inp.brake > 0.1 ? 11800 : inp.throttle > 0.7 ? 10300 : 8200)) want = -1;
      }
    } else if (inp.up) want = 1; else if (inp.down) want = -1;
    inp.up = inp.down = false;
    if (want === 1 && this.gear < 6) { this.gear++; this.cut = 0.055; this.shiftWait = 0.28; this.shifted = 1; }
    if (want === -1 && this.gear > 1 && this.rpmIn(this.gear - 1) < S.limiter) { this.gear--; this.cut = 0.07; this.shiftWait = 0.16; this.shifted = -1; }
    const ratio = S.gears[this.gear - 1];
    const wheelRpm = this.rpmIn(this.gear) * (1 + this.spin);
    const clutch = this.gear === 1 ? S.idle + inp.throttle * 8200 : S.idle; // slipping clutch off the line
    this.rpm = approach(this.rpm, Math.min(S.limiter + 100, Math.max(wheelRpm, clutch)), 60000 * dt);

    // --- lean --------------------------------------------------------------
    const latMax = Math.max(0.12, mu * 0.97 + Math.abs(bank) * 0.6);
    const lowSpeed = Math.atan((v * v) / (3.6 * G)); // steering lock limits lean at walking pace
    const gripLean = Math.atan(latMax * (as.tc ? 1 : 1.05));
    // On loose ground the rider naturally picks the bike up, but only so fast.
    const maxLean = Math.min(lowSpeed, gripLean, 1.0);
    let cmd = clamp(inp.steer, -1, 1) * maxLean;
    if (as.stability && Math.abs(inp.steer) < 0.03 && dirDot > 0.8 && v > 8) {
      // Rider settles the bike parallel to the road when no input is given.
      const err = wrapAngle(Math.atan2(tzz, txx) - this.psi), k = t.at(t.k, l.i, l.f);
      if (Math.abs(k) < 0.004) cmd = Math.atan((v * (v * k + err * 0.9)) / G) * as.stability;
      cmd = clamp(cmd, -0.35, 0.35);
    }
    this.maxLean = maxLean;
    const w0 = 8.2 / (1 + v / 95), rateCap = 2.7 / (1 + v / 130);
    let la = w0 * w0 * (cmd - this.lean) - 2 * 0.95 * w0 * this.leanRate;
    this.leanRate = clamp(this.leanRate + la * dt, -rateCap, rateCap);
    this.lean += this.leanRate * dt;

    // --- loads and grip budget ---------------------------------------------
    const aLatWant = Math.tan(this.lean) * (N / S.m);
    const FyWant = S.m * (aLatWant - G * bank);
    const Nf0 = (N * S.b) / S.L - (S.m * this.ax * S.h) / S.L, Nr0 = (N * S.a) / S.L + (S.m * this.ax * S.h) / S.L;
    const Nf = clamp(Nf0, 0, N), Nr = clamp(Nr0, 0, N);
    const rem = (mn, fy) => Math.sqrt(Math.max(0, mn * mn - fy * fy));
    const latF = (FyWant * S.b) / S.L, latR = (FyWant * S.a) / S.L;
    const remF = rem(mu * Math.max(Nf, 0.18 * N), latF), remR = rem(mu * Math.max(Nr, 0.12 * N), latR);

    // --- drive ---------------------------------------------------------------
    let thr = this.cut > 0 ? 0 : inp.throttle;
    if (this.rpm > S.limiter) thr = 0;
    const eng = torqueAt(this.rpm) * this.power;
    let drive = (thr * eng * ratio * 0.93) / S.rw;
    const engBrake = inp.throttle < 0.05 && v > 2 ? ((6 + (this.rpm / S.redline) * 20) * ratio) / S.rw : 0;
    this.tcActive = false;
    if (as.wheelie) {
      const cap = ((N * S.b) / S.h) * 0.93; // keep a little weight on the front
      if (drive > cap) drive = cap;
    }
    if (as.tc && drive > remR * 0.94) { drive = remR * 0.94; this.tcActive = v > 6 && thr > 0.2; }
    let spinT = 0;
    if (drive > remR) { spinT = clamp((drive - remR) / (mu * N), 0, 0.5); drive = remR * 0.88; }
    this.spin = approach(this.spin, spinT, 3 * dt);

    // --- brakes ----------------------------------------------------------------
    let bf = inp.brake * 3350, br = inp.brake * 420 + inp.rear * 1300 + engBrake;
    this.absActive = false; this.lockF = false;
    if (as.abs) {
      const cap = Math.min(remF * 0.94, ((N * S.a) / S.h) * 0.86);
      if (bf > cap) { this.absActive = bf > cap * 1.08 && inp.brake > 0.5; bf = cap; }
      br = Math.min(br, remR * 0.8, Math.max(0, Nr0) * mu * 0.7);
    } else {
      if (bf > remF && v > 3) { this.lockF = true; bf = remF * 0.8; }
      if (br > remR) { this.slideRate += Math.sign(this.lean || 1) * 1.6 * dt; br = remR * 0.85; }
    }
    if (v < 0.4) { bf = Math.min(bf, (S.m * v) / dt); br = Math.min(br, (S.m * v) / dt); }
    this.brakeOut = inp.brake; this.throttleOut = thr;

    // --- drag, slope, integration of speed -------------------------------------
    const wantTuck = inp.throttle > 0.8 && Math.abs(this.lean) < 0.35 && v > 32 && inp.brake < 0.05 ? 1 : 0;
    this.tuck += (wantTuck - this.tuck) * Math.min(1, dt * 4);
    const cda = S.cdaUp + (S.cdaTuck - S.cdaUp) * this.tuck;
    const drag = 0.6 * cda * v * v * (1 - this.draft) + 0.014 * N * Math.min(1, v) + surf.drag * S.m * Math.min(1, v / 6);
    let F = drive - bf - br - drag - S.m * G * slope;
    const ax = F / S.m;
    this.ax += (ax - this.ax) * Math.min(1, dt * 22);
    let nv = v + ax * dt;
    if (nv < 0) nv = 0;
    this.v = nv;

    // --- lateral ------------------------------------------------------------------
    const capLat = mu * N;
    const demand = Math.abs(FyWant);
    let factor = 1;
    if (demand > capLat) factor = capLat / demand;
    if (this.lockF) factor *= 0.55;
    this.useF = Math.hypot(latF, bf) / (mu * Math.max(Nf, 1)); this.useR = Math.hypot(latR, drive - br) / (mu * Math.max(Nr, 1));
    const slip = 1 / factor - 1;
    this.slipT = clamp(this.slipT + (slip > 0.03 ? (0.25 + slip) * dt * (0.4 + Math.abs(this.lean)) * 1.5 : -dt * 1.5), 0, 2);
    const aLat = (FyWant * factor) / S.m + G * bank;
    this.yawRate = v > 0.6 ? clamp(aLat / Math.max(v, 2.5), -2.2, 2.2) : 0;
    this.ay = aLat;
    this.psi = wrapAngle(this.psi + this.yawRate * dt);
    if (this.slipT > as.slipLimit) return this.doCrash('lowside');

    // --- rear slide: spring-damped yaw of the chassis against its path -------------
    const push = (this.spin * 9 + (this.tcActive ? 0.25 : 0)) * -Math.sin(this.lean) * -1;
    this.slideRate += (push * 6 - this.slide * 55 - this.slideRate * 9) * dt;
    this.slide += this.slideRate * dt;
    if (Math.abs(this.slide) > 0.42) return this.doCrash(Math.abs(this.lean) > 0.3 && inp.throttle < 0.5 ? 'highside' : 'lowside');

    // --- wheelie / stoppie: rigid rotation about the wheel still on the ground -----
    const I = S.m * (S.b * S.b + S.h * S.h) * 1.25, gN = N / S.m, R = Math.hypot(S.b, S.h);
    if (this.pitch > 0 || (Nf0 <= 0 && drive > 0)) {
      const al = Math.atan2(S.h, S.b) + this.pitch;
      const M = S.m * R * (((drive - bf - br) / S.m) * Math.sin(al) - gN * Math.cos(al));
      this.pitchRate += (M / I) * dt; this.pitch += this.pitchRate * dt;
      if (this.pitch <= 0) { this.susFv += this.pitchRate * 1.2; this.pitch = 0; this.pitchRate = 0; }
      if (this.pitch > 1.15) return this.doCrash('highside');
    } else if (this.pitch < 0 || (Nr0 <= 0 && bf > 0)) {
      const al = Math.atan2(S.h, S.a) - this.pitch;
      const M = S.m * R * ((bf / S.m) * Math.sin(al) - gN * Math.cos(al));
      this.pitchRate -= (M / I) * dt; this.pitch += this.pitchRate * dt;
      if (this.pitch >= 0) { this.pitch = 0; this.pitchRate = 0; }
      if (this.pitch < -0.95) return this.doCrash('highside');
    }

    // --- suspension (feeds the visuals and camera) ----------------------------------
    const rough = surf.bump * Math.min(1, v / 25) * Math.sin(this.wheelF * (surf.name === 'kerb' ? 1.4 : 0.9)) * 0.02;
    const tf = clamp((Nf / (S.m * G) - 0.49) * 0.075, -0.05, 0.07) + rough, tr = clamp((Nr / (S.m * G) - 0.51) * 0.06, -0.05, 0.05) + rough * 0.7;
    this.susFv += ((tf - this.susF) * 420 - this.susFv * 26) * dt; this.susF += this.susFv * dt;
    this.susRv += ((tr - this.susR) * 420 - this.susRv * 26) * dt; this.susR += this.susRv * dt;
    this.hang += (clamp(this.lean / 0.8, -1, 1) - this.hang) * Math.min(1, dt * 6);
    // Counter-steer shows up as bars turning away from the roll direction.
    this.steerAngle = clamp((v > 1 ? Math.atan((S.L * this.yawRate) / Math.max(v, 3)) : 0) - this.leanRate * 0.035 - this.slide * 0.8, -0.5, 0.5);
    this.wheelF += ((this.lockF ? 0.1 : 1) * nv * dt) / 0.3; this.wheelR += (nv * (1 + this.spin) * dt) / S.rw;

    this.x += Math.cos(this.psi) * nv * dt; this.z += Math.sin(this.psi) * nv * dt;
    this.#wall(null, false);
  }
}

// Slipstream and contact between bikes.
export function interact(bikes, dt) {
  for (const b of bikes) b.draftT = 0;
  for (let i = 0; i < bikes.length; i++) {
    for (let j = i + 1; j < bikes.length; j++) {
      const a = bikes[i], b = bikes[j], dx = b.x - a.x, dz = b.z - a.z;
      if (dx * dx + dz * dz > 900) continue;
      const c = Math.cos(a.psi), s = Math.sin(a.psi);
      const lon = dx * c + dz * s, lat = -dx * s + dz * c;
      if (Math.abs(lat) < 1.3 && Math.abs(a.y - b.y) < 3) {
        const gain = 0.34 * (1 - Math.abs(lat) / 1.3) * clamp(1.15 - Math.abs(lon) / 28, 0, 1);
        if (lon > 1.5) a.draftT = Math.max(a.draftT, gain); else if (lon < -1.5) b.draftT = Math.max(b.draftT, gain);
      }
      if (a.crash || b.crash || a.ghost > 0 || b.ghost > 0) continue;
      const W = 0.72, Ln = 2.05;
      if (Math.abs(lat) < W && Math.abs(lon) < Ln) {
        const px = W - Math.abs(lat), pl = Ln - Math.abs(lon), rel = a.v - b.v;
        if (pl < px * 1.2 && Math.abs(rel) > 0) {
          // Nose to tail: rear bike loses speed, front one gets nudged.
          const back = lon > 0 ? a : b, front = lon > 0 ? b : a, dv = back.v - front.v;
          if (dv > 0) {
            back.hit = Math.max(back.hit, dv); front.hit = Math.max(front.hit, dv * 0.6);
            if (dv > 11) { back.doCrash('impact'); if (dv > 17) front.doCrash('impact'); } else { back.v -= dv * 0.62; front.v += dv * 0.32; }
          }
          const q = back === a ? -1 : 1;
          back.x += c * q * pl * 0.5; back.z += s * q * pl * 0.5;
        } else {
          // Fairing to fairing: push apart and upset both chassis a little.
          const q = (Math.sign(lat) || 1) * px * 0.5;
          a.x += s * q; a.z -= c * q; b.x -= s * q; b.z += c * q;
          const k = Math.sign(lat) || 1;
          a.leanRate -= k * 5 * dt; b.leanRate += k * 5 * dt;
          a.hit = Math.max(a.hit, 0.8); b.hit = Math.max(b.hit, 0.8);
        }
      }
    }
  }
  for (const b of bikes) b.draft += (b.draftT - b.draft) * Math.min(1, dt * 3);
}
export { HALF_WIDTH };
