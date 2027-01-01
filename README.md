# Apex 1000

![Racing through a right-hand corner](docs/screenshot.jpg)

A single-player superbike racing game that runs in the browser, on computers and phones. Race up to 11 NPC riders around two circuits, with handling driven by a purpose-built motorcycle physics model.

**[Play it in your browser](https://rakshitdhawan07.github.io/moto-racing/)**

Built with [Three.js](https://threejs.org) and [Vite](https://vite.dev). Bikes, scenery, textures and sound are all generated in code, so there are no asset files to download.

## Run it

Requires Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

Open the address Vite prints, in a browser with WebGL 2.

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build in `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Headless physics, track, race, ghost and tilt tests |

## Controls

| Action | Keyboard | Gamepad (Xbox layout) |
|---|---|---|
| Throttle | Up / W | RT |
| Brake | Down / S | LT |
| Lean | Left, Right / A, D | Left stick |
| Rear brake | Space | B |
| Shift up / down (manual gearbox) | E / Q | A / X |
| Change camera | C | Y |
| Look back | V | Left stick click |
| Reset to track | R | View |
| Pause | Esc / P | Menu |
| Mute | M | |

### Phones and tablets

The same link works on phones, which get their own controls. Hold the phone sideways.

| Action | Control |
|---|---|
| Lean | Tilt the phone like handlebars, or choose **Steering: Left thumb** and drag |
| Throttle / brake | Slide up the GAS and BRAKE pedals; higher is harder |
| Rear brake, pause, camera, reset | On-screen buttons |
| Shift (manual gearbox) | + and − buttons |

- However you hold the phone when the lights go out counts as straight ahead. To set it again, pause, hold the phone level and tap Resume.
- Phones start with auto braking on, Club-level opponents and low graphics. Change any of these in the menu.
- Turn sound on or off from the pause menu. On iPhones running iOS 16.4 or later it also plays in silent mode.
- Tilt sensitivity is in the main menu and the pause menu.
- On an iPhone, allow motion access when Safari asks. For full screen, use Share, then **Add to Home Screen**.
- Browsers only share tilt readings with `https` pages, so tilt does not work from a dev server opened over plain `http` on your network.

New to it? Set **Riding aids** to "Full + auto braking" and leave the racing line on. Green means you can keep accelerating; red means brake.

## Features

- Championship: four rounds across both circuits with points, standings and rivals whose form changes from race to race. Progress is saved after every round.
- Two circuits: Meridian Raceway (3.9 km, fast and flowing) and Kestrel Hill (3.1 km, hairpins up a 60 m hill and a plunge back down). Records, ghosts and challenge links are separate for each.
- Leaning steers the bike. Braking, drive and cornering share each tyre's grip, which produces wheelies, stoppies, lowsides and highsides.
- NPC riders use the same physics as the player, with no rubber-banding. They overtake, slipstream and leave racing room.
- Three skill levels, three levels of riding aids, and automatic or manual gearbox.
- Chase, close and first-person cameras.
- Time trial with a ghost: ride alone against a see-through replay of your best lap, with a live gap in seconds.
- Challenge links: pause a time trial and choose **Challenge a friend** to send your ghost. The whole lap is stored inside the link, so no server or account is involved.
- Lap timing, live standings, minimap and a track record saved in the browser.

## Performance

- Every bike and rider part is GPU-instanced, so a full grid adds very few draw calls.
- Physics runs at a fixed 120 Hz and is interpolated for display.
- Resolution drops automatically if the frame rate does.

If it still runs slowly, choose a lower **Graphics** setting in the menu.

## Code layout

```
src/sim/     Track, bike physics, NPC riders, race rules, championship, ghost laps, challenge links (no rendering code)
src/view/    Sky, scenery, bikes and riders, particles, textures
src/main.js  Game loop, cameras, menus, adaptive resolution
src/audio.js, src/input.js, src/hud.js
src/touch.js Tilt steering, on-screen pedals, phone-only browser features
tests/       Tests that run the simulation in Node
```

To add a circuit, add an entry to `CIRCUITS` at the top of `src/sim/track.js`, then run `npm test` to check that the layout is valid. Changing an existing circuit makes its saved ghosts and challenge links stop working.
