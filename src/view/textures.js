// Every texture is generated on the client: no downloads, instant loading.
import * as THREE from 'three';
export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function canvas(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d', { willReadFrequently: true }), w, h); return c; }
export function tex(c, { srgb = true, repeat = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
}
// Tileable multi-octave value noise in [0,1].
function noise(size, cells, seed) {
  const out = new Float32Array(size * size); let amp = 1, tot = 0;
  for (const c of cells) {
    const r = rng(seed + c), g = Float32Array.from({ length: c * c }, r), k = c / size;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = x * k, fy = y * k, x0 = fx | 0, y0 = fy | 0, x1 = (x0 + 1) % c, y1 = (y0 + 1) % c;
      let u = fx - x0, v = fy - y0; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      out[y * size + x] += amp * ((g[y0 * c + x0] * (1 - u) + g[y0 * c + x1] * u) * (1 - v) + (g[y1 * c + x0] * (1 - u) + g[y1 * c + x1] * u) * v);
    }
    tot += amp; amp *= 0.62;
  }
  return out.map((q) => q / tot);
}
function shade(size, fn) {
  return canvas(size, size, (g) => { const im = g.createImageData(size, size); for (let i = 0; i < size * size; i++) { const c = fn(i); im.data[i * 4] = c[0]; im.data[i * 4 + 1] = c[1]; im.data[i * 4 + 2] = c[2]; im.data[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); });
}
function normals(h, size, k) {
  return shade(size, (i) => { const x = i % size, y = (i / size) | 0, a = h[y * size + ((x + 1) % size)] - h[y * size + ((x + size - 1) % size)], b = h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x]; const l = 1 / Math.hypot(a * k, b * k, 1); return [128 - a * k * l * 127, 128 + b * k * l * 127, 128 + l * 127]; });
}
export function surfaces() {
  const S = 512, r = rng(5), a = noise(S, [8, 32, 128, 256], 1), g = noise(S, [6, 24, 96, 256], 7), v = noise(S, [32, 128, 256], 11);
  const speck = Float32Array.from({ length: S * S }, () => r());
  return {
    asphalt: tex(shade(S, (i) => { const c = 150 + (a[i] - 0.5) * 70 + (speck[i] > 0.965 ? 45 : speck[i] < 0.05 ? -40 : (speck[i] - 0.5) * 26); return [c, c, c * 1.015]; })),
    asphaltN: tex(normals(a.map((q, i) => q + speck[i] * 0.22), S, 2.2), { srgb: false }),
    grass: tex(shade(S, (i) => { const n = g[i], q = speck[i] - 0.5; return [92 + n * 60 + q * 40, 112 + n * 62 + q * 44, 52 + n * 34 + q * 26]; })),
    gravel: tex(shade(S, (i) => { const c = 118 + v[i] * 110 + (speck[i] - 0.5) * 70; return [c, c * 0.93, c * 0.8]; })),
    gravelN: tex(normals(v.map((q, i) => q + speck[i] * 0.3), S, 3.5), { srgb: false }),
  };
}
export const kerb = () => tex(canvas(64, 128, (g) => { g.fillStyle = '#c4161f'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#ecebe6'; g.fillRect(0, 64, 64, 64); const r = rng(3); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(25,22,20,${r() * 0.2})`; g.fillRect(r() * 64, r() * 128, 1 + r() * 3, 2 + r() * 14); } }));
export const armco = () => tex(canvas(256, 128, (g) => {
  g.clearRect(0, 0, 256, 128); g.fillStyle = '#4b4f52'; g.fillRect(8, 0, 12, 128);
  for (const y of [6, 48, 90]) { const l = g.createLinearGradient(0, y, 0, y + 34); [['#d5dadd', 0], ['#8c9296', 0.28], ['#c5cbce', 0.5], ['#777d81', 0.72], ['#b9bfc3', 1]].forEach(([c, o]) => l.addColorStop(o, c)); g.fillStyle = l; g.fillRect(0, y, 256, 34); g.fillStyle = '#5c6265'; g.fillRect(12, y + 8, 4, 4); g.fillRect(12, y + 22, 4, 4); }
}));
export const tyres = () => tex(canvas(256, 128, (g) => {
  g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, 256, 128); const r = rng(9);
  for (let x = 0; x < 8; x++) for (let y = 0; y < 5; y++) { const l = g.createLinearGradient(x * 32, 0, x * 32 + 32, 0), b = 26 + r() * 16; l.addColorStop(0, '#0a0a0b'); l.addColorStop(0.45, x % 4 === 0 ? '#d8d6d0' : `rgb(${b * 1.6},${b * 1.6},${b * 1.65})`); l.addColorStop(1, '#0a0a0b'); g.fillStyle = l; g.fillRect(x * 32 + 1, y * 26 + 1, 30, 23); }
}));
export const fence = () => tex(canvas(128, 128, (g) => { g.strokeStyle = 'rgba(165,172,176,.9)'; g.lineWidth = 1.6; for (let i = -128; i < 256; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.moveTo(i + 128, 0); g.lineTo(i, 128); g.stroke(); } }));
const BRANDS = [['VELOCITA', '#c8102e', '#fff'], ['NORDLYS OIL', '#0b2a5b', '#ffd23f'], ['APEXION', '#111', '#19c5c9'], ['KURO TYRES', '#f5c400', '#111'], ['HELIX FUEL', '#0a7a3f', '#fff'], ['STRATA', '#f2f2f2', '#c8102e'], ['ORBITEL', '#e85d04', '#fff'], ['MERIDIAN', '#1c1f26', '#fff']];
export const banners = () => tex(canvas(2048, 256, (g) => BRANDS.forEach(([n, bg, fg], i) => { const x = (i % 4) * 512, y = i < 4 ? 0 : 128; g.fillStyle = bg; g.fillRect(x, y, 512, 128); g.fillStyle = fg; g.font = 'italic 900 76px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, x + 256, y + 68, 460); })));
export const label = (text, bg, fg, w = 1024, h = 128, font = 84) => tex(canvas(w, h, (g) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `900 ${font}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4, w - 20); }), { repeat: false });
export const crowd = () => tex(canvas(1024, 128, (g) => {
  const r = rng(21), cols = ['#b3202c', '#e8e6e0', '#2a4d8f', '#1c1d22', '#d9a520', '#3c7a4a', '#7d8790', '#e07b2a', '#4a3a66'];
  for (let row = 0; row < 2; row++) for (let i = 0; i < 46; i++) {
    if (r() < 0.08) continue; const x = i * 22.3 + r() * 6 + row * 11, y = 128 - 92 + row * 12 + r() * 10, skin = ['#e0b08c', '#c68b62', '#8a5a3a', '#f0c8a8'][(r() * 4) | 0];
    g.fillStyle = cols[(r() * cols.length) | 0]; g.beginPath(); g.roundRect(x, y + 17, 19, 80, 6); g.fill();
    if (r() < 0.2) { g.fillRect(x - 1, y - 14, 5, 34); g.fillRect(x + 15, y - 14, 5, 34); }
    g.fillStyle = skin; g.beginPath(); g.arc(x + 9.5, y + 9, 7.5, 0, 7); g.fill();
    g.fillStyle = r() < 0.4 ? cols[(r() * cols.length) | 0] : '#2b1d14'; g.beginPath(); g.arc(x + 9.5, y + 7, 7.8, Math.PI, 0); g.fill();
  }
}));
export const garage = () => tex(canvas(512, 256, (g) => {
  g.fillStyle = '#d6d8da'; g.fillRect(0, 0, 512, 256); g.fillStyle = '#22303c'; g.fillRect(0, 24, 512, 72); // glazing
  for (let i = 0; i < 8; i++) { const l = g.createLinearGradient(i * 64, 24, i * 64 + 60, 96); l.addColorStop(0, '#5d7c93'); l.addColorStop(1, '#1b2833'); g.fillStyle = l; g.fillRect(i * 64 + 2, 27, 60, 66); }
  for (let i = 0; i < 4; i++) { g.fillStyle = '#17191c'; g.fillRect(i * 128 + 12, 128, 104, 128); g.fillStyle = '#e9edf0'; g.fillRect(i * 128 + 22, 134, 84, 5); g.fillStyle = ['#c8102e', '#0a4bd6', '#f26a00', '#2fae2f'][i]; g.fillRect(i * 128 + 12, 112, 104, 12); }
}));
export function tree(kind, seed) {
  return tex(canvas(256, 384, (g) => {
    const r = rng(seed); g.lineCap = 'round';
    if (kind === 'conifer') {
      g.fillStyle = '#3a2c20'; g.fillRect(123, 300, 10, 84);
      for (let y = 16; y < 350; y += 5) { const w = ((y - 8) / 340) ** 0.85 * 92; for (let i = 0; i < 26; i++) { const x = 128 + (r() * 2 - 1) * w, e = Math.abs(x - 128) / w, li = 22 + 22 * r() + (x < 128 ? 0 : 14) - 10 * (1 - e); g.strokeStyle = `rgb(${li * 0.95 + 10},${li * 1.55 + 14},${li * 0.8 + 8})`; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y + e * 14); g.lineTo(x + (x - 128) * 0.12, y + e * 14 + 9 + r() * 6); g.stroke(); } }
    } else {
      g.strokeStyle = '#4a3a2a'; g.lineWidth = 13; g.beginPath(); g.moveTo(128, 384); g.lineTo(128, 230); g.stroke(); g.lineWidth = 7;
      for (const [x, y] of [[70, 170], [185, 160], [128, 120]]) { g.beginPath(); g.moveTo(128, 270); g.lineTo(x, y); g.stroke(); }
      const blobs = Array.from({ length: 17 }, () => { const a = r() * 6.28, q = Math.sqrt(r()); return [128 + Math.cos(a) * q * 78, 138 + Math.sin(a) * q * 92, 26 + r() * 22]; }).sort((a, b) => b[1] - a[1]);
      for (const [bx, by, br] of blobs) for (let i = 0; i < 420; i++) { const a = r() * 6.28, q = Math.sqrt(r()) * br, x = bx + Math.cos(a) * q, y = by + Math.sin(a) * q * 0.85, up = (by - y) / br, li = 48 + up * 26 + ((x - bx) / br) * 10 + r() * 22; g.fillStyle = `rgb(${li * 0.95},${li * 1.32},${li * 0.5})`; g.beginPath(); g.ellipse(x, y, 2.6, 1.7, r() * 3, 0, 7); g.fill(); }
    }
  }), { repeat: false, aniso: 2 });
}
export const tuft = () => tex(canvas(128, 64, (g) => { const r = rng(4); for (let i = 0; i < 120; i++) { const x = 6 + r() * 116, h = 18 + r() * 42, li = 80 + r() * 60; g.strokeStyle = `rgb(${li * 0.95},${li * 1.12},${li * 0.5})`; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, 64); g.quadraticCurveTo(x, 64 - h * 0.6, x + (r() - 0.5) * 22, 64 - h); g.stroke(); } }), { repeat: false, aniso: 2 });
