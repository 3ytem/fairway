# Stage 1 — open feedback (from playtests, 2026-11-28)

Rule from the user: stay on the environment + character until they say it's good. Check work with screenshots.

## Latest requests (2026-11-29, after the stylized pass) — do these next
Art direction: STYLIZED and simple, exactly like Journey (user's references: golden glittering sand floor in a
pillared hall; red-orange desert with ruined pillars in warm haze; teal snowy canyon with flat-lit rocks, snow only on
the top faces, heavy fog, falling snow). Use that style for the mountains too. It should be EASIER on the GPU.
- [ ] Sand dunes "exactly like Journey": smooth broad dunes, strong orange/gold, dense grain glitter + ocean-like
      specular sheen, warm heavy haze; ripples softer than the current hard stripes
- [ ] Mountains/rock in the Journey style: big flat-shaded shapes, colour by facing + fog, snow caps only on upward faces;
      drop the photo texture array (cheaper)
- [ ] Overhaul the airship much further ("overhaul the hell out of it"), better door
- [ ] Smoother camera transitions (helm, ladder, door — ask which one if unclear)
- [ ] Map: smoother transition; he actually reaches back, takes the map off the pack and unrolls it (no popping in)
- [x] Water ripples calmer (2026-11-29)
- [x] Ladder climb rebuilt rung by rung (2026-11-29)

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
