// Phone and tablet controls: tilt (or thumb) steering, sliding pedals, buttons, and the
// browser chores that go with them (sensor permission, full screen, keeping the screen on).
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), RAD = Math.PI / 180;

// A touchscreen laptop still has a mouse as its main pointer, so it keeps the PC layout. Add ?touch to force this one.
export const TOUCH = typeof matchMedia === 'function' && (matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch'));

// How far the screen is turned like a steering wheel, in degrees, clockwise positive. It is worked out from the
// direction of gravity, so it has no gimbal flips and reads the same whether the phone is upright or nearly flat.
export function screenRoll(beta, gamma, angle) {
  const b = beta * RAD, g = gamma * RAD, a = angle * RAD, ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b);
  return -Math.asin(clamp(ux * Math.cos(a) - uy * Math.sin(a), -1, 1)) / RAD;
}
// Sensitivity 1..10 to the tilt that asks for full lean.
export const fullTilt = (sens) => 46 - 3.2 * clamp(+sens || 5, 1, 10);
export function tiltSteer(deg, full, dead = 1.2) { const x = clamp((Math.abs(deg) - dead) / (full - dead), 0, 1); return Math.sign(deg) * x ** 1.2; }

export class Tilt {
  constructor() { this.raw = null; this.ref = 0; this.out = 0; this.full = fullTilt(5); this.angle = null; }
  sample(beta, gamma, angle) {
    if (beta == null || gamma == null) return; // desktops send one empty event
    if (this.angle !== null && angle !== this.angle) this.ref = 0; // turned the other way up: the old centre means nothing
    this.angle = angle; this.raw = screenRoll(beta, gamma, angle);
  }
  centre() { if (this.raw !== null) { this.ref = clamp(this.raw, -25, 25); this.out = 0; } }
  update(dt) { if (this.raw === null) return 0; this.out += (this.raw - this.ref - this.out) * (1 - Math.exp(-22 * dt)); return tiltSteer(this.out, this.full); }
}

const $ = (id) => document.getElementById(id);
export class TouchControls {
  constructor(press) {
    this.tilt = new Tilt(); this.mode = 'tilt'; this.holds = []; this.steer = this.throttle = this.brake = this.rear = 0; this.lock = null; this.shown = {};
    document.body.classList.add('touch'); $('pads').hidden = false;
    const pedal = (key) => (e, r) => { this[key] = clamp((r.bottom - e.clientY) / (r.height * 0.72), 0.12, 1); };
    this.#hold($('pThr'), pedal('throttle'), () => { this.throttle = 0; }); this.#hold($('pBrk'), pedal('brake'), () => { this.brake = 0; });
    this.#hold($('bRear'), () => { this.rear = 1; }, () => { this.rear = 0; });
    // Thumb steering measures from wherever the thumb lands, so there is no small target to find.
    this.#hold($('pSteer'), (e, r, x0) => { const x = clamp((e.clientX - x0) / 75, -1, 1); this.steer = Math.sign(x) * Math.abs(x) ** 1.3; }, () => { this.steer = 0; });
    for (const [id, code] of [['bPause', 'Escape'], ['bCam', 'KeyC'], ['bReset', 'KeyR'], ['bUp', 'KeyE'], ['bDown', 'KeyQ']]) $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); press(code); });
    addEventListener('contextmenu', (e) => e.preventDefault()); addEventListener('blur', () => this.release());
    for (const t of ['touchend', 'touchcancel']) addEventListener(t, (e) => { if (!e.touches.length) this.release(); }); // never leave a pedal stuck on
    addEventListener('deviceorientation', (e) => this.tilt.sample(e.beta, e.gamma, screen.orientation?.angle ?? window.orientation ?? 0));
  }
  #hold(el, move, end) {
    const h = { id: null, off: () => { h.id = null; el.classList.remove('on'); end(); } }; let r, x0; this.holds.push(h);
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); if (h.id !== null) return; h.id = e.pointerId; try { el.setPointerCapture(e.pointerId); } catch { /* already lifted */ } r = el.getBoundingClientRect(); x0 = e.clientX; el.classList.add('on'); move(e, r, x0); });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === h.id) move(e, r, x0); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, (e) => { if (e.pointerId === h.id) h.off(); });
  }
  release() { for (const h of this.holds) h.off(); }
  setMode(m) { this.mode = m; document.body.classList.toggle('thumb', m === 'touch'); }
  // Call straight from a tap: browsers only grant these then. Resolves to a message when tilt had to be given up.
  async begin(o) {
    this.setMode(o.steering); this.tilt.full = fullTilt(o.sens); document.body.classList.toggle('manual', o.gears === 'manual');
    const D = window.DeviceOrientationEvent, ask = this.mode === 'tilt' && D?.requestPermission ? D.requestPermission().catch(() => 'denied') : 'granted';
    this.fullscreen();
    const answer = await ask; if (this.mode !== 'tilt') return '';
    for (let i = 0; i < 12 && this.tilt.raw === null; i++) await new Promise((r) => setTimeout(r, 100));
    if (this.tilt.raw !== null) return ''; // what counts is whether readings arrive
    this.setMode('touch'); return answer === 'granted' ? 'No motion sensor found' : 'Motion access was refused';
  }
  fullscreen() {
    const el = document.documentElement; if (document.fullscreenElement || !el.requestFullscreen) return; // iPhones have neither
    el.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
  }
  async awake(on) {
    this.want = on;
    if (!on) { this.lock?.release().catch(() => {}); this.lock = null; return; }
    if (this.lock && !this.lock.released) return;
    try { const l = await navigator.wakeLock?.request('screen'); if (this.want) this.lock = l ?? null; else l?.release(); } catch { /* battery saver */ }
  }
  update(dt) {
    const tilt = this.tilt.update(dt), steer = this.mode === 'tilt' ? tilt : this.steer;
    this.#draw('fThr', `scaleY(${this.throttle.toFixed(2)})`); this.#draw('fBrk', `scaleY(${this.brake.toFixed(2)})`); this.#draw('dot', `translateX(${(steer * 62).toFixed(0)}px)`);
    return { steer, throttle: this.throttle, brake: this.brake, rear: this.rear };
  }
  #draw(id, t) { if (this.shown[id] !== t) { this.shown[id] = t; $(id).style.transform = t; } }
}
