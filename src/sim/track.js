// Circuit definition and all geometry queries. No rendering code in here, so
// the whole simulation can run headlessly in Node.
//
// Conventions (shared by every sim file):
//   heading psi -> forward = (cos psi, sin psi) in (x, z); right = (-sin psi, cos psi)
//   +d = right of centreline, +curvature = right-hand bend, +lean = leaning right
export const HALF_WIDTH = 6.5;
export const KERB_WIDTH = 1.3;
export const G = 9.81;

// Every circuit starts at (0, 0) heading +x, with a flat straight along z = 0 from about x = -260 to 260: the pits,
// main grandstands and start gantry stand there. The rest may go anywhere on the +z side. Points are x, z, elevation.
export const CIRCUITS = {
  meridian: { name: 'Meridian Raceway', theme: { dry: 0, conifers: 0.45, hills: 1 }, points: [
  [0, 0, 0], [140, 0, 0], [280, 0, 0.5], [410, 4, 2], [510, 40, 4], [560, 130, 6], [520, 220, 8],
  [420, 262, 10], [335, 315, 13], [335, 410, 17], [420, 470, 21], [500, 540, 24], [505, 640, 25],
  [420, 705, 23], [310, 680, 19], [225, 600, 15], [130, 545, 13], [25, 565, 15], [-65, 640, 18],
  [-180, 685, 19], [-290, 640, 16], [-325, 535, 12], [-275, 440, 9], [-165, 395, 8], [-90, 320, 8],
  [-125, 225, 7], [-235, 200, 5], [-360, 225, 4], [-480, 215, 3], [-560, 150, 1.5], [-550, 55, 0.5],
  [-460, 6, 0], [-320, 0, 0], [-160, 0, 0],
  ] },
  kestrel: { name: 'Kestrel Hill', theme: { dry: 1, conifers: 0.8, hills: 1.7 }, points: [
  [0, 0, 0], [120, 0, 0], [240, 0, 0.5], [345, 3, 2], [415, 38, 5], [418, 100, 8], [355, 132, 11],
  [250, 124, 14], [140, 114, 18], [55, 130, 22], [25, 185, 25], [62, 240, 28], [160, 250, 31], [275, 240, 35],
  [375, 250, 39], [432, 305, 42], [405, 375, 45], [315, 398, 48], [210, 380, 52], [110, 385, 56], [20, 430, 59],
  [-70, 470, 60], [-155, 440, 55], [-180, 355, 46], [-240, 295, 38], [-330, 300, 31], [-400, 262, 24], [-398, 185, 15],
  [-440, 125, 7], [-478, 70, 2.5], [-455, 18, 0.5], [-380, 0, 0], [-280, 0, 0], [-140, 0, 0],
  ] },
};

const mod = (i, n) => ((i % n) + n) % n;

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
}

function resample(pts, step) {
  const n = pts.length, cum = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[n], count = Math.round(total / step), out = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = (i * total) / count;
    while (cum[j + 1] < s) j++;
    const f = (s - cum[j]) / (cum[j + 1] - cum[j]), a = pts[j], b = pts[(j + 1) % n];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
  }
  return { pts: out, total };
}

export function smoothLoop(arr, radius, passes = 2) {
  const n = arr.length;
  let a = Float64Array.from(arr);
  for (let p = 0; p < passes; p++) {
    const b = new Float64Array(n);
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += a[mod(k, n)];
    for (let i = 0; i < n; i++) {
      b[i] = sum / (2 * radius + 1);
      sum += a[mod(i + radius + 1, n)] - a[mod(i - radius, n)];
    }
    a = b;
  }
  return a;
}

export class Track {
  constructor(id = 'meridian') {
    const C = CIRCUITS[id]; this.id = id; this.name = C.name; this.theme = C.theme;
    const raw = [], P = C.points, m = P.length;
    for (let i = 0; i < m; i++) {
      for (let k = 0; k < 40; k++) {
        const q = [0, 1, 2].map((c) => catmull(P[mod(i - 1, m)][c], P[i][c], P[(i + 1) % m][c], P[(i + 2) % m][c], k / 40));
        raw.push(q);
      }
    }
    let { pts } = resample(raw, 2);
    // Smoothing gives the clothoid-like curvature ramps real circuits have.
    const xs = smoothLoop(pts.map((p) => p[0]), 6, 3), zs = smoothLoop(pts.map((p) => p[1]), 6, 3);
    const ys = smoothLoop(pts.map((p) => p[2]), 14, 3);
    const r = resample(pts.map((_, i) => [xs[i], zs[i], ys[i]]), 2);
    pts = r.pts;
    const n = (this.n = pts.length);
    this.length = r.total;
    this.ds = r.total / n;
    this.x = Float64Array.from(pts, (p) => p[0]);
    this.z = Float64Array.from(pts, (p) => p[1]);
    this.y = Float64Array.from(pts, (p) => p[2]);
    this.tx = new Float64Array(n); this.tz = new Float64Array(n);
    this.psi = new Float64Array(n);
    this.slope = new Float64Array(n);
    let k = new Float64Array(n);
    const { x, y, z, ds } = this;
    for (let i = 0; i < n; i++) {
      const a = mod(i - 1, n), b = (i + 1) % n;
      const dx = x[b] - x[a], dz = z[b] - z[a], l = Math.hypot(dx, dz);
      this.tx[i] = dx / l; this.tz[i] = dz / l;
      this.psi[i] = Math.atan2(dz, dx);
      this.slope[i] = (y[b] - y[a]) / (2 * ds);
    }
    for (let i = 0; i < n; i++) k[i] = wrapAngle(this.psi[(i + 1) % n] - this.psi[mod(i - 1, n)]) / (2 * ds);
    this.k = smoothLoop(k, 3, 2);
    this.kv = smoothLoop(this.slope.map((_, i) => (this.slope[(i + 1) % n] - this.slope[mod(i - 1, n)]) / (2 * ds)), 4, 2);
    // Banking: inside edge lower, up to ~5 degrees.
    this.bank = smoothLoop(this.k.map((c) => Math.max(-0.085, Math.min(0.085, c * 5))), 10, 2);
    this.#computeRunoff();
    this.#computeLine();
  }

  #computeRunoff() {
    const { n, k } = this, L = new Float64Array(n), R = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const main = this.x[i] > -330 && this.x[i] < 330 && Math.abs(this.z[i]) < 12;
      // Widen the outside of a bend, including the stretch where a missed
      // braking point would send you.
      let kl = 0, kr = 0;
      for (let q = -25; q <= 25; q++) { const c = k[mod(i + q, n)]; kl = Math.max(kl, c); kr = Math.max(kr, -c); }
      const w = main ? 9.5 : 13;
      L[i] = w + 13 * Math.min(1, kl / 0.009); R[i] = w + 13 * Math.min(1, kr / 0.009);
    }
    this.wallL = smoothLoop(L, 12, 2); this.wallR = smoothLoop(R, 12, 2);
    for (let i = 0; i < n; i++) { // never fold the ribbon over the centre of a bend
      if (k[i] > 0) this.wallR[i] = Math.min(this.wallR[i], 0.72 / k[i]);
      if (k[i] < 0) this.wallL[i] = Math.min(this.wallL[i], -0.72 / k[i]);
    }
  }

  // Minimum-curvature racing line: coarse relaxation, then refined to 2 m.
  #computeLine() {
    const { n } = this, lim = HALF_WIDTH - 1.0, stride = 8, m = Math.floor(n / stride);
    const idx = Array.from({ length: m }, (_, j) => Math.round((j * n) / m) % n);
    const d = new Float64Array(m);
    const px = (j) => this.x[idx[j]] - this.tz[idx[j]] * d[j];
    const pz = (j) => this.z[idx[j]] + this.tx[idx[j]] * d[j];
    for (let it = 0; it < 2500; it++) {
      for (let j = 0; j < m; j++) {
        const a = mod(j - 2, m), b = mod(j - 1, m), c = (j + 1) % m, e = (j + 2) % m;
        // Stationary point of the discrete bending energy with neighbours fixed.
        const wx = (4 * (px(b) + px(c)) - px(a) - px(e)) / 6, wz = (4 * (pz(b) + pz(c)) - pz(a) - pz(e)) / 6;
        const i = idx[j];
        const nd = (wx - this.x[i]) * -this.tz[i] + (wz - this.z[i]) * this.tx[i];
        d[j] = Math.max(-lim, Math.min(lim, d[j] + 1.2 * (nd - d[j])));
      }
    }
    const fine = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const u = (i * m) / n, j = Math.floor(u);
      fine[i] = catmull(d[mod(j - 1, m)], d[j % m], d[(j + 1) % m], d[(j + 2) % m], u - j);
    }
    this.line = smoothLoop(fine, 5, 2);
    const lx = (i) => this.x[mod(i, n)] - this.tz[mod(i, n)] * this.line[mod(i, n)];
    const lz = (i) => this.z[mod(i, n)] + this.tx[mod(i, n)] * this.line[mod(i, n)];
    const lk = new Float64Array(n);
    this.lineDs = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const h1 = Math.atan2(lz(i) - lz(i - 3), lx(i) - lx(i - 3)), h2 = Math.atan2(lz(i + 3) - lz(i), lx(i + 3) - lx(i));
      const len = Math.hypot(lx(i + 3) - lx(i - 3), lz(i + 3) - lz(i - 3)) / 2;
      lk[i] = wrapAngle(h2 - h1) / len;
      this.lineDs[i] = len / 3;
    }
    this.lineK = smoothLoop(lk, 4, 2);
    this.lineSpeed = this.speedProfile(1.12, 8.4);
  }

  // Fastest speed at each sample given a lateral grip coefficient and braking ability.
  speedProfile(mu, brake) {
    const { n } = this, v = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const k = Math.abs(this.lineK[i]) + 1e-5;
      // Over a crest the tyres unload, which costs grip in proportion to v^2.
      const den = k + mu * Math.max(0, -this.kv[i]);
      v[i] = Math.min(95, Math.sqrt((G * (mu + Math.abs(this.bank[i]) * 0.8)) / den));
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const nx = (i + 1) % n, use = Math.min(1, (v[nx] * v[nx] * Math.abs(this.lineK[nx])) / (mu * G));
        const a = brake * Math.sqrt(Math.max(0.05, 1 - use * use)) + G * this.slope[i] + 0.0007 * v[nx] * v[nx];
        v[i] = Math.min(v[i], Math.sqrt(v[nx] * v[nx] + 2 * Math.max(1, a) * this.lineDs[i]));
      }
    }
    return v;
  }

  // Nearest point query. `hint` is the previous index; without it, searches everything.
  locate(px, pz, hint, out) {
    const { n, x, z } = this;
    let best = -1, bd = Infinity;
    const lo = hint === undefined ? 0 : Math.floor(hint) - 8, hi = hint === undefined ? n - 1 : Math.floor(hint) + 8;
    for (let q = lo; q <= hi; q++) {
      const i = mod(q, n), dx = px - x[i], dz = pz - z[i], dd = dx * dx + dz * dz;
      if (dd < bd) { bd = dd; best = i; }
    }
    const along = (px - x[best]) * this.tx[best] + (pz - z[best]) * this.tz[best];
    const kd = 1 - this.k[best] * ((px - x[best]) * -this.tz[best] + (pz - z[best]) * this.tx[best]);
    const u = best + Math.max(-1, Math.min(1, along / this.ds / Math.max(0.25, kd)));
    out.u = mod(u, n);
    const i = Math.floor(out.u) % n, f = out.u - Math.floor(out.u);
    const cx = this.at(x, i, f), cz = this.at(z, i, f), tx = this.at(this.tx, i, f), tz = this.at(this.tz, i, f);
    out.i = i; out.f = f;
    out.s = out.u * this.ds;
    out.d = (px - cx) * -tz + (pz - cz) * tx;
    return out;
  }

  at(arr, i, f) { return arr[i] + (arr[(i + 1) % this.n] - arr[i]) * f; }
  sample(arr, u) { const w = mod(u, this.n), i = Math.floor(w); return this.at(arr, i % this.n, w - i); }

  heightAt(i, f, d) {
    const e = HALF_WIDTH + KERB_WIDTH;
    return this.at(this.y, i, f) - Math.max(-e, Math.min(e, d)) * this.at(this.bank, i, f);
  }

  hasKerb(i, side) { // side: +1 right, -1 left
    const { n, k } = this;
    for (let q = -10; q <= 10; q += 5) if (k[mod(i + q, n)] * side > 0.0045) return true;
    for (let q = -34; q <= -14; q += 5) if (k[mod(i + q, n)] * side < -0.007) return true; // exit kerb
    return false;
  }

  isGravel(i, d) {
    const w = d > 0 ? this.wallR[i] : this.wallL[i];
    return w > 19 && Math.abs(d) > 10.5;
  }

  surfaceAt(i, d) {
    const a = Math.abs(d);
    if (a <= HALF_WIDTH) return SURF.tarmac;
    if (a <= HALF_WIDTH + KERB_WIDTH && this.hasKerb(i, Math.sign(d))) return SURF.kerb;
    return this.isGravel(i, d) ? SURF.gravel : SURF.grass;
  }

  place(u, d, out) {
    const w = mod(u, this.n), i = Math.floor(w) % this.n, f = w - Math.floor(w);
    const tx = this.at(this.tx, i, f), tz = this.at(this.tz, i, f);
    out.x = this.at(this.x, i, f) - tz * d;
    out.z = this.at(this.z, i, f) + tx * d;
    out.y = this.heightAt(i, f, d);
    out.psi = Math.atan2(tz, tx);
    return out;
  }
}

export const SURF = {
  tarmac: { name: 'tarmac', mu: 1.38, drag: 0, bump: 0.05 },
  kerb: { name: 'kerb', mu: 1.22, drag: 0, bump: 0.55 },
  grass: { name: 'grass', mu: 0.58, drag: 1.1, bump: 0.8 },
  gravel: { name: 'gravel', mu: 0.55, drag: 4.2, bump: 1.0 },
};

export function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
