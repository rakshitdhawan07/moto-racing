import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF_WIDTH as HW, KERB_WIDTH as KW } from '../sim/track.js';
import * as T from './textures.js';
import { HORIZON } from './sky.js';

const CHUNK = 90;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) { const i = Math.floor(x), j = Math.floor(z); let u = x - i, v = z - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; }
const fbm = (x, z) => vnoise(x, z) * 0.55 + vnoise(x * 2.1 + 9, z * 2.1) * 0.28 + vnoise(x * 4.3, z * 4.3 + 5) * 0.17;

// Cards are lit by their authored normals from both sides (three.js would
// otherwise flip them and turn half of every tree black).
function foliage(m) { m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/float faceDirection = [^;]+;/, 'float faceDirection = 1.0;')); }; return m; }

export class World {
  constructor(scene, track, quality) {
    this.scene = scene; this.t = track; this.group = new THREE.Group(); scene.add(this.group);
    const tx = (this.tx = T.surfaces());
    const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, ...o });
    this.mat = {
      road: std({ map: tx.asphalt, normalMap: tx.asphaltN, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.84 }),
      grass: std({ map: tx.grass, roughness: 1, envMapIntensity: 0.6 }),
      gravel: std({ map: tx.gravel, normalMap: tx.gravelN, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      kerb: std({ map: T.kerb(), roughness: 0.6 }),
      paint: std({ roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      armco: std({ map: T.armco(), roughness: 0.45, metalness: 0.55, side: THREE.DoubleSide, alphaTest: 0.5 }),
      tyres: std({ map: T.tyres(), roughness: 0.9, side: THREE.DoubleSide }),
      concrete: std({ map: tx.asphalt, roughness: 0.9, side: THREE.DoubleSide }),
      banner: std({ map: T.banners(), roughness: 0.6, side: THREE.DoubleSide }),
      fence: std({ map: T.fence(), roughness: 0.5, metalness: 0.4, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    };
    this.#road(); this.#walls(); this.#terrain(); this.#buildings(); this.#markers(); this.#trees(quality); if (quality !== 'low') this.#tufts();
    this.#guide();
    for (const m of this.group.children) { m.matrixAutoUpdate = false; m.updateMatrix(); }
  }

  // Generic strip along the track. cols(i) -> [[d, height offset, r, g, b, u], ...]
  #strip(i0, i1, cols, vScale, mat, { shadow = true, worldUV = 0 } = {}) {
    const t = this.t, pos = [], col = [], uv = [], idx = []; let w = 0; const o = {};
    for (let i = i0; i <= i1; i++) {
      const c = cols(i % t.n); w = c.length;
      for (const [d, h, r, g, b, u] of c) {
        t.place(i, d, o); pos.push(o.x, o.y + h, o.z); col.push(r, g, b);
        if (worldUV) uv.push(o.x * worldUV, o.z * worldUV); else uv.push(u, i * t.ds * vScale);
      }
    }
    for (let q = 0; q < i1 - i0; q++) for (let k = 0; k < w - 1; k++) { const a = q * w + k, b = a + 1, c = a + w, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    // +d is to the right, so (a, c, b) faces down on flat strips: flip.
    for (let q = 0; q < idx.length; q += 3) [idx[q], idx[q + 1]] = [idx[q + 1], idx[q]];
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = shadow; this.group.add(m); return m;
  }
  #chunks(fn) { for (let i = 0; i < this.t.n; i += CHUNK) fn(i, Math.min(i + CHUNK, this.t.n)); }
  #runs(test) { // contiguous index ranges satisfying test, split at chunk borders
    const out = []; let s = -1;
    for (let i = 0; i <= this.t.n; i++) { const ok = i < this.t.n && test(i); if (ok && s < 0) s = i; if (s >= 0 && (!ok || i - s >= CHUNK)) { if (i - s > 2) out.push([s, i]); s = ok ? i : -1; } }
    return out;
  }

  grassTint(x, z) { const n = fbm(x * 0.02, z * 0.02), m = vnoise(x * 0.12, z * 0.12); const k = 0.52 + n * 0.42 + m * 0.12; const dry = this.t.theme.dry; return [k * (0.82 + n * 0.34) * (1 + 0.42 * dry), k * 0.98, k * 0.70 * (1 - 0.22 * dry)]; }

  #road() {
    const t = this.t, n = t.n, ds = [-HW, -5.6, -4.6, -3.6, -2.6, -1.6, -0.6, 0.4, 1.4, 2.4, 3.4, 4.4, 5.4, HW];
    // Rubber builds up on the racing line, heaviest where bikes brake and turn.
    const dark = (i, d) => { const load = 0.35 + Math.min(1, Math.abs(t.lineK[i]) * 70) * 0.65, q = (d - t.line[i]) / 1.25; return 0.40 * (1 - 0.34 * load * Math.exp(-q * q)) * (0.93 + 0.14 * vnoise(i * 0.09, d * 0.35 + 40)); };
    const p = {};
    this.#chunks((a, b) => {
      this.#strip(a, b, (i) => ds.map((d) => { const c = dark(i, d); return [d, 0, c, c, c * 1.02, d / 3.2]; }), 1 / 3.2, this.mat.road);
      for (const s of [-1, 1]) {
        const wall = s > 0 ? t.wallR : t.wallL;
        this.#strip(a, b, (i) => {
          const w = wall[i], c = [HW, 9, 11.5, (11.5 + w) / 2 + 1, w + 1, w + 4].map((d, k) => { t.place(i, s * d, p); return [s * d, k === 0 ? -0.005 : k === 5 ? -1.9 : 0, ...this.grassTint(p.x, p.z), 0]; });
          return s > 0 ? c : c.reverse();
        }, 0, this.mat.grass, { worldUV: 1 / 5 });
      }
      const line = (d) => this.#strip(a, b, () => [[d - 0.07, 0.006, 0.82, 0.82, 0.8, 0], [d + 0.07, 0.006, 0.82, 0.82, 0.8, 1]], 1, this.mat.paint);
      line(-HW + 0.22); line(HW - 0.22);
    });
    for (const s of [-1, 1]) {
      const wall = s > 0 ? t.wallR : t.wallL;
      for (const [a, b] of this.#runs((i) => t.hasKerb(i, s))) this.#strip(a, b, () => { const c = [[s * HW, 0.004, 1, 1, 1, 0], [s * (HW + KW * 0.35), 0.035, 1, 1, 1, 0.4], [s * (HW + KW * 0.85), 0.055, 1, 1, 1, 0.85], [s * (HW + KW), -0.03, 0.6, 0.6, 0.6, 1]]; return s > 0 ? c : c.reverse(); }, 0.35, this.mat.kerb);
      for (const [a, b] of this.#runs((i) => t.isGravel(i, s * 12))) this.#strip(a, b, (i) => { const c = [[s * 10.5, 0.015, 0.8, 0.78, 0.72, 0], [s * 14, 0.02, 0.86, 0.82, 0.74, 0], [s * (wall[i] + 0.4), 0.02, 0.8, 0.77, 0.7, 0]]; return s > 0 ? c : c.reverse(); }, 0, this.mat.gravel, { worldUV: 1 / 4 });
    }
    // start line and grid slots
    const sq = [], add = (u, d, l, w, v = 0.9) => { const o = t.place(u, d, {}); const g = new THREE.PlaneGeometry(l, w).rotateX(-Math.PI / 2).rotateY(-o.psi).translate(o.x, o.y + 0.012, o.z); const c = new Float32Array(12).fill(v); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); sq.push(g); };
    for (let i = 0; i < 13; i++) for (let k = 0; k < 2; k++) add((k * 0.5 - 0.25) / t.ds, -6 + i, 0.5, 1, (i + k) % 2 ? 0.9 : 0.05);
    for (let k = 0; k < 12; k++) { const u = n - (9 + k * 7.5 - 1.2) / t.ds, d = k % 2 ? 2.6 : -2.6; add(u, d, 0.12, 1.5); add(u - 0.35, d - 0.7, 0.8, 0.1); add(u - 0.35, d + 0.7, 0.8, 0.1); }
    const g = new THREE.Mesh(mergeGeometries(sq), this.mat.paint); g.receiveShadow = true; this.group.add(g);
  }

  #walls() {
    const t = this.t, W = [0.95, 0.95, 0.95], main = (this.isMain = (i) => t.x[i] > -300 && t.x[i] < 330 && Math.abs(t.z[i]) < 12);
    for (const s of [-1, 1]) {
      const wall = s > 0 ? t.wallR : t.wallL, d = (i, e = 0) => s * (wall[i] + e);
      const vert = (test, mat, h, vs, out = 0, base = 0) => { for (const [a, b] of this.#runs(test)) { const m = this.#strip(a, b, (i) => { const c = [[d(i, out), base, ...W, 0], [d(i, out), base + h, ...W, 1]]; return s > 0 ? c : c.reverse(); }, vs, mat); this.#swapUV(m, s > 0 && mat === this.mat.banner); m.castShadow = mat !== this.mat.fence; } };
      const gravel = (i) => wall[i] > 19;
      vert((i) => !main(i) && !gravel(i), this.mat.armco, 0.95, 1 / 3);
      vert(gravel, this.mat.tyres, 1.15, 1 / 4.4);
      vert(main, this.mat.concrete, 0.9, 1 / 4);
      vert((i) => (main(i) && s < 0) || (gravel(i) && i % 60 < 46), this.mat.banner, 0.95, 1 / 30, main(0) ? -0.03 : 0.5, 0.0);
      vert((i) => gravel(i) && i % 60 < 46, this.mat.banner, 1.1, 1 / 30, 1.2, 1.1);
      vert((i) => gravel(i) || (main(i) && s < 0), this.mat.fence, 3.2, 1 / 1.6, 1.4, 0.8);
    }
  }
  // Lay textures along the wall. Seen from the track, the right-hand side runs right to left, so lettering there is flipped.
  #swapUV(m, flip = false) { const uv = m.geometry.attributes.uv, k = m.material === this.mat.fence ? 2 : 1; for (let i = 0; i < uv.count; i++) { const u = uv.getX(i), v = uv.getY(i); uv.setXY(i, flip ? -v : v, u * k * (m.material === this.mat.banner ? 0.5 : 1)); } }

  height(x, z) {
    const t = this.t; let best = Infinity, bi = 0, sw = 0, sh = 0;
    for (let i = 0; i < t.n; i += 6) { const dx = x - t.x[i], dz = z - t.z[i], q = dx * dx + dz * dz; if (q < best) { best = q; bi = i; } const w = 1 / (q * q + 1); sw += w; sh += w * t.y[i]; }
    const d = Math.sqrt(best), w = Math.max(t.wallL[bi], t.wallR[bi]);
    this.dist = d; this.wall = w;
    const hills = t.theme.hills * (fbm(x * 0.0042 + 3, z * 0.0042 + 8) - 0.36) * 46 + (vnoise(x * 0.02, z * 0.02) - 0.5) * 4;
    return sh / sw - 1.5 * (1 - smooth(w + 2, w + 14, d)) + hills * smooth(w + 12, w + 190, d);
  }

  #terrain() {
    const x0 = -1150, z0 = -650, step = 12, nx = 190, nz = 168, g = new THREE.PlaneGeometry(nx * step, nz * step, nx, nz).rotateX(-Math.PI / 2).translate(x0 + (nx * step) / 2, 0, z0 + (nz * step) / 2);
    const p = g.attributes.position, uv = g.attributes.uv, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, this.height(x, z)); uv.setXY(i, x / 5, z / 5); c.set(this.grassTint(x, z), i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.mat.grass); m.receiveShadow = true; this.group.add(m);
    // distant ranges, already tinted by the haze
    const pos = [], col = [], idx = [], S = 160;
    for (let L = 0; L < 2; L++) { const R = [2300, 1750][L], H = [330, 150][L], base = pos.length / 3, hz = [0.80, 0.55][L];
      for (let i = 0; i <= S; i++) { const a = (i / S) * Math.PI * 2, q = fbm(Math.cos(a) * 5 + L * 9 + 20, Math.sin(a) * 5 + 20); const h = 25 + H * Math.max(0.05, q * 1.5 - 0.28) + vnoise(i * 0.9, L) * 14;
        for (const [y, r] of [[-60, R], [h, R + 120]]) { pos.push(Math.cos(a) * r - 10, y, Math.sin(a) * r + 330); const f = y > 0 ? hz : Math.min(1, hz + 0.16); col.push(0.10 + (HORIZON.r - 0.10) * f, 0.17 + (HORIZON.g - 0.17) * f, 0.13 + (HORIZON.b - 0.13) * f); }
        if (i < S) { const b = base + i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } } }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); mg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); mg.setIndex(idx);
    this.group.add(new THREE.Mesh(mg, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })));
  }

  #box(list, w, h, d, x, y, z, color) { const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z), c = new THREE.Color(color), a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); list.push(g); }
  #solid(list, o = {}) { const m = new THREE.Mesh(mergeGeometries(list), o.mat ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2, ...o })); m.castShadow = m.receiveShadow = true; this.group.add(m); return m; }

  #stand(x, z, yaw, len, y) { // local +x along the stand, spectators look towards local +z
    const s = [], rows = 11, cr = [], M = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    for (let r = 0; r < rows; r++) { this.#box(s, len, 1.6 + r * 0.75, 1, 0, (1.6 + r * 0.75) / 2, -r * 1.0, r % 2 ? '#9aa0a5' : '#8c9297');
      const g = new THREE.PlaneGeometry(len - 1, 1.15).translate(0, 1.6 + r * 0.75 + 0.5, -r + 0.12), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setX(i, (uv.getX(i) * len) / 24 + r * 0.37); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(1), 3)); cr.push(g); }
    this.#box(s, len + 2, 0.35, 14, 0, 14.4, -5.5, '#e7eaec'); this.#box(s, len + 2, 1.0, 0.3, 0, 14.0, 1.4, '#c8102e');
    for (let q = -len / 2; q <= len / 2; q += len / 6) { this.#box(s, 0.4, 14.4, 0.4, q, 7.2, -11, '#5d646a'); }
    this.#box(s, len, 10, 0.3, 0, 5, -11.2, '#6f767c');
    const a = this.#solid(s), b = this.#solid(cr, { mat: (this.crowdMat ??= new THREE.MeshStandardMaterial({ map: T.crowd(), vertexColors: true, alphaTest: 0.5, roughness: 0.9 })) });
    b.castShadow = false; for (const m of [a, b]) m.geometry.applyMatrix4(M);
  }

  #buildings() {
    const t = this.t, y = t.y[0];
    // main straight: stands on the left (z<0), pits on the right
    for (const x of [-190, -95, 0, 95, 190]) this.#stand(x, -16, 0, 84, y - 0.4);
    const pit = [], gl = T.garage(); this.#box(pit, 300, 9, 14, -20, 4.1, 27, '#fff'); this.#box(pit, 304, 0.5, 18, -20, 8.8, 26, '#fff');
    const pg = mergeGeometries(pit), uv = pg.attributes.uv, nm = pg.attributes.normal; for (let i = 0; i < uv.count; i++) { if (Math.abs(nm.getZ(i)) > 0.5 && i < 24) uv.setXY(i, uv.getX(i) * 12, uv.getY(i)); else uv.setXY(i, 0.5, 0.97); }
    const pm = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ map: gl, vertexColors: true, roughness: 0.45, metalness: 0.1 })); pm.castShadow = pm.receiveShadow = true; this.group.add(pm);
    const tw = []; this.#box(tw, 12, 24, 10, 145, 11, 28, '#d9dcde'); this.#box(tw, 15, 4.5, 13, 145, 24, 28, '#26333d'); this.#box(tw, 16, 0.6, 14, 145, 26.5, 28, '#eceeef'); this.#box(tw, 0.3, 9, 0.3, 145, 31, 28, '#999');
    this.#solid(tw, { roughness: 0.4 });
    // stands at the signature corners, on the outside
    for (const u of this.corners().filter((_, i) => i % 3 === 1).slice(0, 4)) { const k = Math.sign(t.k[u.i]), d = -k * ((k > 0 ? t.wallL : t.wallR)[u.i] + 9), o = t.place(u.i, d, {}); const fx = -k * -Math.sin(o.psi) * -1, fz = -k * Math.cos(o.psi) * -1; this.#stand(o.x, o.z, Math.atan2(fx, fz), 56, o.y - 1.2); }
    // start gantry
    const g = [], sx = t.x[0] + 3; for (const z of [-9.2, 9.2]) this.#box(g, 0.6, 7.4, 0.6, sx, y + 3.4, z, '#2a2f35'); this.#box(g, 0.9, 1.7, 19, sx, y + 7.2, 0, '#1a1d22'); this.#solid(g);
    const lab = T.label(t.name.toUpperCase().replace(' ', '  '), '#14171c', '#ffffff'); for (const s of [-1, 1]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(15, 1.5), new THREE.MeshStandardMaterial({ map: lab, roughness: 0.5 })); b.rotation.y = (s * Math.PI) / 2; b.position.set(sx + s * 0.47, y + 7.2, 0); this.group.add(b); }
    this.lamps = []; for (let i = 0; i < 5; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.2, 20).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#160304', emissive: '#ff1206', emissiveIntensity: 0 })); l.position.set(sx - 0.55, y + 5.85, -2.4 + i * 1.2); this.lamps.push(l); this.group.add(l); }
    const lb = []; this.#box(lb, 0.25, 1.0, 6.4, sx - 0.38, y + 5.85, 0, '#08090a'); this.#solid(lb);
  }

  corners() { // apexes: local minima of the racing-line speed profile
    if (this._c) return this._c; const t = this.t, v = t.lineSpeed, out = [];
    for (let i = 0; i < t.n; i++) { let min = true; for (let q = -30; q <= 30; q++) if (v[(i + q + t.n) % t.n] < v[i] || (q < 0 && v[(i + q + t.n) % t.n] === v[i])) { min = false; break; } if (min) { let vm = 0, j = i; for (let q = 0; q < 220; q++) { const w = (i - q + t.n) % t.n; if (v[w] > vm) { vm = v[w]; j = w; } } out.push({ i, v: v[i], from: vm, brake: j }); } }
    return (this._c = out);
  }

  #markers() {
    const t = this.t, tex = {}; for (const m of [150, 100, 50]) tex[m] = new THREE.MeshStandardMaterial({ map: T.label(String(m), '#f4f4f2', '#111', 256, 192, 130), roughness: 0.6, side: THREE.DoubleSide });
    for (const c of this.corners()) { if (c.from - c.v < 11) continue; let e = c.i; while (Math.abs(t.k[e]) > 0.0055 && (c.i - e + t.n) % t.n < 80) e = (e - 1 + t.n) % t.n;
      const s = t.k[c.i] > 0 ? -1 : 1;
      for (const m of [150, 100, 50]) { const u = (e - m / t.ds + t.n) % t.n, o = t.place(u, s * 9, {}); const b = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1), tex[m]); b.position.set(o.x, o.y + 0.95, o.z); b.rotation.y = -o.psi - Math.PI / 2; b.castShadow = true; this.group.add(b); } }
  }

  #trees(q) {
    const r = T.rng(77), kinds = [['broad', 3], ['broad', 8], ['conifer', 5]].map(([k, s]) => foliage(new THREE.MeshStandardMaterial({ map: T.tree(k, s), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 1 })));
    const planes = []; for (let i = 0; i < 3; i++) { const g = new THREE.PlaneGeometry(1, 1.45, 1, 2).translate(0, 0.70, 0).rotateY((i * Math.PI) / 3); const n = g.attributes.normal, p = g.attributes.position; for (let v = 0; v < n.count; v++) { const a = new THREE.Vector3(p.getX(v) * 1.2, 0.75 + p.getY(v) * 0.3, p.getZ(v) * 1.2).normalize(); n.setXYZ(v, a.x, a.y, a.z); } planes.push(g); }
    const geo = mergeGeometries(planes), cells = new Map(), want = { low: 900, medium: 2000, high: 3200 }[q], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    let made = 0; for (let tries = 0; made < want && tries < want * 14; tries++) {
      const x = -950 + r() * 1850, z = -420 + r() * 1500, h = this.height(x, z), d = this.dist;
      if (d < this.wall + 9 || d > 420 || (Math.abs(z) < 60 && x > -260 && x < 260)) continue;
      const clump = fbm(x * 0.011 + 50, z * 0.011); if (r() > smooth(0.40, 0.60, clump) + 0.05) continue;
      if (this.standNear(x, z)) continue;
      const k = vnoise(x * 0.008 + 7, z * 0.008) > 1 - this.t.theme.conifers ? 2 : (r() * 2) | 0, key = `${k}:${Math.floor(x / 260)}:${Math.floor(z / 260)}`, sc = (k === 2 ? 8.5 : 8) + r() * 5;
      if (!cells.has(key)) cells.set(key, []); cells.get(key).push([new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.3, z), Q.setFromAxisAngle(up, r() * 6.28).clone(), new THREE.Vector3(sc, sc * (0.9 + r() * 0.3), sc)), 0.72 + r() * 0.4]); made++;
    }
    const C = new THREE.Color(); for (const [key, list] of cells) { const m = new THREE.InstancedMesh(geo, kinds[+key[0]], list.length); list.forEach(([mm, s], i) => { m.setMatrixAt(i, mm); m.setColorAt(i, C.setRGB(s, s, s * 0.95)); }); m.castShadow = q === 'high'; m.computeBoundingSphere(); this.group.add(m); }
  }
  standNear(x, z) { return this.corners().some((c) => Math.hypot(this.t.x[c.i] - x, this.t.z[c.i] - z) < 62); }

  #tufts() { // real blades along the verge sell the speed
    const t = this.t, r = T.rng(12), geo = mergeGeometries([0, 1].map((i) => { const g = new THREE.PlaneGeometry(0.9, 0.32).translate(0, 0.14, 0).rotateY((i * Math.PI) / 2 + 0.4); const n = g.attributes.normal; for (let v = 0; v < 4; v++) n.setXYZ(v, 0, 1, 0); return g; }));
    const mat = foliage(new THREE.MeshStandardMaterial({ map: T.tuft(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.6 })), M = new THREE.Matrix4(), o = {}, C = new THREE.Color();
    for (let a = 0; a < t.n; a += 45) { const L = []; for (let k = 0; k < 420; k++) { const u = a + r() * 45, s = r() < 0.5 ? -1 : 1, i = Math.floor(u) % t.n, w = (s > 0 ? t.wallR : t.wallL)[i], d = 8.1 + r() ** 1.5 * (w - 8.4); if (t.isGravel(i, s * d)) continue; t.place(u, s * d, o); const sc = 0.55 + r() * 0.75; L.push([M.makeRotationY(r() * 6).scale(new THREE.Vector3(sc, sc * (0.6 + r() * 0.5), sc)).setPosition(o.x, o.y - 0.02, o.z).clone(), this.grassTint(o.x, o.z)]); }
      const m = new THREE.InstancedMesh(geo, mat, L.length); L.forEach(([mm, c], i) => { m.setMatrixAt(i, mm); m.setColorAt(i, C.setRGB(c[0] * 1.5, c[1] * 1.45, c[2] * 1.5)); }); m.receiveShadow = true; m.computeBoundingSphere(); (this.tufts ??= []).push(m); this.group.add(m); }
  }

  // Racing line overlay: colour compares your speed with what the corner allows.
  #guide() {
    const t = this.t, pos = [], sp = [], u = [], idx = [], o = {};
    for (let i = 0; i <= t.n; i++) for (const s of [-1, 1]) { t.place(i, t.line[i % t.n] * 0.92 + s * 0.17, o); pos.push(o.x, o.y + 0.02, o.z); sp.push(t.lineSpeed[i % t.n]); u.push(i * t.ds); }
    for (let i = 0; i < t.n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('sp', new THREE.Float32BufferAttribute(sp, 1)); g.setAttribute('s', new THREE.Float32BufferAttribute(u, 1)); g.setIndex(idx);
    this.guideU = { v: { value: 0 }, me: { value: 0 }, len: { value: t.length } };
    this.guide = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.guideU, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      vertexShader: 'attribute float sp, s; uniform float v, me, len; varying float r, a, q; void main(){ float d = mod(s - me + len, len); float reach = sqrt(sp*sp + 2.*7.6*max(d-v*.25,0.)); r = v - reach; q = s; a = smoothstep(5., 16., d) * (1. - smoothstep(110., 190., d)); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying float r, a, q; void main(){ if (a < .01 || fract(q/3.) > .62) discard; vec3 c = mix(vec3(.05,.75,.25), vec3(.95,.7,.05), smoothstep(-6., -1., r)); c = mix(c, vec3(.95,.06,.04), smoothstep(-.5, 4., r)); gl_FragColor = vec4(c, a*.62); }' }));
    this.guide.frustumCulled = false; this.guide.renderOrder = 2; this.group.add(this.guide);
  }

  dispose() {
    this.group.traverse((m) => { m.geometry?.dispose(); m.dispose?.(); if (m.material) { for (const v of Object.values(m.material)) if (v?.isTexture) v.dispose(); m.material.dispose(); } });
  }

  setLamps(n) { if (n === this._l) return; this._l = n; this.lamps.forEach((l, i) => { l.material.emissiveIntensity = i < n ? 3 : 0; }); }
}
