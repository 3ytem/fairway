# Fairway

> **Starting a new session?** Read [`docs/HANDOVER.md`](docs/HANDOVER.md) first: the brief, every request, current state, known bugs and the next tasks.


A 3D browser game of exploration in an enormous, old, half-forgotten world.
Built with HTML, CSS, JavaScript and Three.js (Vite). Characters and props are built in Blender from code.

**Status: stage 1 (foundations) in progress** — the traveler character and the first environment.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/ (deployed to GitHub Pages by .github/workflows/pages.yml)
```

Controls: click to begin · WASD move · mouse look · Shift run · Space jump · wheel zoom · M map · F use (ladder, wheel) · at the helm: W/S thrust, A/D steer, Q/E vent / heat · F3 debug · Esc release mouse.

## Layout

- `src/` game code (`player/` traveler, controller, camera · `world/` terrain, water, sky, clouds · `core/` input)
- `blender/` Blender scripts that build the assets (run headless, see the header of each script)
- `public/models/` exported GLB models
- `tools/` headless browser test (`node tools/shot.mjs`)

## Rebuild the traveler

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/traveler.py -- export render poses
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/airship.py -- export render   # -> public/models/airship/ (separate parts)
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/dock.py -- export render      # landing stage (run after airship.py)
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/sandworm.py -- export render  # sandworm head
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/scorpion.py -- export render  # giant scorpion
node tools/bake_main.mjs   # the mainland (public/world/main)
python3 tools/build_creatures.py   # creature sounds
```

## Changelog

- 2026-11-29 (later) — Rope ladder climb rebuilt (`src/player/ladder.js`): the traveler walks to the foot of the ladder, reaches up rung by rung, steps onto the first rung and pulls up; hands close round the real rungs (then the hook and grab irons at the top) and feet stand on them with IK, one rung per step, opposite hand and foot together, hips swaying over the planted foot; soft knock on each rung; the climb-over and climbing down use the same motion. Test: `node tools/ladder.mjs [side|prof|close|hands] [timescale] [up|down]`, `node tools/ladder_err.mjs` (IK error per limb).
- 2026-11-29 — Airship rebuilt as separate models (door, wheel, propeller, lanterns), landing stage, real rope ladder with a climb-over, hands on the wheel. Day/night cycle. The map (M). The mainland across the Narrows: the Sundering Wastes with sandworms and giant scorpions, the Broken Stair, the Hollow Teeth, the Drifting Isles. River mouths, red water and the uphill waterfall fixed. Lore notes in docs/LORE.md.
- 2026-11-28 — Project started. Traveler character modelled, rigged and animated in Blender (idle, walk, run, wade, jump, fall, land, swim), exported to GLB. Playable third-person controller and camera on a temporary test ground.
