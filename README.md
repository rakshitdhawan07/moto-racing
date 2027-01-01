# Apex 1000

![Racing through a right-hand corner](docs/screenshot.jpg)

A single-player superbike racing game that runs in the browser. Race up to 11 NPC riders around a 3.95 km circuit, with handling driven by a purpose-built motorcycle physics model.

**[Play it in your browser](https://rakshitdhawan07.github.io/moto-racing/)**

Built with [Three.js](https://threejs.org) and [Vite](https://vite.dev). Bikes, scenery, textures and sound are all generated in code, so there are no asset files to download.

## Run it

Requires Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

Open the address Vite prints, in a desktop browser with WebGL 2.

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build in `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Headless physics, track and race tests |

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

New to it? Set **Riding aids** to "Full + auto braking" and leave the racing line on. Green means you can keep accelerating; red means brake.

## Features

- Leaning steers the bike. Braking, drive and cornering share each tyre's grip, which produces wheelies, stoppies, lowsides and highsides.
- NPC riders use the same physics as the player, with no rubber-banding. They overtake, slipstream and leave racing room.
- Three skill levels, three levels of riding aids, and automatic or manual gearbox.
- Chase, close and first-person cameras.
- Lap timing, live standings, minimap and a track record saved in the browser.

## Performance

- Every bike and rider part is GPU-instanced, so a full grid adds very few draw calls.
- Physics runs at a fixed 120 Hz and is interpolated for display.
- Resolution drops automatically if the frame rate does.

If it still runs slowly, choose a lower **Graphics** setting in the menu.

## Code layout

```
src/sim/     Track, bike physics, NPC riders, race rules (no rendering code)
src/view/    Sky, scenery, bikes and riders, particles, textures
src/main.js  Game loop, cameras, menus, adaptive resolution
src/audio.js, src/input.js, src/hud.js
tests/       Tests that run the simulation in Node
```

To change the circuit, edit `POINTS` at the top of `src/sim/track.js`, then run `npm test` to check that the layout is valid.
