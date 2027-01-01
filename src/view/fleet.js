// All bikes and riders. Every part is one InstancedMesh shared by the whole
// grid, so draw calls stay constant no matter how many riders are racing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const M4 = () => new THREE.Matrix4();

// --- geometry helpers ---------------------------------------------------------
const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
// Smooth body through superellipse sections [x, yBottom, yTop, halfWidth, exponent].
function loft(sections, sub = 4, seg = 18) {
  const rings = [], n = sections.length;
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sub + (i === n - 2 ? 1 : 0); k++) {
    const t = k / sub, g = (j) => sections[Math.max(0, Math.min(n - 1, j))];
    rings.push([0, 1, 2, 3, 4].map((c) => cr(g(i - 1)[c], g(i)[c], g(i + 1)[c], g(i + 2)[c], t)));
  }
  const pos = [], idx = [];
  for (const [x, y0, y1, w, e] of rings) for (let s = 0; s < seg; s++) {
    const a = (s / seg) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), p = 2 / Math.max(1.2, e);
    pos.push(x, (y0 + y1) / 2 + ((y1 - y0) / 2) * Math.sign(q) * Math.abs(q) ** p, Math.max(0.002, w) * Math.sign(c) * Math.abs(c) ** p);
  }
  const R = rings.length;
  for (let r = 0; r < R - 1; r++) for (let s = 0; s < seg; s++) {
    const a = r * seg + s, b = r * seg + ((s + 1) % seg), c = a + seg, d = b + seg;
    idx.push(a, b, c, b, d, c);
  }
  for (const [r, flip] of [[0, true], [R - 1, false]]) {
    const ci = pos.length / 3, q = rings[r]; pos.push(q[0], (q[1] + q[2]) / 2, 0);
    for (let s = 0; s < seg; s++) { const a = r * seg + s, b = r * seg + ((s + 1) % seg); flip ? idx.push(ci, b, a) : idx.push(ci, a, b); }
  }
  // Sections may run front-to-back or back-to-front; keep faces outward.
  if (sections[0][0] > sections[n - 1][0]) for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function tint(g, color) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3), c = new THREE.Color(), p = g.attributes.position;
  for (let i = 0; i < n; i++) { c.set(typeof color === 'function' ? color(p.getX(i), p.getY(i), p.getZ(i)) : color); a.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
const merge = (list) => mergeGeometries(list);
function tube(a, b, r, r2 = r, seg = 10) {
  const g = new THREE.CylinderGeometry(r2, r, a.distanceTo(b), seg);
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  return g.applyQuaternion(q).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
const box = (w, h, d, x, y, z, rz = 0) => new THREE.BoxGeometry(w, h, d).rotateZ(rz).translate(x, y, z);
const mirror = (f) => [f(1), f(-1)];

function wheelGeometry(R, width, discR, sprocket) {
  const prof = [], ri = R - 0.085;
  for (let i = 0; i <= 14; i++) { const a = -1.35 + (2.7 * i) / 14; prof.push(new THREE.Vector2(R - (1 - Math.cos(a)) * 0.075, Math.sin(a) * width * 0.52)); }
  prof.unshift(new THREE.Vector2(ri, -width * 0.42)); prof.push(new THREE.Vector2(ri, width * 0.42));
  const parts = [tint(new THREE.LatheGeometry(prof, 32).rotateX(Math.PI / 2), '#141416')];
  const rim = [[ri + 0.004, -width * 0.43], [ri - 0.018, -width * 0.36], [ri - 0.026, 0], [ri - 0.018, width * 0.36], [ri + 0.004, width * 0.43]].map((p) => new THREE.Vector2(...p));
  const rimG = new THREE.LatheGeometry(rim, 32).rotateX(Math.PI / 2);
  parts.push(tint(rimG, '#1f2124'));
  const back = rimG.clone().toNonIndexed(), pa = back.attributes.position, na = back.attributes.normal;
  for (let i = 0; i < pa.count; i += 3) for (const at of [pa, na]) for (let c = 0; c < 3; c++) { const t = at.array[i * 3 + c]; at.array[i * 3 + c] = at.array[i * 3 + 3 + c]; at.array[i * 3 + 3 + c] = t; }
  for (let i = 0; i < na.array.length; i++) na.array[i] *= -1;
  parts.push(tint(back, '#1f2124'));
  for (let i = 0; i < 7; i++) for (const o of [-0.11, 0.11]) {
    const a = (i / 7) * Math.PI * 2;
    parts.push(tint(tube(V(Math.cos(a) * 0.035, Math.sin(a) * 0.035, 0), V(Math.cos(a + o) * (ri - 0.015), Math.sin(a + o) * (ri - 0.015), 0), 0.011, 0.008, 6), '#1f2124'));
  }
  parts.push(tint(new THREE.CylinderGeometry(0.042, 0.042, width * 0.95, 16).rotateX(Math.PI / 2), '#555a60'));
  const discs = sprocket ? [-0.075] : [-0.07, 0.07];
  for (const z of discs) parts.push(tint(new THREE.RingGeometry(discR * 0.68, discR, 36, 1).translate(0, 0, z + 0.004), '#a9adb3'), tint(new THREE.RingGeometry(discR * 0.68, discR, 36, 1).rotateY(Math.PI).translate(0, 0, z - 0.004), '#a9adb3'));
  if (sprocket) parts.push(tint(new THREE.CylinderGeometry(0.1, 0.1, 0.008, 28).rotateX(Math.PI / 2).translate(0, 0, 0.09), '#8b8f94'));
  return merge(parts);
}

function chassis() {
  const paint = merge([
    // nose and upper fairing
    tint(loft([[0.90, 0.745, 0.775, 0.045, 2.6], [0.82, 0.69, 0.85, 0.125, 2.5], [0.66, 0.625, 0.93, 0.195, 2.5], [0.46, 0.56, 0.95, 0.228, 2.7], [0.24, 0.52, 0.86, 0.226, 2.9], [0.04, 0.50, 0.74, 0.19, 2.9]]), (x, y) => (x > 0.79 ? '#222' : y > 0.93 && x > 0.5 ? '#181818' : '#fff')),
    // tank
    tint(loft([[0.26, 0.80, 0.93, 0.13, 2.6], [0.17, 0.74, 1.03, 0.175, 2.6], [0.02, 0.74, 1.055, 0.18, 2.5], [-0.14, 0.76, 0.99, 0.135, 2.4], [-0.25, 0.78, 0.88, 0.09, 2.4]]), (x, y) => (y > 1.035 ? '#222' : '#fff')),
    // tail unit
    tint(loft([[-0.38, 0.79, 0.895, 0.13, 2.8], [-0.50, 0.83, 0.985, 0.13, 2.7], [-0.66, 0.89, 1.015, 0.10, 2.6], [-0.84, 0.955, 1.02, 0.045, 2.3]]), (x) => (x < -0.9 ? '#a00' : '#fff')),
  ]);
  const accent = merge([
    // lower fairing / belly pan
    tint(loft([[0.52, 0.44, 0.66, 0.19, 2.6], [0.38, 0.27, 0.66, 0.225, 3], [0.14, 0.19, 0.60, 0.215, 3.2], [-0.12, 0.18, 0.46, 0.17, 3], [-0.36, 0.20, 0.32, 0.10, 2.6]]), (x, y) => (y < 0.25 ? '#333' : '#fff')),
  ]);
  const dark = merge([
    tint(loft([[-0.18, 0.76, 0.865, 0.12, 3], [-0.34, 0.79, 0.90, 0.145, 3], [-0.47, 0.83, 0.915, 0.12, 3]]), '#17181a'), // seat
    tint(box(0.42, 0.34, 0.30, 0.06, 0.48, 0), '#2b2d30'), // engine block
    tint(new THREE.CylinderGeometry(0.095, 0.095, 0.31, 20).rotateX(Math.PI / 2).translate(-0.02, 0.38, 0), '#3b3e42'),
    tint(new THREE.CylinderGeometry(0.07, 0.07, 0.30, 20).rotateX(Math.PI / 2).translate(-0.2, 0.44, 0), '#33363a'),
    tint(box(0.03, 0.30, 0.34, 0.44, 0.56, 0, 0.18), '#101113'), // radiator
    tint(box(0.22, 0.12, 0.16, 0.30, 0.90, 0), '#101113'), // cockpit well
    tint(box(0.02, 0.09, 0.15, 0.475, 0.965, 0, -0.75), '#060607'), // dash
    ...mirror((s) => tint(tube(V(-0.36, 0.40, s * 0.12), V(-0.36, 0.40, s * 0.25), 0.012), '#888')), // pegs
    ...mirror((s) => tint(tube(V(-0.36, 0.40, s * 0.12), V(-0.26, 0.62, s * 0.10), 0.014), '#444')),
    tint(box(0.52, 0.018, 0.012, -0.42, 0.40, 0.09, 0.0), '#5d5430'), tint(box(0.52, 0.018, 0.012, -0.42, 0.25, 0.09, 0.14), '#5d5430'), // chain
    tint(tube(V(-0.42, 0.52, 0), V(-0.26, 0.74, 0), 0.032), '#b58a1c'), // shock
    ...mirror((s) => tint(box(0.12, 0.008, 0.10, 0.66, 0.70, s * 0.245), '#17181a')),
    ...mirror((s) => tint(box(0.12, 0.07, 0.008, 0.66, 0.68, s * 0.295), '#17181a')),
  ]);
  const metal = merge([
    ...mirror((s) => tint(tube(V(0.36, 0.84, s * 0.09), V(-0.20, 0.52, s * 0.155), 0.045, 0.034, 8), '#9a9fa5')), // frame spars
    ...mirror((s) => tint(tube(V(-0.20, 0.44, s * 0.13), V(-0.70, 0.32, s * 0.115), 0.042, 0.026, 8), '#a6abb1')), // swingarm
    ...[-0.12, -0.04, 0.04, 0.12].map((z) => tint(tube(V(0.27, 0.52, z), V(0.24, 0.24, z * 0.6), 0.019), '#8a6a4a')),
    tint(tube(V(0.24, 0.24, 0), V(-0.24, 0.24, 0.06), 0.034), '#8f7458'),
    tint(tube(V(-0.24, 0.24, 0.06), V(-0.38, 0.33, 0.17), 0.030), '#90959b'),
    tint(tube(V(-0.36, 0.32, 0.175), V(-0.74, 0.50, 0.215), 0.048, 0.052, 18), '#b9bdc2'), // silencer
    tint(tube(V(-0.74, 0.50, 0.215), V(-0.755, 0.507, 0.216), 0.040, 0.034, 18), '#050505'),
  ]);
  const glass = tint(loft([[0.70, 0.90, 0.955, 0.10, 2.2], [0.58, 0.90, 1.055, 0.145, 2.3], [0.44, 0.92, 1.125, 0.15, 2.4], [0.38, 0.95, 1.13, 0.145, 2.4]], 5, 18), '#1b2329');
  // steering assembly, relative to the front axle
  const up = V(-0.255, 0.575, 0);
  const forks = merge([
    ...mirror((s) => tint(tube(V(0, 0, s * 0.105), V(-0.115, 0.26, s * 0.105), 0.027), '#23262a')),
    ...mirror((s) => tint(tube(V(-0.115, 0.26, s * 0.105), up.clone().setZ(s * 0.105), 0.022), '#c79a2a')),
    ...mirror((s) => tint(box(0.07, 0.12, 0.035, -0.10, 0.03, s * 0.105, 0.4), '#b32020')), // calipers
    tint(box(0.07, 0.03, 0.27, up.x, up.y, 0, 0.42), '#2c2f33'),
    ...mirror((s) => tint(tube(V(-0.24, 0.55, s * 0.11), V(-0.31, 0.545, s * 0.37), 0.013), '#2a2c2f')),
    ...mirror((s) => tint(tube(V(-0.283, 0.547, s * 0.27), V(-0.312, 0.545, s * 0.38), 0.019), '#0c0c0d')),
    ...mirror((s) => tint(tube(V(-0.235, 0.545, s * 0.22), V(-0.225, 0.525, s * 0.37), 0.007), '#999')),
  ]);
  // front mudguard: an arc hugging the tyre, curved across its width
  const fp = [], fi = [], A = 20, B = 6;
  for (let i = 0; i <= A; i++) for (let k = 0; k <= B; k++) { const an = 0.72 + (1.95 * i) / A, w = (k / B) * 2 - 1, r = 0.326 - 0.05 * w ** 4, hw = 0.074 * Math.min(1, 0.45 + i / 5); fp.push(Math.cos(an) * r, Math.sin(an) * r, w * hw); if (i < A && k < B) { const q = i * (B + 1) + k; fi.push(q, q + 1, q + B + 1, q + 1, q + B + 2, q + B + 1); } }
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); fg.setIndex(fi); fg.computeVertexNormals();
  const fender = tint(fg, '#fff');
  return { paint, accent, dark, metal, glass, forks, fender };
}

// Limbs are unit-length along +Y from joint to joint; radius profile [t, rx, rz].
function limb(profile, color, seg = 12) {
  const g = loft(profile.map(([t, rx, rz]) => [t, -rx, rx, rz, 2.1]), 3, seg);
  g.rotateZ(Math.PI / 2); // x -> y
  return tint(g, typeof color === 'function' ? (x, y, z) => color(y, x, z) : color);
}

// Two-tone livery evaluated per pixel in part-local space: crisp at any distance.
const PATTERN = {
  paint: `float d = p.y - .30*p.x; c = A;
    if (p.x > .0) { float q = d - .565; if (q < .055 && q > .0) c = B; if (q < -.02 && q > -.04) c = B; }
    if (p.x > .55 && p.y > .86 - (p.x-.55)*.35 && abs(p.z) < .10) c = K;
    if (p.x < .24 && p.x > -.3 && p.y > 1.02 && abs(p.z) < .085) c = K;
    if (p.x < .16 && p.x > -.12 && p.y > .84 + p.x*.25 && p.y < .90 + p.x*.25) c = B;
    if (p.x < -.3) { float t = p.y - .93 + (p.x+.6)*.32; if (abs(t) < .016) c = B; if (p.x < -.815) c = vec3(.35,.0,.0); }`,
  accent: `c = B; float d = p.y + .55*p.x; if (d > .44 && d < .50) c = A; if (d > .52 && d < .535) c = A; if (p.y < .245) c = K;
    vec2 v = vec2(p.x-.30, p.y-.50); float u = v.x + v.y*.5; if (abs(v.y) < .065 && u > -.07 && u < .06 && fract(u*26.) < .55) c = K*.5;`,
  fender: 'c = A; if (abs(p.z) < .012) c = B;',
  helmet: `c = B; float az = abs(p.z); if (az > .035 && az < .062 && p.y > .0) c = A; if (p.y < .02 && p.x < .02 && p.y > -.035) c = A; if (p.y < -.085) c = K;
    vec2 v = vec2((p.x-.10)/.115, (p.y-.018)/.047); float e = pow(abs(v.x),3.)+pow(abs(v.y),3.); if (p.x > -.01 && e < 1.35) c = vec3(.1); if (p.x > -.01 && e < 1.) c = vec3(.012,.016,.024);`,
  torso: `c = A; if (abs(p.z) > .145 - .02*p.y) c = K; if (p.y > .83) c = B; if (p.y > .795 && p.y < .815) c = B; if (p.y > .30 && p.y < .33) c = B; if (p.y < .06) c = K;`,
  upperArm: 'c = A; if (p.y > .22 && p.y < .30) c = B; if (p.y > .55) c = K; if (abs(p.x) < .012 && p.y > .3) c = B;',
  foreArm: 'c = K; if (p.y > .30 && p.y < .74) c = A; if (p.y > .48 && p.y < .56) c = B;',
  thigh: 'c = K; if (p.y > .30 && p.y < .82) c = A; if (p.y > .42 && p.y < .48) c = B;',
  shin: 'c = K; if (p.y > .20 && p.y < .60) c = B; if (p.y < .18) c = vec3(.75,.72,.05);',
};
function livery(key, o) {
  const m = new THREE.MeshStandardMaterial(o);
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 second; varying vec3 vB, vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = second; vP = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vB, vP; vec3 pat(vec3 p, vec3 A, vec3 B){ vec3 K = vec3(.012,.013,.015); vec3 c; ${PATTERN[key]} return c; }`).replace('#include <color_fragment>', 'diffuseColor.rgb = pat(vP, vColor.rgb, vB);');
  };
  m.customProgramCacheKey = () => 'livery-' + key;
  return m;
}

const PART = {}; let built = false;
function buildParts() {
  if (built) return; built = true;
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const c = chassis();
  const G = { roughness: 0.24, metalness: 0.1, envMapIntensity: 1.15 }, L = { roughness: 0.52, metalness: 0 };
  const cloth = std({ roughness: 0.58, metalness: 0.0 });
  const mech = std({ roughness: 0.5, metalness: 0.45 });
  Object.assign(PART, {
    paint: [c.paint, livery('paint', G), 1], accent: [c.accent, livery('accent', G), 1], dark: [c.dark, mech, 1],
    metal: [c.metal, std({ roughness: 0.3, metalness: 0.95 }), 1], glass: [c.glass, std({ roughness: 0.06, metalness: 0.3 }), 1],
    forks: [c.forks, mech, 1], fender: [c.fender, livery('fender', { ...G, side: THREE.DoubleSide }), 1],
    wheelF: [wheelGeometry(0.30, 0.125, 0.16, false), std({ roughness: 0.62, metalness: 0.25 }), 1],
    wheelR: [wheelGeometry(0.32, 0.19, 0.11, true), std({ roughness: 0.62, metalness: 0.25 }), 1],
    torso: [limb([[-0.14, 0.09, 0.13], [-0.05, 0.125, 0.165], [0.2, 0.125, 0.155], [0.55, 0.145, 0.185], [0.82, 0.15, 0.205], [1.0, 0.105, 0.15], [1.08, 0.06, 0.07]], '#fff', 18), livery('torso', L), 1],
    hump: [tint(loft([[0.0, -0.02, 0.0, 0.05, 2], [0.12, -0.05, 0.055, 0.085, 2.2], [0.28, -0.05, 0.075, 0.08, 2.2], [0.36, -0.03, 0.03, 0.05, 2]]).rotateZ(Math.PI / 2), '#fff'), cloth, 1],
    helmet: [helmetGeometry(), livery('helmet', { ...G, roughness: 0.14 }), 1],
    upperArm: [limb([[-0.08, 0.05, 0.05], [0.05, 0.072, 0.075], [0.5, 0.058, 0.06], [1, 0.05, 0.05], [1.06, 0.03, 0.03]], '#fff'), livery('upperArm', L), 2],
    foreArm: [limb([[-0.06, 0.035, 0.035], [0.05, 0.055, 0.055], [0.35, 0.056, 0.056], [1, 0.036, 0.04]], '#fff'), livery('foreArm', L), 2],
    glove: [limb([[-0.25, 0.046, 0.05], [0.2, 0.05, 0.055], [0.7, 0.042, 0.06], [1, 0.02, 0.04]], '#1c1c1e'), cloth, 2],
    thigh: [limb([[-0.08, 0.07, 0.07], [0.05, 0.10, 0.10], [0.45, 0.088, 0.085], [0.95, 0.063, 0.06], [1.04, 0.04, 0.04]], '#fff'), livery('thigh', L), 2],
    shin: [limb([[-0.07, 0.04, 0.04], [0.02, 0.068, 0.064], [0.3, 0.066, 0.062], [0.7, 0.052, 0.052], [1, 0.045, 0.045]], '#fff'), livery('shin', L), 2],
    boot: [limb([[-0.35, 0.04, 0.035], [0, 0.055, 0.045], [0.5, 0.04, 0.05], [1, 0.022, 0.035]], '#19191b'), cloth, 2],
  });
}
function helmetGeometry() {
  const g = new THREE.SphereGeometry(0.135, 28, 20), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (x < 0) x *= 1.12 + 0.12 * Math.max(0, y / 0.135); // rear spoiler
    if (y < -0.03 && x > 0) x *= 1.06; // chin bar
    p.setXYZ(i, x * 1.05, y * 0.98, z * 0.88);
  }
  g.computeVertexNormals();
  return tint(g, '#fff');
}

// --- pose ------------------------------------------------------------------------
const _d = V(), _x = V(), _z = V(), _p = V(), _m = M4(), _s = M4();
function segment(a, b, zHint, out) { // unit limb from a to b
  _d.subVectors(b, a); const len = _d.length() || 1e-4; _d.multiplyScalar(1 / len);
  _x.crossVectors(_d, zHint); if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0); _x.normalize();
  _z.crossVectors(_x, _d);
  out.makeBasis(_x, _d.multiplyScalar(len), _z); out.setPosition(a);
  return out;
}
function ik(a, b, l1, l2, hint, out) { // two-bone joint position
  _d.subVectors(b, a); const L = Math.min(_d.length(), (l1 + l2) * 0.999); _d.normalize();
  const ca = (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
  _p.copy(hint).addScaledVector(_d, -hint.dot(_d)).normalize();
  return out.copy(a).addScaledVector(_d, l1 * ca).addScaledVector(_p, l1 * sa);
}
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const lerp = (a, b, t) => a + (b - a) * t;

export const LIVERIES = [
  ['#c8102e', '#f4f4f4', 'Rosso'], ['#0a4bd6', '#0c0f16', 'Cobalt'], ['#2fae2f', '#101410', 'Verde'], ['#f26a00', '#141414', 'Orange'],
  ['#f2f2f2', '#c8102e', 'Bianco'], ['#15171b', '#19c5c9', 'Carbon'], ['#f5c400', '#16181c', 'Giallo'], ['#5a2bbd', '#e6e6ee', 'Violet'],
  ['#0f7f86', '#f0f0f0', 'Teal'], ['#8a0f24', '#d3a13a', 'Bordeaux'], ['#8fb7e8', '#10305e', 'Sky'], ['#d94a8c', '#1b1b22', 'Magenta'],
];

// See-through bike for the ghost lap: bright at the edges, and fading out close to the camera so it never blocks the view.
const ghostMaterial = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
  vertexShader: 'varying vec3 n, p; void main(){ mat4 m = modelViewMatrix * instanceMatrix; vec4 q = m * vec4(position, 1.); n = mat3(m) * normal; p = q.xyz; gl_Position = projectionMatrix * q; }',
  fragmentShader: 'varying vec3 n, p; void main(){ float f = 1. - abs(dot(normalize(n), normalize(p))); gl_FragColor = vec4(mix(vec3(.10,.55,.95), vec3(.75,.97,1.), f), (.16 + .6*f*f) * smoothstep(2.2, 7., length(p))); \n#include <colorspace_fragment>\n }' });

export class Fleet {
  constructor(scene, max = 12, ghost = false) {
    buildParts(); this.max = max; this.meshes = {}; this.group = new THREE.Group(); scene.add(this.group);
    const see = ghost && ghostMaterial();
    for (const [k, [geo, solid, per]] of Object.entries(PART)) {
      const mat = see || solid;
      const m = new THREE.InstancedMesh(geo, mat, max * per); m.userData.per = per;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = !ghost && !['glove', 'hump', 'glass', 'metal'].includes(k); // tiny parts are lost in the shadow anyway
      m.receiveShadow = ['paint', 'accent', 'dark', 'torso', 'thigh'].includes(k);
      for (let i = 0; i < max * per; i++) { m.setMatrixAt(i, ZERO); m.setColorAt(i, new THREE.Color(1, 1, 1)); }
      if (PATTERN[k] && !ghost) { const g = (m.geometry = geo.clone()); g.setAttribute('second', new THREE.InstancedBufferAttribute(new Float32Array(max * per * 3).fill(1), 3)); }
      this.meshes[k] = m; this.group.add(m);
    }
    // soft contact shadow: grounds the bikes even where the shadow map is coarse
    const c = document.createElement('canvas'); c.width = 64; c.height = 32; const g = c.getContext('2d');
    g.scale(1, 0.5); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    this.blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.3, 0.85).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), max);
    this.blob.frustumCulled = false; this.blob.visible = !ghost; this.group.add(this.blob);
    this.J = {}; for (const k of ['pelvis', 'neck', 'head', 'shoulder', 'hand', 'elbow', 'hip', 'knee', 'foot', 'h1', 'h2', 'lat', 'tip']) this.J[k] = V();
    this.eye = V(); this.base = M4(); this.body = M4(); this.front = M4(); this.root = M4();
  }

  setLivery(i, main, accent) {
    const a = new THREE.Color(main), b = new THREE.Color(accent), w = new THREE.Color(1, 1, 1);
    const S = (k, c) => { const m = this.meshes[k], per = m.userData.per; for (let q = 0; q < per; q++) m.setColorAt(i * per + q, c); m.instanceColor.needsUpdate = true; };
    for (const k of Object.keys(this.meshes)) {
      S(k, PATTERN[k] || k === 'hump' ? a : w);
      if (PATTERN[k]) { const m = this.meshes[k], per = m.userData.per, at = m.geometry.attributes.second; for (let q = 0; q < per; q++) at.setXYZ(i * per + q, b.r, b.g, b.b); at.needsUpdate = true; }
    }
  }

  hide(i) { for (const m of Object.values(this.meshes)) { const per = m.userData.per; for (let q = 0; q < per; q++) m.setMatrixAt(i * per + q, ZERO); } this.blob.setMatrixAt(i, ZERO); }

  // s: interpolated state. firstPerson hides the head and torso of that rider.
  pose(i, s, firstPerson) {
    const { base, body, front, root, J } = this, set = (k, m, q = 0) => { const im = this.meshes[k]; im.setMatrixAt(i * im.userData.per + q, m); };
    if (s.blink) return this.hide(i);
    base.makeTranslation(s.x, s.y, s.z);
    _m.makeRotationY(-(s.psi + s.slide)); base.multiply(_m);
    this.blob.setMatrixAt(i, s.crash ? ZERO : _m.copy(base).multiply(_s.makeRotationZ(s.slope)).multiply(_s.makeTranslation(0, 0.015, Math.sin(s.lean) * 0.35)));
    _m.makeRotationZ(s.slope); base.multiply(_m);
    const lying = s.crash ? 0.14 * Math.abs(Math.sin(s.lean)) : 0;
    base.multiply(_m.makeTranslation(0, lying - 0.035 * (1 - Math.cos(s.lean)), 0));
    _m.makeRotationX(s.lean); base.multiply(_m);
    if (s.pitch) { const px = s.pitch > 0 ? -0.7 : 0.72; base.multiply(_m.makeTranslation(px, 0, 0)).multiply(_s.makeRotationZ(s.pitch)).multiply(_m.makeTranslation(-px, 0, 0)); }
    // sprung mass
    body.copy(base).multiply(_m.makeTranslation(0, -(s.susF + s.susR) / 2, 0)).multiply(_s.makeRotationZ((s.susR - s.susF) / 1.42));
    for (const k of ['paint', 'accent', 'dark', 'metal', 'glass']) set(k, k === 'glass' && firstPerson ? ZERO : body);
    // steering about the raked head
    front.makeTranslation(0.72, 0.30, 0).multiply(_m.makeRotationZ(0.42)).multiply(_s.makeRotationY(-s.steer)).multiply(_m.makeRotationZ(-0.42));
    const steerLocal = this.steerLocal ??= M4(); steerLocal.copy(front);
    front.premultiply(base);
    set('fender', front); set('forks', front);
    set('wheelF', _m.copy(front).multiply(_s.makeRotationZ(-s.wheelF)));
    set('wheelR', _m.copy(base).multiply(_s.makeTranslation(-0.70, 0.32, 0)).multiply(this._r ??= M4()).multiply(_s.makeRotationZ(-s.wheelR)));

    // --- rider ---
    const limp = !!s.crash, h = limp ? 0 : s.hang, ah = Math.abs(h), t = s.tuck, br = s.brake;
    if (limp) {
      const r = s.crash.rider;
      root.makeTranslation(r.x, r.y + 0.28, r.z).multiply(_m.makeRotationY(-r.psi + r.roll * 0.35)).multiply(_s.makeRotationZ(-r.roll - 0.9)).multiply(_m.makeTranslation(0.1, -1.0, 0));
    } else root.copy(body);
    J.pelvis.set(-0.30 - 0.05 * t, 0.945 - 0.05 * ah, 0.17 * h);
    J.neck.set(lerp(0.13, 0.19, t) - 0.02 * br, lerp(1.27, 1.145, t) + 0.05 * br - 0.09 * ah, 0.29 * h);
    J.lat.set(0, 0.35 * h, 1).normalize(); // shoulder line dips to the inside
    J.lat.y *= -1;
    set('torso', firstPerson ? ZERO : segment(J.pelvis, J.neck, J.lat, _m).premultiply(root));
    if (firstPerson) set('hump', ZERO);
    else { J.h1.copy(J.neck).lerp(J.pelvis, 0.42); J.h2.subVectors(J.neck, J.pelvis).normalize(); _x.crossVectors(J.h2, J.lat).normalize(); J.h1.addScaledVector(_x, -0.10);
      _z.crossVectors(_x, J.h2); _m.makeBasis(_x, J.h2, _z).setPosition(J.h1); set('hump', _m.premultiply(root)); }
    J.head.copy(J.neck).add(_p.set(0.135, lerp(0.125, 0.085, t), 0.05 * h));
    this.eye.copy(J.head).add(_p.set(-0.10, 0.05, 0)).applyMatrix4(root);
    if (firstPerson) { set('helmet', ZERO); } else {
      _m.makeTranslation(J.head.x, J.head.y, J.head.z).multiply(_s.makeRotationX(limp ? 0 : -s.lean * 0.42)).multiply(this._h ??= M4());
      _m.multiply(_s.makeRotationY(-h * 0.42)).multiply((this._t ??= M4()).makeRotationZ(lerp(-0.12, 0.08, t)));
      _m.premultiply(root); set('helmet', _m);
    }
    for (let q = 0; q < 2; q++) {
      const sd = q ? -1 : 1, inside = Math.max(0, h * sd);
      // arms
      J.shoulder.copy(J.neck).addScaledVector(J.lat, 0.185 * sd).add(_p.set(-0.01, -0.05, 0));
      if (limp) J.hand.set(0.32, 1.5 - q * 0.5, 0.42 * sd); else J.hand.set(-0.30, 0.562, 0.325 * sd).applyMatrix4(steerLocal);
      J.h1.set(-0.35, -0.75 + 0.35 * inside, sd * (0.75 + inside * 0.7));
      ik(J.shoulder, J.hand, 0.30, 0.285, J.h1, J.elbow);
      set('upperArm', segment(J.shoulder, J.elbow, J.lat, _m).premultiply(root), q);
      set('foreArm', segment(J.elbow, J.hand, J.lat, _m).premultiply(root), q);
      J.tip.copy(J.hand).add(_p.set(0.085, -0.045, -0.01 * sd));
      set('glove', segment(J.hand, J.tip, J.lat, _m).premultiply(root), q);
      // legs
      J.hip.copy(J.pelvis).add(_p.set(0.0, -0.02, 0.10 * sd));
      if (limp) J.foot.set(-0.55, 0.35 + q * 0.3, 0.3 * sd); else J.foot.set(-0.40, 0.45, 0.215 * sd);
      J.h1.set(1, 0.25 - inside * 0.35, sd * (0.16 + 1.25 * inside));
      ik(J.hip, J.foot, 0.41, 0.42, J.h1, J.knee);
      J.h2.set(0, 0, 1);
      set('thigh', segment(J.hip, J.knee, J.h2, _m).premultiply(root), q);
      set('shin', segment(J.knee, J.foot, J.h2, _m).premultiply(root), q);
      J.tip.copy(J.foot).add(_p.set(0.17, -0.055, 0.02 * sd));
      set('boot', segment(J.foot, J.tip, J.h2, _m).premultiply(root), q);
    }
  }

  setCount(n) { for (const m of Object.values(this.meshes)) m.count = n * m.userData.per; this.blob.count = n; }

  flush() { for (const m of Object.values(this.meshes)) m.instanceMatrix.needsUpdate = true; this.blob.instanceMatrix.needsUpdate = true; }
}
