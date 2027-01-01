const $ = (id) => document.getElementById(id);
export const fmt = (t) => (Number.isFinite(t) ? `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}` : '–:––.–––');
const ord = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
export { ord };
export class Hud {
  constructor(track) {
    this.c = {}; this.tach = $('tach'); this.tg = this.tach.getContext('2d'); this.map = $('map'); this.mg = this.map.getContext('2d'); this.msgT = 0; this.frame = 0; this.setTrack(track);
  }
  setTrack(track) { // draws the map background once
    const xs = [...track.x], zs = [...track.z], x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), W = 380, H = 270, p = 24, k = Math.min((W - 2 * p) / (x1 - x0), (H - 2 * p) / (z1 - z0));
    this.map.width = W; this.map.height = H; this.mp = (x, z) => [p + (x - x0) * k, p + (z - z0) * k];
    this.bg = document.createElement('canvas'); this.bg.width = W; this.bg.height = H; const g = this.bg.getContext('2d'); g.lineJoin = 'round';
    for (const [w, c] of [[13, 'rgba(8,10,13,.75)'], [6, '#f3f4f5']]) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); for (let i = 0; i < track.n; i += 4) g.lineTo(...this.mp(track.x[i], track.z[i])); g.closePath(); g.stroke(); }
    const [sx, sy] = this.mp(track.x[0], track.z[0]); g.fillStyle = '#e10600'; g.fillRect(sx - 2, sy - 10, 4, 20);
  }
  text(id, v) { if (this.c[id] !== v) { this.c[id] = v; $(id).textContent = v; } } // touch the DOM only on change
  cls(id, c, on) { const k = id + c; if (this.c[k] !== on) { this.c[k] = on; $(id).classList.toggle(c, on); } }
  message(t, sub = '', dur = 2.2) { this.text('msg', t); this.text('submsg', sub); this.msgT = dur; this.cls('msgbox', 'show', true); }
  // trial: { rival: seconds or undefined, gap: seconds or null, ghost: pose or null } in time trial, otherwise null
  update(race, dt, colors, trial = null) {
    if ((this.msgT -= dt) <= 0) this.cls('msgbox', 'show', false);
    const e = race.player, b = e.bike, F = this.frame++;
    this.text('speed', String(Math.round(b.v * 3.6))); this.text('gear', b.v < 0.5 && race.phase === 'grid' ? 'N' : String(b.gear)); this.#tach(b);
    this.cls('tc', 'on', b.tcActive); this.cls('abs', 'on', b.absActive); this.cls('draft', 'on', b.draft > 0.08);
    this.cls('hud', 'trial', !!trial);
    if (F % 3) return;
    this.text('lean', `${Math.abs(Math.round((b.lean * 180) / Math.PI))}°`);
    this.text('pos', String(e.pos)); this.text('tot', `/${race.entries.length}`); this.text('lap', trial ? String(e.lap) : `${Math.min(e.lap, race.laps)}/${race.laps}`);
    this.text('cur', fmt(race.phase === 'grid' ? 0 : race.time - e.lapStart)); this.text('best', fmt(e.best)); this.text('last', fmt(e.laps.at(-1)));
    if (trial) {
      const g = trial.gap, n = e.laps.length; this.text('who', trial.title); this.text('rival', trial.rival ? fmt(trial.rival) : trial.none); this.text('laps', e.laps.slice(-4).map((t, i) => `${Math.max(0, n - 4) + i + 1}   ${fmt(t)}`).join('\n'));
      this.text('delta', g === null ? '' : `${g < 0 ? '−' : '+'}${Math.abs(g).toFixed(2)}`); this.cls('delta', 'up', g !== null && g < 0);
    } else { this.text('delta', ''); if (F % 15 === 0) this.#tower(race, colors); }
    const g = this.mg; g.clearRect(0, 0, 380, 270); g.drawImage(this.bg, 0, 0);
    if (trial?.ghost) { const [x, y] = this.mp(trial.ghost.x, trial.ghost.z); g.beginPath(); g.arc(x, y, 8, 0, 7); g.fillStyle = '#7fe3ff'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#0b0d10'; g.stroke(); }
    for (const q of [...race.entries].sort((a, z) => a.isPlayer - z.isPlayer)) { const [x, y] = this.mp(q.bike.x, q.bike.z); g.beginPath(); g.arc(x, y, q.isPlayer ? 9 : 6, 0, 7); g.fillStyle = q.isPlayer ? '#e10600' : colors[q.slot][0]; g.fill(); g.lineWidth = q.isPlayer ? 3 : 1.5; g.strokeStyle = q.isPlayer ? '#fff' : '#0b0d10'; g.stroke(); }
  }
  #tach(b) {
    const g = this.tg, W = 440, H = 46, n = 44, r = b.rpm / 15000; g.clearRect(0, 0, W, H);
    const flash = b.rpm > 13600 && Math.floor(performance.now() / 50) % 2;
    for (let i = 0; i < n; i++) { const f = i / n, h = 16 + 28 * f ** 1.6; g.fillStyle = f < r ? (flash ? '#4aa3ff' : f > 0.9 ? '#ff2a1c' : f > 0.78 ? '#ffc21a' : '#f3f4f5') : 'rgba(255,255,255,.16)'; g.fillRect(i * 10, H - h, 7, h); }
  }
  #tower(race, colors) {
    const me = race.player, at = race.order.indexOf(me), from = this.compact ? Math.max(0, Math.min(at - 1, race.order.length - 3)) : 0, L = this.compact ? race.order.slice(from, from + 3) : race.order, box = $('tower'); while (box.children.length < L.length) { const d = document.createElement('div'); d.innerHTML = '<b></b><i></i><span></span><em></em>'; box.append(d); } while (box.children.length > L.length) box.lastChild.remove();
    L.forEach((e, i) => { const d = box.children[i], gap = (e.progress - me.progress) / Math.max(15, Math.max(me.bike.v, e.bike.v)); const s = `${from + i}|${e.name}|${e.isPlayer ? '' : (gap > 0 ? '−' : '+') + Math.abs(gap).toFixed(1)}`; if (d._s === s) return; d._s = s; const [b, c, n, g] = d.children; b.textContent = from + i + 1; c.style.background = colors[e.slot][0]; n.textContent = e.name; g.textContent = s.split('|')[2]; d.className = e.isPlayer ? 'me' : ''; });
  }
}
