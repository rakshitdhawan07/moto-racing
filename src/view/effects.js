import * as THREE from 'three';
// Pooled particles (dust, tyre smoke, sparks) and a ring buffer of skid marks.
export class Effects {
  constructor(scene, N = 260) {
    this.N = N; this.i = 0; this.p = Array.from({ length: N }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 1, grow: 0 }));
    const g = (this.g = new THREE.BufferGeometry()); this.pos = new Float32Array(N * 3); this.col = new Float32Array(N * 4); this.size = new Float32Array(N);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('tint', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.u = { h: { value: 800 } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: 'attribute vec4 tint; attribute float size; uniform float h; varying vec4 c; void main(){ c = tint; vec4 m = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*m; gl_PointSize = min(size*h/max(.5,-m.z), h*.3); }',
      fragmentShader: 'varying vec4 c; void main(){ float r = length(gl_PointCoord-.5)*2.; float a = c.a*(1.-smoothstep(.1,1.,r)); if(a<.01) discard; gl_FragColor = vec4(c.rgb, a); \n#include <colorspace_fragment>\n }' }));
    this.points.frustumCulled = false; this.points.renderOrder = 5; scene.add(this.points);
    const S = (this.S = 900); this.si = 0; this.sp = new Float32Array(S * 12); const idx = []; for (let i = 0; i < S; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    this.sg = new THREE.BufferGeometry(); this.sg.setAttribute('position', new THREE.BufferAttribute(this.sp, 3).setUsage(THREE.DynamicDrawUsage)); this.sg.setIndex(idx);
    this.skid = new THREE.Mesh(this.sg, new THREE.MeshBasicMaterial({ color: '#080808', transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); this.skid.frustumCulled = false; scene.add(this.skid);
    this.last = new Map();
  }
  emit(x, y, z, vx, vy, vz, size, grow, life, r, g, b, a) { const i = (this.i = (this.i + 1) % this.N), p = this.p[i]; Object.assign(p, { x, y, z, vx, vy, vz, size, grow, life, max: life, a }); this.col.set([r, g, b, a], i * 4); }
  bike(b, dt) {
    const c = Math.cos(b.psi), s = Math.sin(b.psi), rx = b.x - c * 0.7, rz = b.z - s * 0.7, R = Math.random, on = b.surf.name, loose = on === 'grass' || on === 'gravel';
    if (loose && b.v > 6 && R() < dt * 45) { const g = on === 'gravel'; this.emit(rx, b.y + 0.1, rz, c * b.v * 0.35 + R() * 2 - 1, 0.8 + R() * 1.6, s * b.v * 0.35 + R() * 2 - 1, 0.5, 2.2, 0.9, g ? 0.55 : 0.33, g ? 0.49 : 0.31, g ? 0.4 : 0.2, g ? 0.4 : 0.22); }
    const sm = !loose && (b.spin > 0.06 || b.lockF || (b.tcActive && Math.abs(b.lean) > 0.6 && R() < 0.12));
    if (sm && R() < dt * 50) this.emit(rx, b.y + 0.08, rz, c * b.v * 0.2, 0.5, s * b.v * 0.2, 0.35, 1.8, 0.8, 0.72, 0.72, 0.74, 0.22);
    if (b.crash && b.v > 5 && !loose && R() < dt * 90) for (let i = 0; i < 2; i++) this.emit(b.x + R() - 0.5, b.y + 0.06, b.z + R() - 0.5, c * b.v * 0.7 + R() * 4 - 2, 1 + R() * 3, s * b.v * 0.7 + R() * 4 - 2, 0.06, 0, 0.35, 1, 0.62, 0.18, 1);
    if ((b.spin > 0.06 || b.lockF || b.crash || (b.brakeOut > 0.85 && b.v > 25)) && !loose && b.v > 3) {
      const l = this.last.get(b.id), w = b.crash ? 0.16 : 0.06, nx = -s * w, nz = c * w, y = b.y + 0.012;
      if (!l) this.last.set(b.id, [rx, y, rz, nx, nz]); else if ((rx - l[0]) ** 2 + (rz - l[2]) ** 2 > 1) { this.sp.set([l[0] - l[3], l[1], l[2] - l[4], l[0] + l[3], l[1], l[2] + l[4], rx - nx, y, rz - nz, rx + nx, y, rz + nz], this.si * 12); this.si = (this.si + 1) % this.S; this.sg.attributes.position.needsUpdate = true; this.last.set(b.id, [rx, y, rz, nx, nz]); }
    } else this.last.delete(b.id);
  }
  update(dt, h) {
    this.u.h.value = h; for (let i = 0; i < this.N; i++) { const p = this.p[i]; if (p.life <= 0) { this.size[i] = 0; this.col[i * 4 + 3] = 0; continue; } p.life -= dt; p.vx *= 1 - 1.5 * dt; p.vz *= 1 - 1.5 * dt; p.vy -= (p.grow ? 0.4 : 9.8) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size += p.grow * dt; this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z; this.size[i] = p.size; this.col[i * 4 + 3] = p.a * Math.max(0, p.life / p.max); }
    for (const k of ['position', 'tint', 'size']) this.g.attributes[k].needsUpdate = true;
  }
  clear() { this.sp.fill(0); this.sg.attributes.position.needsUpdate = true; this.last.clear(); this.p.forEach((p) => { p.life = 0; }); }
}
