# Fairway

A 3D browser game of exploration in an enormous, old, half-forgotten world.
Built with HTML, CSS, JavaScript and Three.js (Vite). Characters and props are built in Blender from code.

**Status: stage 1 (foundations) in progress** — the traveler character and the first environment.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/ (deployed to GitHub Pages by .github/workflows/pages.yml)
```

Controls: click to begin · WASD move · mouse look · Shift run · Space jump · wheel zoom · Esc release mouse.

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
```

## Changelog

- 2026-11-28 — Project started. Traveler character modelled, rigged and animated in Blender (idle, walk, run, wade, jump, fall, land, swim), exported to GLB. Playable third-person controller and camera on a temporary test ground.
