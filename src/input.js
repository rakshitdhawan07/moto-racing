// Keyboard (ramped so on/off keys behave like a wrist) plus analogue gamepad.
export class Input {
  constructor() {
    this.k = new Set(); this.steer = 0; this.thr = 0; this.brk = 0; this.rear = 0; this.pressed = []; this.pad = null; this.pb = [];
    const game = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
    addEventListener('keydown', (e) => { if (game.includes(e.code) && !['SELECT', 'INPUT', 'BUTTON'].includes(document.activeElement?.tagName)) e.preventDefault(); if (!e.repeat) this.pressed.push(e.code); this.k.add(e.code); });
    addEventListener('keyup', (e) => this.k.delete(e.code)); addEventListener('blur', () => this.k.clear());
  }
  take() { const p = this.pressed; this.pressed = []; return p; }
  update(dt, v) {
    const h = (...c) => c.some((x) => this.k.has(x)), to = (a, b, r) => a + Math.max(-r * dt, Math.min(r * dt, b - a));
    const s = (h('ArrowRight', 'KeyD') ? 1 : 0) - (h('ArrowLeft', 'KeyA') ? 1 : 0);
    const rate = s === 0 ? 4.2 : Math.sign(s) !== Math.sign(this.steer) && this.steer ? 6 : 2.6 - Math.min(0.9, v / 110);
    this.steer = to(this.steer, s, rate); this.thr = to(this.thr, h('ArrowUp', 'KeyW') ? 1 : 0, h('ArrowUp', 'KeyW') ? 4 : 9); this.brk = to(this.brk, h('ArrowDown', 'KeyS') ? 1 : 0, h('ArrowDown', 'KeyS') ? 3.2 : 9); this.rear = h('Space') ? 1 : 0; this.back = h('KeyV');
    let o = { steer: this.steer, throttle: this.thr, brake: this.brk, rear: this.rear };
    const g = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected && p.mapping === 'standard'); this.pad = g ?? null;
    if (g) { const x = g.axes[0], dz = Math.abs(x) < 0.08 ? 0 : (Math.abs(x) - 0.08) / 0.92, st = Math.sign(x) * dz ** 1.4; if (dz) o.steer = st; o.throttle = Math.max(o.throttle, g.buttons[7].value); o.brake = Math.max(o.brake, g.buttons[6].value); o.rear = Math.max(o.rear, g.buttons[1].value); this.back ||= g.buttons[10]?.pressed;
      [[0, 'KeyE'], [2, 'KeyQ'], [3, 'KeyC'], [9, 'Escape'], [8, 'KeyR']].forEach(([b, c]) => { const d = g.buttons[b]?.pressed; if (d && !this.pb[b]) this.pressed.push(c); this.pb[b] = d; }); }
    if (this.touch) { const t = this.touch.update(dt); if (t.steer) o.steer = t.steer; for (const k of ['throttle', 'brake', 'rear']) o[k] = Math.max(o[k], t[k]); }
    return o;
  }
}
