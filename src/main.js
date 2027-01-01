import * as THREE from 'three';
import { Track, CIRCUITS, wrapAngle } from './sim/track.js';
import { Race, DT } from './sim/race.js';
import { Ghosts } from './sim/ghost.js';
import { ROUNDS, POINTS, ME, newSeason, gridFor, addResult, standings, finished, readSeason } from './sim/season.js';
import { encodeLap, decodeLap, cleanName } from './sim/link.js';
import { World } from './view/world.js';
import { Fleet, LIVERIES } from './view/fleet.js';
import { Effects } from './view/effects.js';
import { bakeSky, SUN, HORIZON } from './view/sky.js';
import { Audio } from './audio.js';
import { Input } from './input.js';
import { TOUCH, TouchControls, fullTilt } from './touch.js';
import { Hud, fmt, ord } from './hud.js';

const $ = (id) => document.getElementById(id), form = $('opts');
for (const [id, c] of Object.entries(CIRCUITS)) form.track.add(new Option(c.name, id));
LIVERIES.forEach((l, i) => form.livery.add(new Option(l[2], i)));
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('apex.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('apex.' + k, JSON.stringify(v)); } catch { /* private mode */ } } };
if (TOUCH) { form.quality.value = 'low'; form.opponents.value = '5'; form.assists.value = 'beginner'; form.level.value = 'easy'; form.gears.options[1].text = 'Manual (+ and − buttons)'; } // gentler defaults for phones
for (const [k, v] of Object.entries(store.get('opts', {}))) if (form[k] && (form[k].tagName !== 'SELECT' || [...form[k].options].some((x) => x.value === String(v)))) form[k].value = v;
if (TOUCH) for (const s of form.querySelectorAll('select')) { // iPhones ignore text alignment in a select, so show the value ourselves and lay the real one invisibly over the row
  const v = document.createElement('span'), sync = () => { v.textContent = s.selectedOptions[0]?.text ?? ''; }; v.className = 'val'; v.ariaHidden = 'true'; s.before(v); s.addEventListener('change', sync); s.addEventListener('sync', sync); sync();
}
const opts = () => Object.fromEntries(new FormData(form));

const pickTrack = (id) => { form.track.value = id; form.track.dispatchEvent(new Event('sync')); }; // also updates the value drawn on phones
const tracks = {}, getTrack = (id) => (tracks[id] ??= new Track(id));
// A challenge link only fits the circuit it was ridden on, so the link decides which one to load.
let dare = null, badLink = false;
if (location.hash.startsWith('#c=')) {
  for (const id of Object.keys(CIRCUITS)) { const c = decodeLap(location.hash.slice(3), getTrack(id)); if (c) { dare = { ...c, track: id }; pickTrack(id); break; } }
  badLink = !dare;
}
let track = getTrack(form.track.value);
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance', stencil: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(65, 1, 0.12, 5000);
scene.fog = new THREE.FogExp2(HORIZON.clone().multiplyScalar(0.95), 0.00085);
bakeSky(renderer, scene); scene.environmentIntensity = 0.7;
const sun = new THREE.DirectionalLight('#fff0d8', 3.6); sun.castShadow = true; scene.add(sun, sun.target);
const Q = { low: { shadow: 1024, area: 26, max: 0.9 }, medium: { shadow: 2048, area: 38, max: 1.25 }, high: { shadow: 3072, area: 60, max: 2 } };
if (TOUCH) { Q.low.max = 1.5; Q.medium.max = 2; Q.high.max = 3; } // small, dense screens: these are still fewer pixels than a PC window
let quality = opts().quality, world = new World(scene, track, quality);
const fleet = new Fleet(scene), ghostBike = new Fleet(scene, 1, true), fx = new Effects(scene), hud = new Hud(track), input = new Input(), audio = new Audio();
const touch = TOUCH ? (input.touch = new TouchControls((c) => input.pressed.push(c))) : null; hud.compact = TOUCH;

// --- adaptive resolution: hold the display's frame rate by trading pixels --------
const res = { scale: 1, avg: 16.7, t: 0, ceil: 9, good: 0, target: 16.7, trial: null };
function applyRes() { const r = Math.min(devicePixelRatio, Q[quality].max) * res.scale; renderer.setPixelRatio(r); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
function applyQuality() { const s = Q[quality]; sun.shadow.mapSize.set(s.shadow, s.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; const c = sun.shadow.camera; c.left = c.bottom = -s.area; c.right = c.top = s.area; c.near = 10; c.far = 260; c.updateProjectionMatrix(); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; Object.assign(res, { scale: 1, ceil: 9, good: 0, t: 0, target: 16.7, trial: null }); applyRes(); }
applyQuality(); addEventListener('resize', applyRes);
function adapt(ms) {
  if (ms > 100) return; // tab switch or load, not a rendering cost
  res.avg += (ms - res.avg) * 0.05; res.t += ms;
  if (res.t < 1200) return;
  const set = (v) => { res.scale = v; res.t = 0; res.good = 0; applyRes(); };
  if (res.trial) { // did the last reduction actually buy anything?
    const { from, avg } = res.trial; res.trial = null;
    if (res.avg > avg * 0.94) { res.target = res.avg; return set(from); } // display or CPU limited: give the pixels back
  }
  if (res.avg > res.target * 1.12 && res.scale > 0.5) {
    res.trial = { from: res.scale, avg: res.avg }; res.ceil = res.scale - 0.02;
    set(Math.max(0.5, res.scale * Math.max(0.8, Math.sqrt(res.target / res.avg))));
  } else if (res.avg < res.target * 1.03) {
    if (res.avg < res.target * 0.8) res.target = Math.max(16.7, res.avg);
    if (res.scale < 1 && ++res.good > 480) { const n = Math.min(1, res.scale + 0.06); if (n < res.ceil) set(n); else { res.good = 0; res.ceil += 0.03; } }
  }
}

// --- ghost lap (time trial only) ---
// Each circuit keeps its own records. Meridian came first, so its entries have no prefix.
const saveKey = (k) => (track.id === 'meridian' ? '' : track.id + '.') + k, ghostPose = {};
const trackGhosts = () => { const key = saveKey('ghost.'), g = new Ghosts(track, { load: (k) => store.get(key + k, null), save: (k, v) => store.set(key + k, v) }); g.challenge = dare?.track === track.id ? dare : null; return g; };
let ghosts = trackGhosts();
let trial = false, cup = false, season = readSeason(store.get('season', null)); ghostBike.group.visible = false;

// --- state --------------------------------------------------------------------------
let race, mode = 'menu', acc = 0, camMode = store.get('cam', 0), colors = [], attractT = 0, focus = 0, over = 0;
const S = Array.from({ length: 12 }, () => ({}));
function liveryOf(rider) { const mine = +opts().livery, rest = LIVERIES.filter((_, i) => i !== mine); return rider < 0 ? LIVERIES[mine] : rest[rider % rest.length]; }
function setRace(o, attract) {
  race = new Race(track, o); fx.clear(); over = 0; acc = 0;
  colors = [];
  race.entries.forEach((e, i) => { colors[i] = liveryOf(e.rider); fleet.setLivery(i, colors[i][0], colors[i][1]); });
  fleet.setCount(race.entries.length);
  cam.ready = false; if (attract) { race.countdown = 0.01; for (let i = 0; i < 120 * 12; i++) race.step(); }
  for (const e of race.entries) interpolate(e.bike, S[e.slot], 1); // the camera may run before the first frame
}
function rebuild() { scene.remove(world.group); world.dispose(); world = new World(scene, track, quality); applyQuality(); }
function useTrack(id) { // swaps the circuit everywhere; the caller then starts a race or the menu demo on it
  pickTrack(id); if (id === track.id) return; track = getTrack(id); cam.tv = null; hud.setTrack(track); ghosts = trackGhosts(); rebuild();
}
const attract = () => setRace({ laps: 99, opponents: 7, level: 'medium', playerAI: true }, true);
async function startRace(kind = trial, champ = cup) {
  trial = kind; cup = champ;
  audio.start(); if (cup) useTrack(ROUNDS[season.results.length]); const o = opts(), note = touch ? await touch.begin(o) : ''; if (touch) $('psens').value = o.sens;
  store.set('opts', o);
  if (o.quality !== quality) { quality = o.quality; rebuild(); }
  setRace({ ...(cup ? { laps: season.laps, level: season.level, grid: gridFor(season) } : { laps: trial ? Infinity : +o.laps, opponents: trial ? 0 : +o.opponents, level: o.level }), assists: o.assists, autoGears: o.gears === 'auto' });
  ghosts.begin(); world.guide.visible = o.line === 'on'; show('race'); document.activeElement?.blur();
  updateCamera(0.016, 1); await renderer.compileAsync(scene, camera); last = performance.now();
  if (cup) hud.message(`Round ${season.results.length + 1} of ${ROUNDS.length}`, `${track.name}: you start ${ord(race.player.pos)}`, 3);
  if (note) hud.message('Touch steering', `${note}: drag your left thumb to steer`, 4);
}
function show(m) { mode = m; $('menu').hidden = m !== 'menu'; $('pause').hidden = m !== 'pause'; $('results').hidden = m !== 'results'; $('share').hidden = $('season').hidden = true; $('invite').hidden = !trial || !myLap(); $('hud').hidden = m === 'menu' || m === 'results'; if (touch) { touch.release(); touch.awake(m === 'race'); } }
function toMenu() { attract(); world.guide.visible = false; show('menu'); showDare(); }
form.addEventListener('submit', (e) => { e.preventDefault(); if (e.submitter?.id === 'cup') openSeason(); else startRace(e.submitter?.id === 'tt', false); });
form.track.addEventListener('change', () => { useTrack(form.track.value); attract(); world.guide.visible = false; $('tt').textContent = ghosts.challenge ? `Beat ${rivalName()}` : 'Time trial'; });
form.livery.addEventListener('change', () => { const i = race.player.slot; colors[i] = LIVERIES[+form.livery.value]; fleet.setLivery(i, colors[i][0], colors[i][1]); });
$('resume').onclick = () => { if (touch) { audio.start(); touch.fullscreen(); touch.tilt.centre(); } show('race'); }; $('restart').onclick = () => startRace(); $('again').onclick = () => (cup ? openSeason() : startRace()); $('quit').onclick = $('tomenu').onclick = toMenu;
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'race') pause(); });
const soundLabel = () => { $('sound').textContent = audio.muted ? 'Sound: off' : 'Sound: on'; };
if (touch) audio.muted = store.get('muted', false); soundLabel(); $('sound').onclick = () => { audio.muted = !audio.muted; store.set('muted', audio.muted); soundLabel(); };
// --- championship ---
const cells = (tag, list) => list.map((c) => { const d = document.createElement(tag); d.append(c); return d; });
// Until round one is finished the season follows the menu settings; after that laps, rivals and skill are fixed.
const freshSeason = () => { const o = opts(); return newSeason({ laps: +o.laps, opponents: +o.opponents, level: o.level }); };
let sure = false;
function openSeason() {
  store.set('opts', opts()); if (!season?.results.length) season = freshSeason(); sure = false;
  const n = season.results.length, end = finished(season), table = standings(season), place = table.findIndex((r) => r.rider === ME) + 1, skill = [...form.level.options].find((x) => x.value === season.level).text;
  if (!end) useTrack(ROUNDS[n]); attract(); world.guide.visible = false; show('menu'); $('menu').hidden = true; $('season').hidden = false;
  $('sTitle').textContent = end ? (place === 1 ? 'You are the champion!' : `You finished the season ${ord(place)}`) : `Round ${n + 1} of ${ROUNDS.length}: ${CIRCUITS[ROUNDS[n]].name}`;
  $('sInfo').textContent = `${season.laps} lap${season.laps > 1 ? 's' : ''} a round, ${season.opponents} rivals, ${skill} skill. ` + (end ? `${table[0].rider === ME ? table[1].name + ' was second' : table[0].name + ' took the title'}.` : n ? 'Everyone starts where they finished the last race.' : 'You start last in round one. A win is worth 25 points. Change laps, rivals or skill in the menu first.');
  $('sGo').textContent = end ? 'New season' : n ? `Start round ${n + 1}` : 'Start season'; $('sNew').textContent = 'New season'; $('sNew').hidden = end || !n;
  const head = document.createElement('tr'); head.append(...cells('th', ['', 'Rider', ...ROUNDS.map((_, i) => `R${i + 1}`), 'Points'])); $('sHead').replaceChildren(head);
  $('sRows').replaceChildren(...table.map((r, i) => { const row = document.createElement('tr'), chip = document.createElement('i'), who = document.createElement('span'); if (r.rider === ME) row.className = 'me'; chip.className = 'chip'; chip.style.background = liveryOf(r.rider)[0]; who.append(chip, r.name); row.append(...cells('td', [n ? i + 1 : '', who, ...ROUNDS.map((_, k) => (k < n ? ord(r.places[k] + 1) : '·')), r.points])); return row; }));
  $('sGo').focus();
}
$('sGo').onclick = () => { if (finished(season)) { season = null; openSeason(); } else startRace(false, true); };
$('sNew').onclick = () => { if (!sure) { sure = true; $('sNew').textContent = 'Erase this season?'; return; } season = null; store.set('season', null); openSeason(); };
$('sMenu').onclick = toMenu;
// --- challenge links: the whole ghost travels in the part of the address after #, which browsers never send to a server ---
const myLap = () => (ghosts.best.flying ? 'flying' : ghosts.best.standing ? 'standing' : null), rivalName = (first) => dare?.name || (first ? 'Your friend' : 'your friend');
function showDare(bad) {
  const c = dare, on = !!(c || bad); $('dare').hidden = !on; form.hidden = on; $('tt').textContent = c ? `Beat ${rivalName()}` : 'Time trial'; $('accept').hidden = $('dareOpts').hidden = !c; $('decline').textContent = c ? 'No thanks' : 'OK';
  if (c) { $('dareT').textContent = `${rivalName(true)} challenges you`; $('dareP').textContent = `Beat ${fmt(c.lap.time)} at ${CIRCUITS[c.track].name}${c.kind === 'flying' ? '. Lap 1 is your warm-up, then their ghost joins you on lap 2.' : ' from a standing start.'}`; }
  else if (bad) { $('dareT').textContent = 'This link does not work'; $('dareP').textContent = 'It may have been cut off when it was copied, or made for an older version of the track. Ask for a new one.'; }
}
if (dare || badLink) showDare(badLink);
addEventListener('hashchange', () => { if (location.hash.startsWith('#c=')) location.reload(); });
$('accept').onclick = () => { useTrack(dare.track); startRace(true, false); };
$('dareOpts').onclick = () => { $('dare').hidden = true; form.hidden = false; };
$('decline').onclick = () => { dare = ghosts.challenge = null; history.replaceState(null, '', location.pathname + location.search); showDare(); };
const shareText = () => `I did ${fmt(ghosts.best[myLap()].time)} at ${track.name} on Apex 1000. Can you beat my ghost?`;
function shareLink() {
  const name = cleanName($('myName').value), kind = myLap(), code = encodeLap(ghosts.best[kind], kind, name, track); store.set('name', name);
  if (!code) $('shareMsg').textContent = 'This lap is too long to send. Set one under 5 minutes first.';
  return code && `${location.origin}${location.pathname}#c=${code}`;
}
$('myName').value = store.get('name', ''); $('myName').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); }); // typing must not reach the game's keys
$('invite').onclick = () => { const k = myLap(); $('shareP').textContent = `Your ${k === 'flying' ? 'best lap' : 'best lap from a standing start'}, ${fmt(ghosts.best[k].time)}, is saved inside the link. Whoever opens it races your ghost.`; $('shareMsg').textContent = ''; $('shareUrl').hidden = true; $('send').hidden = !navigator.share; $('share').hidden = false; };
$('shareX').onclick = () => { $('share').hidden = true; };
$('send').onclick = async () => { const url = shareLink(); if (!url) return; try { await navigator.share({ text: shareText(), url }); $('shareMsg').textContent = 'Sent. Good luck!'; } catch (e) { if (e.name !== 'AbortError') $('copy').click(); } };
$('copy').onclick = async () => {
  const url = shareLink(); if (!url) return;
  try { await navigator.clipboard.writeText(`${shareText()} ${url}`); $('shareMsg').textContent = 'Link copied. Paste it into any chat.'; } catch { $('shareUrl').hidden = false; $('shareUrl').value = url; $('shareUrl').select(); $('shareMsg').textContent = 'Copy this link:'; }
};
const sideways = () => !touch || innerWidth >= innerHeight;
if (touch) {
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && mode === 'race') pause(); });
  $('psens').addEventListener('input', () => { form.sens.value = $('psens').value; touch.tilt.full = fullTilt(form.sens.value); store.set('opts', opts()); });
  // Phones may drop the graphics context in the background; the baked sky and textures go with it.
  renderer.domElement.addEventListener('webglcontextrestored', () => location.reload());
}

// Once you have crossed the line the result stands, so leaving the race shows it instead of pausing.
function pause() { if (race.player.finished) results(); else show('pause'); }
function results() {
  const me = race.player; $('rtitle').textContent = me.pos === 1 ? 'You won' : `You finished ${ord(me.pos)}`;
  // Riders still on track are classified by projecting their pace to the flag.
  const est = (e) => (e.finished ? e.finishTime : race.time + (race.laps * track.length - e.progress) / Math.max(35, e.progress / race.time));
  const L = [...race.entries].map((e) => [est(e), e]).sort((a, b) => a[0] - b[0]);
  if (cup) { season = addResult(season, L.map(([, e]) => e.rider)); store.set('season', season); }
  $('rPts').hidden = !cup; $('again').textContent = cup ? 'Standings' : 'Race again';
  $('rows').replaceChildren(...L.map(([t, e], i) => { const r = document.createElement('tr'); if (e.isPlayer) r.className = 'me'; for (const c of [i + 1, e.name, i ? `+${(t - L[0][0]).toFixed(3)}` : fmt(t), fmt(e.best), ...(cup ? [`+${POINTS[i]}`] : [])]) { const d = document.createElement('td'); d.textContent = c; r.append(d); } return r; }));
  show('results'); $('again').focus();
}

// --- interpolation between fixed physics steps -----------------------------------------
const mix = (a, b, t) => a + (b - a) * t;
function interpolate(b, s, a) {
  const p = b.prev; for (const k of ['x', 'y', 'z', 'lean', 'pitch', 'slide', 'susF', 'susR', 'hang', 'tuck']) s[k] = mix(p[k] ?? b[k], b[k], a);
  if (Math.abs(b.x - p.x) > 5) { s.x = b.x; s.z = b.z; s.y = b.y; }
  s.psi = p.psi + wrapAngle(b.psi - p.psi) * a; s.steer = b.steerAngle; s.wheelF = b.wheelF; s.wheelR = b.wheelR; s.crash = b.crash; s.brake = b.crash ? 0 : b.brakeOut * Math.min(1, b.v / 20);
  const l = b.loc, dot = Math.cos(b.psi - Math.atan2(track.tz[l.i], track.tx[l.i])); s.slope = Math.atan(track.at(track.slope, l.i, l.f) * dot);
  s.blink = b.ghost > 0 && mode === 'race' && Math.floor(b.ghost * 9) % 2 === 1; return s;
}

// --- cameras ------------------------------------------------------------------------------
const cam = { ready: false, yaw: 0, roll: 0, fov: 65, pos: new THREE.Vector3(), look: new THREE.Vector3(), shake: 0, back: 0 }, tv = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), rq = new THREE.Quaternion();
function updateCamera(dt, a) {
  const b = race.player.bike, s = S[race.player.slot], sp = b.v, k = (r) => 1 - Math.exp(-r * dt), time = performance.now() / 1000;
  let fov, near = 0.12;
  if (mode === 'menu') {
    // trackside broadcast camera following the pack
    if ((attractT -= dt) <= 0 || !cam.tv) { attractT = 9; focus = Math.floor(Math.random() * race.entries.length); const f = race.entries[focus].bike, d = Math.random() < 0.5 ? -1 : 1, u = f.loc.u + (f.v * 4.2) / track.ds, o = track.place(u, d * 8.6, {}); cam.tv = new THREE.Vector3(o.x, o.y + 0.9 + Math.random() * 2.2, o.z); cam.ready = false; }
    const f = S[race.entries[focus].slot]; tv.set(f.x, f.y + 0.8, f.z); if (!cam.ready) { cam.look.copy(tv); cam.ready = true; } cam.look.lerp(tv, k(14)); camera.position.copy(cam.tv); camera.lookAt(cam.look);
    const D = cam.tv.distanceTo(cam.look); fov = THREE.MathUtils.clamp(520 / D, 11, 58); cam.fov += (fov - cam.fov) * k(5);
  } else {
    if (!cam.ready) { cam.yaw = s.psi; cam.roll = 0; cam.fov = 65; }
    const crash = !!b.crash; cam.shake += ((crash ? 0.5 : 0) + b.surf.bump * Math.min(1, sp / 25) * 0.9 + Math.max(0, sp - 45) / 160 - cam.shake) * k(8); if (b.hit > 1) cam.shake = Math.min(2.5, cam.shake + b.hit * 0.15);
    const j = cam.shake * 0.012, nx = (Math.sin(time * 71) + Math.sin(time * 113)) * j, ny = (Math.sin(time * 83 + 1) + Math.sin(time * 127)) * j, look = input.back ? Math.PI : 0;
    if (camMode === 2 && !crash) {
      camera.position.copy(fleet.eye); camera.position.y += ny * 0.5; const yaw = s.psi + look + s.lean * 0.16; // eyes lead into the corner
      tv.set(Math.cos(yaw), -0.17 + s.slope + s.pitch * 0.8, Math.sin(yaw)).add(camera.position); camera.up.set(0, 1, 0); camera.lookAt(tv); cam.roll += (-s.lean * 0.62 - cam.roll) * k(20); camera.quaternion.multiply(rq.setFromAxisAngle(Z, input.back ? -cam.roll : cam.roll)); fov = 74 + sp * 0.12; near = 0.08;
    } else {
      const [D, H, A] = camMode === 1 ? [2.75, 1.42, 1.0] : [3.9, 1.75, 0.95]; const t = crash ? b.crash.rider : s;
      cam.yaw += wrapAngle((crash ? cam.yaw : s.psi) - cam.yaw) * k(7.5); const y = cam.yaw + look, dd = D + sp * 0.006 - Math.max(-0.35, Math.min(0.35, b.ax * 0.03));
      const c = Math.cos(y), q = Math.sin(y), side = s.lean * 0.42; camera.position.set(t.x - c * dd - q * side + nx, s.y + H + ny - s.slope * dd, t.z - q * dd + c * side);
      tv.set(t.x + c * 7 - q * side * 0.5, (crash ? s.y + 0.3 : s.y + A + s.slope * 7), t.z + q * 7 + c * side * 0.5); camera.up.set(0, 1, 0); camera.lookAt(tv); cam.roll += (-s.lean * 0.24 - cam.roll) * k(9); camera.quaternion.multiply(rq.setFromAxisAngle(Z, cam.roll)); fov = 60 + sp * 0.26;
    }
    cam.fov = cam.ready ? cam.fov + (fov - cam.fov) * k(4) : fov; cam.ready = true;
  }
  if (Math.abs(camera.fov - cam.fov) > 0.02 || camera.near !== near) { camera.fov = cam.fov; camera.near = near; camera.updateProjectionMatrix(); }
  // shadow frustum follows the action, snapped to texels so edges do not crawl
  const f = mode === 'menu' ? S[race.entries[focus].slot] : s, area = Q[quality].area, tx = (area * 2) / Q[quality].shadow, fw = mode === 'menu' ? 0 : area * 0.55;
  const cx = f.x + Math.cos(f.psi) * fw, cz = f.z + Math.sin(f.psi) * fw; tv.set(cx, f.y, cz).applyQuaternion(sq.copy(sunQ).invert()); tv.x = Math.round(tv.x / tx) * tx; tv.y = Math.round(tv.y / tx) * tx; tv.applyQuaternion(sunQ); sun.target.position.copy(tv); sun.position.copy(tv).addScaledVector(SUN, 120);
}
const sunQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(SUN, new THREE.Vector3(), new THREE.Vector3(0, 1, 0))), sq = new THREE.Quaternion();

function keys() {
  for (const c of input.take()) {
    if (mode === 'race') { if (c === 'KeyC') { camMode = (camMode + 1) % 3; store.set('cam', camMode); } else if (c === 'KeyR') race.respawnPlayer(); else if (c === 'KeyE') race.player.bike.input.up = true; else if (c === 'KeyQ') race.player.bike.input.down = true; else if (c === 'Escape' || c === 'KeyP') pause(); }
    else if (mode === 'pause' && (c === 'Escape' || c === 'KeyP')) show('race'); if (c === 'KeyM') { audio.muted = !audio.muted; soundLabel(); }
  }
}
function lapDone(d) { // runs after the race's own lap message, so it can add to it
  if (!d) return; events();
  if (d.dare !== null) { hud.message(fmt(d.time), d.dare < 0 ? `You beat ${rivalName()} by ${(-d.dare).toFixed(3)}!` : `${d.dare.toFixed(3)} behind ${rivalName()}`, 4); return; }
  hud.message(fmt(d.time), d.gap === null ? 'Your ghost is set. Beat it!' : d.saved ? `Faster by ${(-d.gap).toFixed(3)}. New ghost saved` : `${d.gap.toFixed(3)} slower than your ghost`, 3.5);
}
function ghostLap() { // poses the ghost and returns what the display needs
  if (!trial || mode === 'menu') { ghostBike.group.visible = false; return null; }
  const e = race.player, lap = ghosts.rival, t = race.time - e.lapStart, on = !!lap && race.phase === 'race' && t > 0.25 && t < lap.time; ghostBike.group.visible = on;
  if (on) { lap.pose(t - DT + acc, ghostPose); /* bikes are drawn between the last two steps */ ghostBike.pose(0, ghostPose, false); ghostBike.flush(); }
  return { title: ghosts.dared ? `${rivalName(true)}’s lap to beat` : 'Best lap to beat', none: ghosts.challenge && !ghosts.dared ? 'Starts lap 2' : 'None yet', rival: lap?.time, gap: lap && race.phase === 'race' && t > 1 ? t - lap.timeAt(e.progress - ghosts.laps * track.length) : null, ghost: on ? ghostPose : null };
}
function events() {
  for (const ev of race.events.splice(0)) {
    if (mode !== 'race') continue;
    if (ev.type === 'go') { hud.message('GO', '', 1.1); audio.beep(1040, 0.5, 0.2); }
    if (ev.type === 'lap' && ev.entry.isPlayer) { const rec = store.get(saveKey('record'), Infinity) ?? Infinity; if (ev.time < rec) store.set(saveKey('record'), ev.time); const left = race.laps - ev.entry.laps.length; hud.message(fmt(ev.time), left === 0 ? 'Chequered flag' : ev.time < rec ? 'New track record' : left === 1 ? 'Final lap' : ev.pb ? 'Personal best' : '', 3); }
  }
}

let last = performance.now(), lampN = 0, fpsT = 0, frames = 0, wrong = 0;
export const stats = { cpu: 0 };
function frame(now) {
  requestAnimationFrame(frame);
  const ms = now - last; last = now; const dt = Math.min(0.05, Math.max(0, ms / 1000)), t0 = performance.now(); if (mode !== 'pause') adapt(ms);
  const held = mode === 'pause' || (mode === 'race' && !sideways()); if (touch) { const turn = mode === 'race' && held; if ($('rotate').hidden === turn) $('rotate').hidden = !turn; if (mode === 'race' && race.phase === 'grid') touch.tilt.centre(); } // however you hold it at lights out is straight ahead
  const ctl = input.update(dt, race.player.bike.v); keys();
  if (!held) {
    if (mode === 'race' && !race.player.finished) Object.assign(race.player.bike.input, ctl);
    acc += dt; let n = 0; while (acc >= DT) { if (n++ < 7) { race.step(); if (trial && mode === 'race') lapDone(ghosts.step(race)); } acc -= DT; } events();
    if (mode === 'race') {
      if (race.phase === 'grid') { const l = race.countdown > 0.35 ? Math.max(0, Math.min(5, Math.floor(5.2 - race.countdown) + 1)) : 5; if (l !== lampN && l > 0) audio.beep(520); lampN = l; world.setLamps(l); } else { lampN = 0; world.setLamps(0); }
      if (race.player.finished && (over += dt) > 3.5) results();
      const b = race.player.bike, rel = Math.cos(b.psi - track.psi[b.loc.i]); wrong = rel < -0.3 && b.v > 4 && !b.crash ? wrong + dt : 0; if (wrong > 0.8) { hud.message('WRONG WAY', touch ? 'Tap the reset button' : 'Press R to reset', 0.4); }
      if (b.crash && b.crash.t < 0.05) { hud.message(b.crash.type === 'highside' ? 'HIGHSIDE' : 'CRASHED', { lowside: 'Asked too much of the tyres', highside: 'Wheel left the ground or the rear snapped', impact: 'Contact' }[b.crash.type], 2.4); audio.thump(0.9, 160, 0.5); } else if (b.hit > 2) audio.thump(0.35, 180, 0.15);
    }
  }
  const a = acc / DT, mine = race.player.slot;
  for (const e of race.entries) { interpolate(e.bike, S[e.slot], a); fleet.pose(e.slot, S[e.slot], false); if (!held) { const b = e.bike, dx = b.x - camera.position.x, dz = b.z - camera.position.z; if (dx * dx + dz * dz < 25000) fx.bike(b, dt); } }
  if (camMode === 2 && mode !== 'menu') fleet.pose(mine, S[mine], !race.player.bike.crash);
  const versus = ghostLap(); fleet.flush(); if (!held) { updateCamera(dt, a); fx.update(dt, renderer.domElement.height); }
  const me = race.player.bike; world.guideU.v.value = me.v; world.guideU.me.value = me.loc.s;
  if (world.tufts) for (const m of world.tufts) { const c = m.boundingSphere.center; m.visible = (c.x - camera.position.x) ** 2 + (c.z - camera.position.z) ** 2 < 130 ** 2; }
  audio.update(race.bikes, me, camera.position, tv.set(1, 0, 0).applyQuaternion(camera.quaternion), mode === 'race' && !held);
  if (mode === 'race') hud.update(race, dt, colors, versus);
  renderer.render(scene, camera); stats.cpu += (performance.now() - t0 - stats.cpu) * 0.05;
  frames++; if (now - fpsT > 500) { hud.text('fps', `${Math.round((frames * 1000) / (now - fpsT))} fps`); fpsT = now; frames = 0; }
}
attract(); world.guide.visible = false; show('menu');
renderer.compileAsync(scene, camera).then(() => { $('go').disabled = $('tt').disabled = $('cup').disabled = $('accept').disabled = false; $('go').textContent = 'Start race'; last = performance.now(); requestAnimationFrame(frame); });
if (import.meta.env.DEV) window.__g = { get track() { return track; }, get race() { return race; }, get mode() { return mode; }, get season() { return season; }, renderer, res, stats, camera, scene, input, get world() { return world; }, set cam(v) { camMode = v; }, S, fleet, audio, get ghosts() { return ghosts; }, ghostBike, step(n) { for (let i = 0; i < n; i++) { race.step(); if (trial) lapDone(ghosts.step(race)); } } };
