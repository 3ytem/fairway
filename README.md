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

Controls: click to begin · WASD move · mouse look · Shift run · Space jump · wheel zoom · M map (drag pan, wheel zoom, click pin) · F use (ladder, wheel) · at the helm: W/S thrust, A/D steer, Q/E vent / heat · F3 debug · Esc release mouse.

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
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/sandworm2.py -- export render # sandworm head (sandworm.py is the old lamprey head)
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/scorpion.py -- export render  # giant scorpion
python3 tools/build_creatures.py   # creature sounds
```

## Changelog

- 2026-11-30 (later) — **Sandworm rebuilt** after the reference (`blender/sandworm2.py`): a hulking ringed skull with deep concentric ridges, a vast maw of an upper and a lower jaw each with a thick lip and two rows of great curved fangs, ribbed flesh inside, and a dark ribbed throat lined with rings of teeth; the body has deeper ridges. **Breach reworked**: it bursts out close by, rears up and *looms* over you with its jaws thrown open, swaying and tilted down at you, roars, then arcs over and strikes past you (or, sometimes, straight down onto you) and dives. Test: `node tools/worm2.mjs`.
- 2026-11-30 (later) — **Airship flight**: she keeps her way and height when you leave the wheel and walk the deck (she only noses into her berth if you leave her near it with the way off). Lift is no longer by thought: the envelope has heat; the **burner lever** (to port, left hand; E burns, Q opens the vent) heats it or lets it out, and she rises or sinks with that heat and her own inertia, settling back toward a hover. A **throttle lever** to starboard (right hand; W/S). The helmsman's hand leaves the wheel to work each lever. Test: `node tools/fly2.mjs`.
- 2026-11-30 (later) — Map: back to reading the chart in his hands from his own eyes, but held further out with a wider view, so his arms and hands holding it and the land around stay in sight (only his head is hidden while you read). The wheel zooms smoothly toward wherever the mouse points; drag pans; click pins. More natural motion: he twists and looks back over his shoulder to reach the case, then looks down at the chart.
- 2026-11-30 — **Sand**: the sand material has its own stylized look on the test grounds (toggle in the debug panel → Materials): warm gold drifting between tones, soft wind ripples that flatten inside prints, a broad sheen on the sunward slopes and dense glitter crowding toward the sun's reflection.
- 2026-11-30 — **Scorpions**: creepier (near-black glossy chitin, spines and bristles, red eye clusters, big serrated claws, a bead of glowing venom), about twice as big, coming in twitchy dashes; the sting is a lunge with the tail bent by IK onto your chest, and it only hits if the tip gets there. **Airship prow**: a curling stem post with an iron cutwater, a great gilded diving-bird figurehead, painted eyes on the bows, an anchor at the cathead, iron bands on the bowsprit and a red pennant. Test: `node tools/scorp.mjs`.
- 2026-11-30 — Cloaks: spring physics (a chain down the back and a panel at each side, swinging with movement and wind, kept out of the legs, behind the body and out of the ladder); a new **grand cloak** that wraps all the way round with a hood lying on the back; rounder shoulders on every cloak; **dyes** (crimson, ember, ochre, forest, teal, indigo, plum, ash, midnight, snow) from the dye pots by the cloak stands (F) or the debug panel, remembered per cloak. **Crouch** (hold C or Ctrl). **Grass** reaches 110 m and thins gradually instead of stopping at an edge.
- 2026-11-30 — Map reworked again: smoother overlapping motion (draw, swing round on one curve, second hand, open, raise); the view is a medium shot over his shoulder so you see him holding it and the land around, while the chart's face unfurls large on screen between two rods (pan, zoom, pins on it). Chart art: watercolour washes by ground, graticule, corner ornaments. Airship: the wheel moved forward (room at the helm), the hold's passages kept clear (walk its whole length), bulkheads cut to the hull (nothing pokes through), flush portholes, no ladder prompt from inside the hold. Interactions no longer snap: he walks to the helm or the ladder top and turns first; the camera eases out to the ship and back; trying on a cloak has a dip.
- 2026-11-29 (later) — **Painterly grass**: an even meadow of taller, softer blades, dark blue-green at the base into lighter tips with broad golden drifts, waving in gust bands that lighten as they bend, soft wrapped light with glowing tips against the sun. Test: `node tools/grass.mjs`.
- 2026-11-29 (later) — **Cloaks**: the coat's front panels hang from their own bones (`skirt_F.L/R`) that follow the knees over the cloth instead of through it and are pushed back out of obstacles (the ladder and hull while climbing), so the coat no longer clips through the ladder. Cloak variants on the same skeleton: the capelet, a long red traveller's cloak with a woven gold hem, an ochre mantle, or none; try them on at the cloak stands in the test grounds (walk up, F) or from the debug panel. Test: `node tools/cloaks.mjs`.
- 2026-11-29 (later) — **The map (M) reworked**: a landscape chart the shape of the screen. He reaches back to the leather case on the pack, draws the rolled chart out of it, swings it round upright in the right hand, takes the edge stick in the left and pulls it open sideways, then raises it; the camera arcs over the hat into the reading view (eased, no pop). While reading the mouse is free: drag to pan, wheel to zoom toward the cursor, click to stick a pin in, right-click a pin to pull it out (pins are saved). M, Escape or walking off rolls it up and puts it back in the case. Test: `node tools/map.mjs`.
- 2026-11-29 (later) — **The map is gone; a test ground replaces it** (`src/world/testmap.js`, generated in the browser, no downloads): a 1 km square of land in the sea with a plaza, dirt paths, six material swatches (sand, grass, dirt, forest floor, rock, snow) blending into each other, slope ramps from 10° to 50°, a mountain with rock faces and a snowy top, a dune field for the worm and scorpions, a pond, a long beach, a props yard and the airship's berth. Terrain uses **placeholder materials** (flat colour, 1 m / 4 m grid, checker) with noisy height-blended edges instead of photo textures. **Terrain editor** in the debug panel: raise, lower, smooth, flatten, noise and paint any material, with brush size/strength, undo, autosave in the browser, export/import `.fwmap`, reset. Debug panel rebuilt in sections (stats + fps graph, teleports, editor, materials, creatures, airship, character, world, render, props). Props are scattered as separate models. Deleted: the island and mainland generators and data, far lands, floating isles, the photo terrain textures.
- 2026-11-29 (later) — Airship: new cabin (warm lapped boards on a dark timber frame, cambered planked roof with overhang, dark window frames) and a new door (boards on a Z-brace, strap hinges, round porthole, ring pull). A **lower deck**: a hatch in the foredeck with rails and a steep stair down to the hold (plank floor, lining and ribs, bulkheads, posts, portholes, two lanterns and a warm lamp glow); you can walk down, the camera follows you in. The deck cargo is gone; the props are stowed in the hold. Test: `node tools/hold.mjs`.
- 2026-11-29 (later) — Stylized sand: dry and wet sand no longer use photo textures; clean warm colour (orange in the wastes, pale gold on the island) with soft washes and rosier slip faces, procedural wind ripples (gentle windward slope, sharp crest, meandering, two scales, gone on slip faces and inside prints), a Journey-like warm rim sheen and finer glitter. Dunes keep their sand up their steepest faces (no more rock bands). Prints are soft cool hollows with a lit rim. Every step on dry sand kicks a little spray of grains and dust (`src/world/sandkick.js`). Calmer water around the traveler (ripples damped, no speckled foam). Tests: `node tools/dunes.mjs`, `node tools/trail.mjs [dunes|island]`, `node tools/wade.mjs`.
- 2026-11-29 (later) — Art direction is **stylized, like Journey** (not photoreal). Airship, landing stage and props repainted: no photo textures, noise, normal or roughness maps; clean painted planks (flat tone per board, soft seams), cream canvas panels, slate iron, brass, a red painted trim. Shared painter: `blender/paint.py`. New hexagonal lanterns (peaked roof, finial and ring, frame posts, wire guards, see-through amber glass, a candle whose flame lights and flickers at night). Cabin windows with painted frames, sills, four panes and see-through tinted glass.
- 2026-11-29 (later) — Rope ladder climb rebuilt (`src/player/ladder.js`): the traveler walks to the foot of the ladder, reaches up rung by rung, steps onto the first rung and pulls up; hands close round the real rungs (then the hook and grab irons at the top) and feet stand on them with IK, one rung per step, opposite hand and foot together, hips swaying over the planted foot; soft knock on each rung; the climb-over and climbing down use the same motion. Test: `node tools/ladder.mjs [side|prof|close|hands] [timescale] [up|down]`, `node tools/ladder_err.mjs` (IK error per limb).
- 2026-11-29 — Airship rebuilt as separate models (door, wheel, propeller, lanterns), landing stage, real rope ladder with a climb-over, hands on the wheel. Day/night cycle. The map (M). The mainland across the Narrows: the Sundering Wastes with sandworms and giant scorpions, the Broken Stair, the Hollow Teeth, the Drifting Isles. River mouths, red water and the uphill waterfall fixed. Lore notes in docs/LORE.md.
- 2026-11-28 — Project started. Traveler character modelled, rigged and animated in Blender (idle, walk, run, wade, jump, fall, land, swim), exported to GLB. Playable third-person controller and camera on a temporary test ground.
