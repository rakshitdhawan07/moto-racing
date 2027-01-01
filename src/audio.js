// Fully synthesised sound. Each engine is a looped recording of one inline-four
// firing cycle that is pitched by rpm, blended between closed and open throttle.
function cycleBuffer(ctx, bright, seed) {
  const rate = ctx.sampleRate, cycles = 16, len = Math.round((rate * 2 * 60) / 6000), n = len * cycles, b = ctx.createBuffer(1, n, rate), d = b.getChannelData(0);
  let s = seed; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const fire = [0, 0.262, 0.5, 0.762], amp = [1, 0.86, 0.95, 0.8]; let lp = 0;
  for (let c = 0; c < cycles; c++) { const j = fire.map(() => 1 + R() * 0.10);
    for (let i = 0; i < len; i++) { const p = i / len; let v = 0;
      for (let k = 0; k < 4; k++) { let q = p - fire[k]; if (q < 0) q += 1; const e = Math.exp(-q * (bright ? 17 : 11)); v += amp[k] * j[k] * e * (Math.sin(q * 2 * Math.PI * 4.1) + (bright ? 0.65 : 0.2) * Math.sin(q * 2 * Math.PI * 11.3 + 0.7) + (bright ? 0.35 : 0.05) * Math.sin(q * 2 * Math.PI * 23.7)); v += e * R() * (bright ? 0.22 : 0.07); }
      d[c * len + i] = v; } }
  let m = 0; for (const v of d) m += v; m /= n; let pk = 0;
  for (let i = 0; i < n; i++) { d[i] = Math.tanh((d[i] - m) * (bright ? 1.5 : 1.0)); lp += (d[i] - lp) * (bright ? 0.8 : 0.35); d[i] = lp; pk = Math.max(pk, Math.abs(lp)); }
  for (let i = 0; i < n; i++) d[i] /= pk; return b;
}
export class Audio {
  constructor() { this.on = false; this.muted = false; }
  start() {
    if (this.on) { this.wake(); return; }
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older iPhones */ } // otherwise the silent switch mutes the game
    const C = (this.ctx = new AudioContext({ latencyHint: 'interactive' })); this.on = true;
    this.master = C.createGain(); this.master.gain.value = 0.0; const comp = C.createDynamicsCompressor(); this.master.connect(comp).connect(C.destination);
    const A = cycleBuffer(C, true, 11), B = cycleBuffer(C, false, 7), nb = C.createBuffer(1, C.sampleRate * 2, C.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const loop = (buf, out) => { const s = C.createBufferSource(); s.buffer = buf; s.loop = true; s.connect(out); s.start(0, Math.random() * buf.duration); return s; };
    const engine = (vol) => { const g = C.createGain(), lp = C.createBiquadFilter(), pan = C.createStereoPanner(), a = C.createGain(), b = C.createGain(); lp.type = 'lowpass'; lp.Q.value = 0.8; a.gain.value = 0; b.gain.value = 0; g.gain.value = 0; a.connect(lp); b.connect(lp); lp.connect(pan).connect(g).connect(this.master); return { g, lp, pan, a, b, A: loop(A, a), B: loop(B, b), vol }; };
    this.me = engine(0.5); this.others = [engine(0.4), engine(0.4), engine(0.4)];
    const nz = (type, f, q) => { const fl = C.createBiquadFilter(), g = C.createGain(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0; fl.connect(g).connect(this.master); loop(nb, fl); return { fl, g }; };
    this.wind = nz('bandpass', 500, 0.5); this.squeal = nz('bandpass', 1500, 9); this.gravel = nz('lowpass', 420, 0.8); this.crowd = nz('bandpass', 750, 0.7); this.noise = nb;
    // Calls, alarms and screen locks stop the sound; iPhones only let a finished tap bring it back.
    for (const t of ['touchend', 'click']) addEventListener(t, () => this.wake(), { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.ctx.suspend().catch(() => {}); else this.wake(); }); // no frames run in the background to fade it out
  }
  wake() { if (this.on && !document.hidden && this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); }
  set(p, v, k = 0.03) { p.setTargetAtTime(v, this.ctx.currentTime, k); }
  drive(e, rpm, thr, vol, pan = 0, dop = 1) { const r = (rpm / 6000) * dop, k = 0.02; this.set(e.A.playbackRate, r, k); this.set(e.B.playbackRate, r, k); this.set(e.a.gain, 0.12 + 0.88 * thr, 0.04); this.set(e.b.gain, 0.75 - 0.45 * thr, 0.04); this.set(e.lp.frequency, 900 + rpm * 0.28 + thr * 5200, 0.04); this.set(e.g.gain, vol * e.vol * (0.45 + 0.55 * Math.min(1, rpm / 11000)), 0.05); this.set(e.pan.pan, Math.max(-1, Math.min(1, pan)), 0.05); }
  thump(v = 0.4, f = 140, dur = 0.2) { if (!this.on) return; const C = this.ctx, s = C.createBufferSource(), l = C.createBiquadFilter(), g = C.createGain(); s.buffer = this.noise; l.type = 'lowpass'; l.frequency.value = f * 5; g.gain.setValueAtTime(v, C.currentTime); g.gain.exponentialRampToValueAtTime(0.001, C.currentTime + dur); s.connect(l).connect(g).connect(this.master); s.start(0, Math.random()); s.stop(C.currentTime + dur); }
  beep(f, dur = 0.16, v = 0.16) { if (!this.on) return; const C = this.ctx, o = C.createOscillator(), g = C.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(v, C.currentTime); g.gain.exponentialRampToValueAtTime(0.001, C.currentTime + dur); o.connect(g).connect(this.master); o.start(); o.stop(C.currentTime + dur); }
  update(bikes, me, cam, right, active) {
    if (!this.on) return; this.set(this.master.gain, active && !this.muted ? 0.8 : 0, 0.08); if (!active) return;
    this.drive(this.me, me.rpm, me.throttleOut, me.crash ? 0.3 : 1);
    if (me.shifted) { this.thump(0.16, me.shifted > 0 ? 420 : 240, 0.07); me.shifted = 0; }
    const near = bikes.filter((b) => b !== me).map((b) => [Math.hypot(b.x - cam.x, b.z - cam.z), b]).sort((a, b) => a[0] - b[0]);
    this.others.forEach((e, i) => { const n = near[i]; if (!n || n[0] > 160) { this.set(e.g.gain, 0); return; } const [d, b] = n, ux = (b.x - cam.x) / (d + 0.1), uz = (b.z - cam.z) / (d + 0.1); const rv = (Math.cos(b.psi) * b.v - Math.cos(me.psi) * me.v) * ux + (Math.sin(b.psi) * b.v - Math.sin(me.psi) * me.v) * uz; this.drive(e, b.rpm, b.throttleOut, 1 / (1 + d * 0.11), (ux * right.x + uz * right.z) * 0.8, 343 / (343 + Math.max(-90, Math.min(90, rv)))); });
    const v = me.v; this.set(this.wind.g.gain, Math.min(0.42, (v / 88) ** 2 * 0.42 * (1 - me.draft))); this.set(this.wind.fl.frequency, 280 + v * 9);
    const loose = me.surf.name === 'grass' || me.surf.name === 'gravel', edge = me.crash ? 0 : Math.max(0, Math.max(me.useF, me.useR) - 0.93) * 0.8 + me.spin + (me.lockF ? 0.3 : 0);
    this.set(this.squeal.g.gain, loose || v < 6 ? 0 : Math.min(0.10, edge * 0.5)); this.set(this.squeal.fl.frequency, 1150 + v * 9);
    this.set(this.gravel.g.gain, (loose || me.surf.name === 'kerb' || me.crash) && v > 2 ? Math.min(0.5, v / 45) : 0);
    this.set(this.crowd.g.gain, Math.abs(me.z) < 30 && Math.abs(me.x) < 260 ? 0.05 : 0.008, 0.4);
  }
}
