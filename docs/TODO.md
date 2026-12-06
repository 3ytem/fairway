# Stage 1 — open feedback (from playtests, 2026-11-28)

Rule from the user: stay on the environment + character until they say it's good. Check work with screenshots.

## Latest requests (2026-12-05) — the big list (work through, check in game, keep going until it is AAA)
World is SEA + islands; ONE region is floating islands with crazy cliffs.
- [x] Staff (cane) planted in FRONT of him, not at his side
- [ ] Everything way better and stylized (global art pass): rocks/stones as stylized models, trees in the forest, sky/fog grade, the house kit
- [x] Mountains way better
- [~] Settlements by region done; Vaelhaven relaid (streets, house rows on the hills, wall ring). Still: the square's cobble texture reads dark, street ribbons faint from above, house kit + interiors themselves need a rework, a harbour quay
- [x] Parcels (packages) better
- [x] Other people, hidden creatively (silhouettes, masks, behind screens, shadows...)
- [~] UI: title lanterns, health crescent, purse line, shipwright book done; still: pass over every remaining panel (tailor, counter, spellbook, mask carver) to the same ink-on-parchment minimalism
- [x] Fingers (finger bones, grips)
- [x] Saves + difficulty selection: baby (die -> come back), normal (die -> recover your stuff manually, keep gold + gems), harder modes harsher; game very hard
- [x] Buy bigger, more spruced, diverse ships
- [x] Map WAY better and cooler; remove pins; cloud over unexplored places
- [x] Colossi: the sandworm is one; worm less buggy (falling through the floor), it must NOT rear up and look at you (you are insignificant: it just arches)
- [x] Turtle colossus with a cool name, settlements on its back
- [x] Scorpion models way better; desert = most dangerous region
- [x] Grass way more stylized; snow better; snow you push aside as you move; softer sand in some dune regions (same system)
- [~] Transport: horses and sleds done; riding the sandworm at high renown still to do
- [x] Regions and islands way bigger
- [x] Character interacts with water
- [x] Lore (docs/LORE.md) + in the debug panel
- [x] Swords way better and more realistic

## Latest requests (2026-11-30)
- [x] Map: smoother motion; over-the-shoulder medium shot (see him holding it + the land); chart unfurls large on screen; richer art
- [x] Scorpion: creepier, bigger, twitchy, the sting connects (IK lunge)
- [x] Hold: walkable along both sides; no ladder from below; nothing pokes through the hull
- [x] Wheel moved forward (not cramped); walk-to + eased camera instead of snapping into interactions
- [x] Cloaks: spring physics, grand hooded wrap-around cloak, dyes, rounder shoulders
- [x] Prow: stem scroll, gilded figurehead, bow eyes, anchor, pennant
- [x] Crouch (C / Ctrl); grass thins gradually to 110 m with more volume; stylized sand
- [ ] Ask the user for their map's format and build the importer

## Latest requests (2026-11-29, evening)
Art direction: stylized (Journey references + a painterly moody-blue reference with tall grass and light shafts).
The user liked the stylized airship; only the cabin was bad (now reworked).
- [x] Airship: cabin + door reworked, lower deck (hatch, stair, hold), deck cargo removed (props stowed in the hold / scattered as models)
- [x] Whole map deleted -> test ground with placeholder material zones and good blends (src/world/testmap.js)
- [x] In-game terrain editor (sculpt, paint, undo, save/export/import) — user will supply their own map: ASK THE FORMAT, then write an importer into the same data shape
- [x] Debug panel rebuilt to test everything
- [x] Map (M): landscape, drawn from the pack's case, free mouse pan/zoom/pins, smoother camera
- [x] Cloak clipping while climbing; cloak variants + stands in the test area
- [x] Grass less realistic (painterly)
- [ ] Rocks: no rock models exist yet; when they are made, make them stylized (flat-lit big shapes, snow on top faces)
- [ ] Sand dunes "exactly like Journey" and far mountains: do this on the user's real map
- [ ] Footprints in sand still need work (user: "terrible")
- [ ] Smoother camera transitions elsewhere (taking the wheel jumps out to 46 m)

## Environment
- [~] Water must behave like real water, not a plane (FFT ocean + shore waves + swash; restart if needed)  (first pass done 2026-11-28, awaiting feedback)
- [~] Ripples: subtle, only around the traveler; wake when wading/swimming  (first pass done 2026-11-28, awaiting feedback)
- [~] Footprints in sand must actually show  (first pass done 2026-11-28, awaiting feedback)
- [ ] Clouds: fix visual bug (halos/noise at silhouettes)
- [ ] Day/night cycle (sun, moon, stars, dynamic terrain shadows)
- [ ] Terrain needs to look better (cliffs, sand, rock detail)
- [ ] Ground cover: long grass, moss on stone, clover — no carpet grass
- [ ] Optimisation (dynamic resolution, cheap shaders, LOD)
- [ ] Sound levels per region; music a tad louder

## Character
- [~] Legs bug up and down (knee IK hinge fix 2026-11-28, awaiting feedback)
- [ ] Better idle animation
- [ ] Sprint -> stop jerks back awkwardly
- [ ] Run -> jump transition not smooth / doesn't make sense
- [ ] Arms swing back a little more
- [~] Swimming animation (treading-water idle added; stroke still to improve)
- [ ] Backpack + map tube look better
- [ ] Hair better
- [ ] Face needs work
- [ ] Scarf better, must not clip through the backpack
- [ ] Limbs clip through clothes

- [~] Rivers: smooth, banks above water, seamless mouth (2026-11-28)
- [~] Sand more realistic (fine beach sand, dune ripples, glints)
- [~] Water sfx (no more trickling)

## Presentation
- [~] Very little UI, Journey-like; let the game explain  (first pass done 2026-11-28, awaiting feedback)
- [~] Use the user's better title screen (in ~/Downloads)  (first pass done 2026-11-28, awaiting feedback)
- [ ] A fun, creative, very simple settings screen
- [x] Debug panel (F3)

## 2026-11-29 batch
- [x] Airship: no floating parts (contact check), glass windows, real rope ladder, climb-over animation, hands on the wheel
- [x] Day/night cycle with a long sunset, moon and stars; lanterns light at night
- [x] Map on M (drawn from the case, unrolled, read up close)
- [x] Mainland: Sundering Wastes (megadunes), Broken Stair (mesas, spires), Hollow Teeth (snow peaks), Drifting Isles (floating islands, vines)
- [x] Sandworms (hunt + breach), giant scorpions (chase + attack)
- [ ] Small towns / wanderer camps at the edge of the wastes (lore says they exist)
- [ ] Trees on the island (meta.trees is baked but nothing draws it yet)
- [ ] Mountain terrain detail (alpine meadow colour, scree, glacier look)
