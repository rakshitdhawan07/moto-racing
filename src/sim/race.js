import { Bike, interact, ASSISTS } from './bike.js';
import { Rider } from './ai.js';

export const DT = 1 / 120;
export const LEVELS = {
  easy: { mu: 0.86, brake: 6.6, spread: 0.10 },
  medium: { mu: 1.0, brake: 7.8, spread: 0.10 },
  hard: { mu: 1.13, brake: 8.9, spread: 0.08 },
};
export const NAMES = ['M. Reyes', 'K. Tanaka', 'L. Moretti', 'J. Holt', 'A. Novak', 'D. Okafor', 'S. Lindqvist', 'T. Beaumont', 'R. Iyer', 'C. Duarte', 'P. Kowalski'];

export class Race {
  constructor(track, { laps = 3, opponents = 7, level = 'medium', assists = 'standard', autoGears = true, playerAI = false, grid = null } = {}) {
    // grid: optional starting order for a championship, [{ rider, q }] with rider -1 for the player and q from 0 (fastest) to 1
    this.track = track; this.laps = laps; this.time = 0; this.phase = 'grid'; this.countdown = 5.2; this.events = [];
    const L = LEVELS[level], total = grid ? grid.length : opponents + 1, playerSlot = grid ? grid.findIndex((g) => g.rider < 0) : total - 1;
    this.entries = [];
    for (let slot = 0; slot < total; slot++) {
      const bike = new Bike(track, slot), back = 9 + slot * 7.5, isPlayer = slot === playerSlot, rider = grid ? grid[slot].rider : slot, who = Math.max(0, rider);
      bike.reset(track.n - back / track.ds, slot % 2 ? 2.6 : -2.6, 0);
      const e = { bike, isPlayer, slot, rider: isPlayer ? -1 : rider, name: isPlayer ? 'YOU' : NAMES[who % NAMES.length], progress: -back, lapStart: 0, lap: 1, laps: [], best: Infinity, finished: false, finishTime: 0, pos: slot + 1, lastS: bike.loc.s, maxSpeed: 0 };
      if (!isPlayer || playerAI) {
        const q = grid ? grid[slot].q : opponents > 1 ? slot / (opponents - 0.999) : 0; // front of the grid is quicker
        e.ai = new Rider(bike, { mu: L.mu - L.spread * Math.min(1, q), brake: L.brake - 0.8 * Math.min(1, q), seed: who + 1, aggression: 0.4 + ((who * 7) % 5) / 8 });
      } else { bike.assist = ASSISTS[assists]; bike.autoGears = autoGears; this.player = e; }
      if (isPlayer) this.player = e;
      this.entries.push(e);
    }
    this.bikes = this.entries.map((e) => e.bike);
    this.order = [...this.entries];
  }

  step() {
    const dt = DT, { track } = this;
    if (this.phase === 'grid') {
      this.countdown -= dt;
      if (this.countdown <= 0) { this.phase = 'race'; this.time = 0; this.events.push({ type: 'go' }); }
      for (const e of this.entries) { // engines rev on the grid, bikes held
        const b = e.bike; b.savePrev();
        const th = e.isPlayer && !e.ai ? b.input.throttle : this.countdown < 2.5 ? 0.55 + 0.3 * Math.sin(this.countdown * 9 + e.slot) : 0.05;
        b.rpm += (1300 + th * 9500 - b.rpm) * dt * 7; b.throttleOut = th;
      }
      return;
    }
    this.time += dt;
    for (const e of this.entries) {
      if (e.ai) e.ai.update(dt, this.bikes, this.time, true);
      else {
        const b = e.bike, as = b.assist;
        if (e.finished) { this.auto ??= new Rider(b, { mu: 0.75, brake: 5, seed: 3 }); this.auto.update(dt, this.bikes, this.time, true); }
        else if (as.autoBrake && !b.crash) {
          const vt = track.sample(track.lineSpeed, b.loc.u + (b.v * 0.22) / track.ds) * 0.97, over = b.v - vt;
          if (over > 0) { b.input.brake = Math.max(b.input.brake, Math.min(1, over * 0.3)); b.input.throttle = Math.min(b.input.throttle, Math.max(0, 1 - over)); }
        }
      }
      e.bike.step(dt);
    }
    interact(this.bikes, dt);
    for (const e of this.entries) {
      const s = e.bike.loc.s;
      let ds = s - e.lastS;
      if (ds > track.length / 2) ds -= track.length; else if (ds < -track.length / 2) ds += track.length;
      e.lastS = s; e.progress += ds;
      e.maxSpeed = Math.max(e.maxSpeed, e.bike.v);
      if (!e.finished && e.progress >= e.lap * track.length) {
        const lt = this.time - e.lapStart; e.lapStart = this.time; e.laps.push(lt);
        const pb = lt < e.best; e.best = Math.min(e.best, lt);
        if (e.lap >= this.laps) { e.finished = true; e.finishTime = this.time; if (e.isPlayer) this.phase = 'finished'; } else e.lap++;
        this.events.push({ type: 'lap', entry: e, time: lt, pb });
      }
    }
    this.order.sort((a, b) => (a.finished && b.finished ? a.finishTime - b.finishTime : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress));
    this.order.forEach((e, i) => { e.pos = i + 1; });
  }

  respawnPlayer() {
    const b = this.player.bike;
    if (b.crash || this.phase !== 'race') return;
    b.reset(b.loc.u, 0, 8); b.ghost = 2;
  }
}
