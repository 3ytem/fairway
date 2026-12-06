# Fairway — session handover (2026-12-06, evening — read this first)

## What this session did (see README changelog 2026-12-06)
- **Generated models pipeline (Triverse MCP)**: create (text_to_model, high, 40 credits) -> export the item from
  `list_retexture_sources` (the textured final; the other items fail with 4042) -> `get_export` until ready ->
  `python3 tools/tv_fetch.py <name> <url> <sha256>` (download + verify + `tools/gen_ingest.py`) ->
  `blender/gen_process.py` (size, decimate, 3 LODs with a voxel-remeshed far level, flat paints read from the
  full-detail model, hue-keeping saturation floor + optional tint; presets in gen_ingest.py PRESETS) ->
  `public/models/gen/<name>.glb` + `gen.json`. Credits: docs/ASSET_CREDITS.md (Free plan = CC BY 4.0).
  Triverse quirks: ONE task at a time (a create while another runs fails, and that operation id is burned — use a
  fresh UUID); conversions queue behind generations, so export + download BEFORE queuing the next generation.
- In the game: `src/world/scatter.js` (trees/rocks/spires/sea stacks over the map, Drift pillars dressed, camera
  clips on trunks, near foliage stipples away), `src/world/genmodels.js` (loadGen/genInstances), settlements use
  generated buildings when present (longhouse, stilt_house, tent, dome_hut, bell_tower), people use villager_*,
  Ommoth's trees are generated, the horse is generated + rigged (`blender/gen_rig_horse.py`, clips audited with the
  keyframe-coach skill; speeds in horse_rig.json, mounts.js blends by speed).
- Walk/wade rebuilt with foot-path IK in `blender/traveler.py` (keyframe-coach audit clean).
- Night grade, cobbles seam, mountain terraces, lupines, far-object culling (main.js farCull), forest floor.
- Skills installed by the user: keyframe-coach, threejs-game-skills (10 threejs-*; don't use its AI audio).

## Generated so far (task ids in docs/ASSET_CREDITS.md)
tree_pine, tree_broadleaf, tree_dead, rock_boulder, rock_tall, sea_stack, horse (all in game); villager_hat
(task 4ea26f94, export 820ebdf5 converting), villager_veil (task 737f8cd0, generating).
Still to generate (prompts in the session; same style suffix): villager_hood, turtle (plan: keep the walkable
procedural shell, cut the model into head/neck, 4 flippers, tail by region outside the shell ellipse, each on a
pivot), scorpion (needs Scorp_* joints: split by region), longhouse, stilt_house, tent, dome_hut, bell_tower,
bed, table_set, fireplace, cupboard (interiors). ~750 credits left after the veil.

## Still weak
Town draw calls (~1000) and triangles (2-3 M with grass) are over the threejs skill budget; the oak crown is
olive; boulders lost their moss colour; Ommoth's body is still primitive; the scorpion and buildings are still
primitive until their models arrive.

---

# Fairway — session handover (2026-12-06, read this first)

## 0. Paste this into the new session to start
> Read ~/Documents/Fairway/docs/HANDOVER.md §1-§6 and carry on. First verify Triverse: call the read-only
> `list_tasks` tool with limit 1. Then fix the visuals (§3) and generate the models (§4) in the style of the
> wanderer character. No new features until what exists looks good.

## 1. Where things stand
- Game: `~/Documents/Fairway` (Three.js + Vite). Run `npx vite --port 5173` in that folder, open http://localhost:5173.
  Repo github.com/3ytem/fairway (push to main; keep it updated). Changelog: README.md (always add an entry).
- Last session (2026-12-05 night) added ~20 systems at once (see README "2026-12-05 (night)" entry and
  docs/TODO.md 2026-12-05 section): 4 km world from the user's painted map (`tools/import_map.py` ->
  `public/world/fairway.fwz`), painted map + fog of war, journeys/difficulty (`src/core/save.js`, `life.js`,
  `src/ui/title.js`), Ommoth turtle (`src/world/ommoth.js`), the Veiled NPCs (`src/world/people.js`), regional
  settlements (`src/world/settlements.js`), horses/sleds (`src/world/mounts.js`), shipwright hulls
  (`src/world/airship.js` HULLS, `src/ui/shipwright.js`), deep snow trenches, worm whale-arc, cane staff,
  fingers, wetness (`src/player/wet.js`), new parcels, scorpion/sword upgrades, Vaelhaven relaid (`src/world/town.js`).
- Hero = the Fairaway wanderer: `blender/fairaway.py` (+ `blender/fairaway_paint.py`, sculpt
  `blender/src/fairawaycharacter.glb`) -> `public/models/fairaway.glb`. It execs `blender/traveler.py` for the
  skeleton, clips, backpack and cloaks. Rebuild: `/Applications/Blender.app/Contents/MacOS/Blender -b
  --factory-startup -P blender/fairaway.py -- export` (add `render` for previews; slow).

## 2. The user's verdict (2026-12-06) — the most important thing
User sent 10 screenshots (on ~/Desktop, "Screenshot 2026-12-06 at 8.4x"): "everything looks terrible ... tell me
you think this is acceptable? because its not, this is so bad im shocked". They are right:
- primitive box/cone models: horse = stacked boxes, Mothcroft stilt houses = planks + cubes, Hoarfast
  longhouses = flat prisms, tents, sea stacks look like stacked pancakes, scorpion at night = pile of sticks;
- mountains have hard black terrace bands (terracing in `tools/import_map.py` massif(terr=...) and the
  plateau steps), the sea shows contour lines from above, snow slopes look streaky;
- night is murky brown-black with orange lantern blobs; the cloak's woven pattern aliases/flickers up close;
  the town square cobbles read dark.
Rules from now on: no new features until what exists looks good; never ship primitive-shape models as final
assets; test every visual change at NIGHT, at DUSK and CLOSE UP in the normal follow camera (not only flattering
daytime angles); report what still looks bad.

## 3. Next: fix what is not a model problem (agreed with the user)
1. Night grade: moonlit blues you can see by; lanterns smaller and less orange (`src/world/daynight.js`,
   lantern/lamp emissives, `src/core/life.js` bundle beam, people lamps).
2. Mountains: remove the terrace bands (import_map.py: massif terr=0 for the north, softer plateau steps),
   check snow streaks; rebuild with `python3 tools/import_map.py`.
3. Sea contour lines (shore waves / projected-grid ocean far from shore: `src/world/waves.js`, `ocean.js`).
4. Cloak pattern aliasing (`src/player/runes.js` woven pattern: antialias with fwidth / fade with distance).
5. Cobbles (Town_Paving material in town.js / blender/town.py `paint.cobbles`).
6. HOUSE INTERIORS: the user reminded that entering houses loads separate interior rooms (town.js INT_Y = 600,
   rooms built in blender/town.py: Int_Home, Int_Tavern, Int_Post) — so interiors can carry much more detail.
   Rebuild the room shells richly and furnish them (with generated furniture, §4).
Test tools: `node tools/{city,settlements,people,ride,meadow,fairmap,hero,cane,ommoth,parcels,interiors}.mjs`
(screenshots in tools/out/; use HOUR=21 for night where the tool supports it).

## 4. Next: models — generated by Claude with Triverse (user decided: "how about you do it, keep it in the style of the character")
Style reference: the wanderer (`blender/src/fairawaycharacter.glb`, preview `blender/preview/fair_rest_*.png`):
stylized, chunky readable shapes, clean folds. Then paint flat colours (like fairaway_paint.py), rig what moves,
place them in the game. Neutral poses for anything rigged (legs straight, tails/necks straight), no base plates.
Priority order:
1. Seen constantly: tree_pine, tree_broadleaf, tree_dead (desert), rock_1..rock_4 (one tall flat-topped),
   sea_stack (layered stone pillar, grass top), cliff_chunk.
2. Creatures: horse (standing, simple saddle, blanket, bridle), scorpion (giant desert, armoured, tail straight
   back, claws forward, legs spread), turtle for Ommoth (head/flippers out, broad fairly flat mossy shell top).
3. People (the Veiled): villager_1..4 (long robes, masks, wide straw hat / tall pointed veil-hat / deep hood /
   headcloth; same proportions as the hero), optional villager_child.
4. Buildings: house_1..4 (narrow half-timbered, ~6x8 m, clear front door, door separate if possible), tavern,
   longhouse (stone + turf roof, snow village), stilt_house (cabin on stilts + ladder), tent, dome_hut,
   bell_tower, cliff_door (framed doorway, ledge, cloth, in a cliff face).
5. Interior furniture: bed, table, chair, stool, fireplace, shelf_with_pots, cupboard, chest, rug, bench;
   bar_counter, keg, barrel, crate, lantern_hanging, candle_holder; post_counter, pigeonhole_shelf, scale_weighing.
Replace in code: mounts.js (horse), scorpion.js + blender/scorpion.py (joint names Scorp_*), ommoth.js,
people.js, settlements.js, town.js / town.py.

## 5. Triverse MCP (3D generation)
Added 2026-12-06 to the user's Claude Code user config (`claude mcp add-json --scope user triverse ...`):
http https://mcp.triverse.ai/mcp, oauth.clientId claude-code-prod-mcp, oauth.callbackPort 1456, oauth.scopes
"tasks:read assets:read assets:export inputs:write generations:create". OAuth approved via
`claude mcp login triverse` (needs an interactive terminal); `claude mcp get triverse` shows ✔ Connected.
NOT YET DONE: verify with the read-only `list_tasks` tool, limit 1 (its tools were not loaded in the old session).
If its tools are missing in the new session: `/mcp` -> triverse -> reconnect.

## 6. Leave alone
Uncommitted edits in blender/sandworm.py and src/player/ladder.js are not ours. blender/out/ is scratch.

---

# Older handover (2026-11-29) below — mostly superseded

# Fairway — session handover (2026-11-29)

> **Update (2026-11-29 evening):** much of §3–§5 below is done or superseded. The island and mainland are
> deleted; the world is now the **test ground** (`src/world/testmap.js`), editable in game (debug panel F3 →
> Terrain editor; saved in IndexedDB, export/import `.fwmap`). Terrain uses placeholder materials (no photo
> textures). The art direction is **stylized** (Journey + a painterly reference); the airship stays stylized
> (the user likes it). See `docs/TODO.md` "Latest requests" for what is open, and the README changelog for
> what changed. Before building terrain from the user's own map, ask them its format.

Everything a fresh session needs to carry on: the brief, every request so far (word for word), what
exists and where, what is broken, and what to do next.

---

## 0. Paste this into the new session to start

> We're continuing my browser game **Fairway** (Three.js + Vite, repo `~/Documents/Fairway`,
> GitHub `3ytem/fairway`, live on GitHub Pages at https://3ytem.github.io/fairway/). Read
> `docs/HANDOVER.md` first. It has my original brief, every request I've made, the current state, the
> bugs, and the next tasks (section 3). Then read `docs/TODO.md`, `docs/LORE.md` and
> `docs/AUDIO_CREDITS.md`.
>
> Work through the tasks in section 3. Check everything with real screenshots before saying it works.
> Commit and push as you go so Pages stays updated. Ask me about the things listed in section 3.1 before
> you build the new terrain.

---

## 1. The project at a glance

- **What:** a 3D browser game inspired by Journey, Shadow of the Colossus and Delivery Not Guaranteed.
  It should feel mysterious, enormous and old-world, with megalophobia at a believable scale.
- **Stack:** HTML/CSS/JS, Three.js ^0.180, Vite ^7. Assets are built by headless Blender 5.2 scripts and
  exported as GLB.
- **Run:** `cd ~/Documents/Fairway && npx vite --port 5173`, then open http://localhost:5173.
  Useful URL params: `?debug`, `?scale=0.5` (render scale), `?hour=18` (time of day), `?x=..&z=..&yaw=..` (spawn point).
- **Build/deploy:** `npm run build`. Pushing to `main` deploys through `.github/workflows/pages.yml`.
  Vite `base` is `'./'`.
- **Commit attribution:** end commit messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`,
  or the attribution line the new session's system prompt gives.
- **Controls:** click to begin, WASD, mouse, Shift run, Space jump, wheel zoom, **M** map, **F** use (ladder, wheel).
  At the helm: W/S thrust, A/D steer, Q/E vent/heat. **F3** or **`** opens the debug panel; Esc releases the mouse.

### How the user wants us to work (learned the hard way)
- **Check your own work with screenshots** (headless Chrome, see §6) before claiming anything is done.
  "did you even check it? its terrible" was a real complaint.
- Use very little UI, like Journey: let the game do the explaining. The settings card is wordless dots.
- Keep the GitHub repo and Pages updated.
- Stay on a topic until the user says it's good. Ask for feedback at milestones.
- Performance matters (it's a browser game): use LOD, instancing and cheap shaders.
- Audio must be real recordings with checked licences (no AI sounds). Music is public-domain classical
  with verified recording rights.

---

## 2. Every request so far (verbatim, in order)

### 2.1 The original brief (2026-11-28)
> Okay, we're doing a project called Fairway. Fairway is a 3D browser game that should take inspiration from Journey, Shadow of the Colossus, and Delivery Not Guaranteed. I want the game to feel mysterious, enormous, atmospheric, and beautiful, with a strong sense of exploration and discovery. The world should feel old, almost like a forgotten civilization from another time, with an old-fashioned aesthetic rather than anything modern or futuristic. The player should feel small compared to the environment, with enormous landscapes, distant mountains, vast oceans, floating islands, and things in the distance that make you curious about what lies beyond the horizon. The game will eventually contain multiple large regions, including lush overgrown forests, snowy mountains, enormous coastlines, islands, floating settlements, cloud regions, ancient civilizations, and other strange environments. We will eventually introduce enormous animals with entire cities and ecosystems built on their backs, mythical creatures, pirates, markets, airships, and delivery systems. Airships will eventually be an important way of transporting cargo between regions and settlements, but we are NOT working on any of that yet. We are building the foundations first. For this first development stage, I want you to focus entirely on creating the player character and the environment. Start by designing and creating a detailed, believable third-person traveler character using Blender through the available Blender MCP integration. The character should fit the old-world aesthetic of Fairway, with appropriate clothing, materials, proportions, and an interesting silhouette. Do not make the character look like a modern video game soldier or generic fantasy RPG character. Create a proper 3D model and use Blender MCP where appropriate to model, texture, rig, and prepare the character for the browser. The character must actually be playable, with smooth third-person movement, WASD controls, mouse camera controls, jumping, and appropriate movement animations. Make the character feel grounded in the environment, with natural acceleration, deceleration, and movement rather than stiff or robotic controls. At the same time, start building the first environmental scene. I want a realistic, beautiful ocean with convincing water movement, reflections, depth, shorelines, beaches, small islands, cliffs, mountains, and waterfalls. The ocean should feel enormous, with the horizon extending into the distance. Create believable transitions between land and water, with waves gently reaching the shore, foam, wet sand, and changing water depth near beaches. I want large volumetric cloud formations in the sky, with actual depth, movement, changing shapes, and atmospheric lighting rather than flat 2D cloud images. The clouds should feel massive and should contribute significantly to the atmosphere of the game. Include distant floating islands, enormous mountain silhouettes, waterfalls flowing down cliffs, and interesting geographical formations that make the world feel much larger than the playable area. I also want the beginnings of different environmental regions, including distant snowy areas, lush green landscapes, rocky coastlines, and floating islands. They do not all need to be fully explorable yet, but the world should give the impression that these places exist beyond the starting area. Megalophobia is an important part of the visual direction. I want the player to experience the feeling of being incredibly small in a world of enormous natural structures and landscapes. Mountains should feel gigantic, clouds should have impressive scale, waterfalls should look enormous, and distant islands should make the player wonder how far away they are. Do not make everything oversized just for the sake of it; focus on believable scale and environmental composition. I also want the environment to react to the player. For example, sand should subtly shift beneath the character's feet, footprints should appear on suitable surfaces, grass should bend when walked through, and shallow water should react when the character walks through it. These interactions should feel natural and satisfying, but must be implemented efficiently. Do not simulate every individual grain of sand or use expensive physics for every environmental object. Use lightweight shaders, textures, instancing, particle effects, and other optimized techniques where appropriate. Performance is extremely important because this is a browser game. Avoid unnecessarily expensive real-time effects, excessive polygon counts, and huge numbers of individual objects. Use level of detail, instancing, optimized materials, efficient lighting, and sensible environment loading. I want the game to look impressive without requiring an extremely powerful computer. For audio, I do not want generic AI-generated sound effects, cheap synthetic ambience, or a random AI sound library. Find and use high-quality real sound recordings from a genuinely free and appropriately licensed sound library. Start with the Sonniss GDC Game Audio Bundle at https://gdc.sonniss.com/ as a source for professional sound effects. Check the actual licensing terms before using anything, organize the selected sounds into the project, and prioritize realistic ocean waves, wind, distant environmental ambience, waterfalls, footsteps on different surfaces, and subtle environmental sounds. I want the main soundtrack to be classical music, with an orchestral, emotional, atmospheric feeling. Look for recordings of public-domain classical compositions with verified rights to the actual recordings, or use properly licensed original music. Do not use copyrighted recordings without permission. Music should complement the world rather than constantly overwhelm it. I want the audio and environment to work together, with music and ambient sounds creating a feeling similar to exploring an enormous, mysterious world in Journey. The entire game must be made for the browser using HTML, CSS, JavaScript, and Three.js. This is NOT a Unity or Unreal project. Use Vite if needed for the development environment, and make sure the game can actually be launched and played in a desktop browser. You have access to Blender MCP, so use it where it makes sense for creating actual 3D assets rather than relying entirely on primitive shapes. Keep the project organized and make sure Blender assets can be exported into formats suitable for Three.js. Do not create any creatures, giant animals, ruins, ancient temples, pirates, airships, markets, cargo systems, or delivery missions yet. Those are future features. Right now, I only want the character and the environment to be excellent. Do not rush through the work by creating a basic terrain with a blue plane for water and a few cubes for mountains. I want actual attention to materials, lighting, water, clouds, terrain, scale, and visual composition. Build the first playable environment as a cohesive place rather than a collection of disconnected demonstrations. Once the character and initial environment are implemented, make sure everything works together, test the movement and camera, check performance, and fix obvious visual or technical problems. Do not automatically move on to the next development stage or start implementing future features. When this first stage is finished, stop, show me what has been completed, explain what is working and what still needs improvement, and ask me what direction I want to take next. Wait for my approval before continuing development.

*(The user later widened the scope themselves: they asked for the airship, then creatures, the mainland, day/night and the map.)*

### 2.2 Everything since (verbatim)
1. "can you run it"
2. "oh also were gonna put this on github pages so make sure your updating and making a guthub repo"
3. "I downloaded the sound library zip you should have it now" / "okay its downloading its gonna take a while"
4. "I cant hear anything, this is terrible, I sorta like the main model, the face should be covered by the scarf only th eyes, hands need to be better, make it look wayyyyyy better, better sand dunes, water physics, and really work on the animations and make the less awkward and more reactive"
5. "also right now momentum doesnt really show in the animations, make it so they flow into each other and react to the last one, so if you sprint jump your catching your footing etc and going back to it, also when you update it i refreesh and dont see the update"
6. "mak ethe water physics wayyy better, make the waves wash up with that white bubly stuff etc, also sfx need a little more work on volume levels dpeending on the reigion, stop moving on until i say its good, we will work on enviorment until its good"
7. "with the character it needs work, shoulder point out, the head and face is ass, also animations need lots of work, sometime sthey bug out and are not smooth, also with the backpack you can see through it sometimes, and the map should look better"
8. "okay wait this is terrible, optomize it, theres a black bar across the screen, the water is really buggy"
9. "[Image #2 → docs/reference/bug_black_bar_water.png], thats really annying and the terrain is terrible, you needa work on the water a lot, its very bad, and teh grass is terrible"
10. "foot placement is the sand doesnt work, so fix that, swimming is terrible the animation and the ripples are eveyrwhere and looks bad, make sure your checking your work, really optomize it and maybe remove the grass for like moss or clovers, and long grass, but make it very optomized while looking very good"
11. "there should be VERY little UI only when completly necisary, like jouney, but fixes we need, the water, swimming animations, clouds have a visual bug, day/night cycle, grass, optomization, make a fun little setting be creative like with very simplistic, let the game do all the explaining, also i have a better title screen somewhere in my downloads, the legs keep bugging going up and down, the water physics should not be a plane, make them work like real water, even if that means removing it and starting over, also there should be a better idle animation, terrain needs to be better, grass should be long grass or moss on stone etc you get the idea, also when you sprint and stop he jecks back awkwardly, also the running to jumping animation transition isnt very smooth and doesn;t make sense, also the arms could go back a little more, also the backpack and map need to be better, also music needs to be lounder, just a tad, his hair needs ot be better, his limbs clip through his clothes, also his face needs work, his scarf isnt that good and sometimes clips through his backpack"
12. "redo teh water, its randeom planes, you cant see it at certain angles, its so bad im amazed, just redo it and make it so its not some random planes and acuall water wither optomized points, work on that and ask for feedback before continuing"
13. "okay so it feels fine, but the rivers are not visable, also why does it move when you jump, also for the shores make it so its goes up and foams white etc and looks realistic, also the sand doesnt work, make it so the feet placement matches with where your standing and acually work, and maybe less also add an idle swimming animation,"
14. "the sfx for the water sounds like hes pissing himself, also the rivers have sharp downwards and are not realistic, also add a debug panel so i can test things"
15. "yea the rivers are clipping and go in different directions, also the connection to the main ocean isnt seamless, also make the sand more realistic"
16. "we started one an airship, here is reference keep working on it [Image #3 → docs/reference/airship_reference.png], it should be an airship,"
17. "okay so the airship is something someone pilots, also did you even check it? its terrible, also make berrels and creates seperate models to reuse, make it wayy better and acually pilotable"
18. "FOR THE LOVE OF GOD THE FOOTSTEPS DO NOT MATCH UP TO THE FEET AND THE WATER IS SO ASS"
19. "renive the ight window, find a better wood texture, fix the door and make it better with the camera, and make it so that you use w and s for thrust and q and e for hot air to go up and down"
20. "okay so the ship is terrible, make the models separate, the propeller at the back is flying off and shoots in random direfctions, the pivot point for the dooris in the middle, the steering wheel doesnt have the place to put your hands wtvr its called, also just make the water fucking work dawg, the ocean raises up and bugs up the flowing river, and the waterfall goes upward, also the airship has disconnected parts, so make the model seperate so you can see the lanterns swinging, also add a little area to walk on and off"
21. "also why is the water red"
22. "theres a lot of floating parts, also why are windows glowing, also the latter is rotated the wrong way where he gets up, make the latter more detailed, and dont just cut to him being on the airship transition animation, make the character hold onto the wheel and move it foreward, also work on the map, make it so when you press m he picks the map off his back and opens it, and it zooms into it, make it fantesy and looks like medieval fantesy maps, also work on terrain, add a snowy reigon, sand dunes, monutains, floating islands, really fantesy, with vines etc, and in the sand dunes add giant sand worms, and the reason there is only wanerers and small towns in the sand dunes instead of cities is because of how hostile it is, there are also human sized scorpians, the sand worms should be jaw dropping and terrifying, really put that sense of megalophobia, also add that day night cycle, and make the sunset really cool, the sand worms and scorpians are the first giant creature, and the lore is just so you know, instead of the animals getting smaller back in the day something happened and they got bigger like wayyy bigger"
23. "[Image #4 → docs/reference/sandworm_reference.png] use this as reference for sand worms"
24. **(latest, the one to act on now)** "okay so there is a lot of rendering bugs, also add to the debug panel so i can test things, the storms and floating island have lots of bugs, the water too, completly remove the water, every little bit, and then rework it so its physics based, and not some shitty plane, it looks so bad, also rework the sand worms, and make it more of a sand dune because the flat teaxture isnt comvincing to a desert, also trees need work, just keep working, also for the map, its okay, right now get rid of the whole terrain because im gonna make my own map and you can make the terrain based on the map, but make it so i can test stuff, also make it so the sand worms acually move sand, try and render it so its not buggy but still works very well, also work on footprints more its terrible, also grass work on that, ACUALLY, i heard they are soft launching opus 5.6 so i wanna restart my terminal based so put the prompt and everything in a readme, what i asked, bugs etc and ill restart the session"

---

## 3. NEXT TASKS (from request 24)

### 3.1 Ask the user first
- **Their map:** what format will it be? A painted heightmap PNG (greyscale = height)? A colour region map
  (sand / grass / rock / snow / water)? Both? What size and scale (metres per pixel), and where does it go
  (`~/Downloads`?). The new terrain is to be **built from their map**, so the importer depends on this.
- **"Rendering bugs":** which ones? Ask for screenshots. None were named, except the storms (most likely
  the volumetric clouds, `src/render/clouds.js`), the floating islands, and the water.
- **What "physics based" water should mean here:** a height-field / shallow-water simulation (GPU
  ping-pong) near the player that interacts and flows, plus a cheaper far ocean? It must not read as "a plane".

### 3.2 The tasks
1. **Remove all the water, every bit** (inventory in §5.1), then **rebuild it physics-based**. The user hates
   the current look ("some shitty plane"). Plan: a GPU shallow-water / wave-equation height field
   (ping-pong render targets) for the area around the player that responds to bodies, flows over the
   terrain and pours off edges. Rivers and waterfalls come from the same simulation where possible. The far
   ocean is still a displaced surface, but it must match the sim seamlessly. Prove it with screenshots from
   many angles: shallows, swimming, rivers, river mouths and waterfalls.
2. **Remove the whole terrain** (inventory in §5.2). Replace it with a **test ground** the user can test on,
   then an **importer that builds terrain from the user's map** once they provide it. Keep it testable: a
   debug panel button to reload the map, and teleports.
3. **Debug panel (F3):** add much more, so the user can test things. For example:
   - spawn/teleport to any point (click on the map),
   - worm controls: summon, force a breach on me, breach beside me, pause, show path,
   - scorpion spawner and AI toggle,
   - day/night (exists), clouds/storm parameters, floating-island toggles,
   - wireframe / normals / overdraw views, an FPS graph, and per-system draw-call counts,
   - a reload-assets button.
4. **Storms (clouds) and floating islands:** fix their rendering bugs. Ask the user what they saw.
   Floating islands: `src/world/floating.js` is a quick first pass. It has flat-shaded low-poly trees, no
   textures on the tops, vines as billboards, and waterfalls that use the old fall shader.
5. **Desert:** make it read as real dunes, not a flat texture. Sharp crests, a lit windward face against a
   shaded slip face, ripple normals and sand colour variation. The terrain shader's sand is currently one
   beach texture with a tint.
6. **Sandworms:** rework them, and make them **actually move sand**. Today the terrain only gets a
   vertex-shader "mound" (`uMound`) and particles. Needed: a deformation height field (a world-locked
   render target like the footprints) that the worm writes into, so it ploughs trenches, heaves sand up
   where it breaches, leaves a crater that slowly fills, and the player can stand in it (the CPU must read
   it too, or keep a CPU copy). Keep it from looking buggy. The head model lives in `blender/sandworm.py`;
   the reference image is in `docs/reference/sandworm_reference.png`.
7. **Trees:** need work. The island has `meta.trees` baked by `gen.js` but **nothing draws trees**. Only the
   floating islands have simple ones. Build proper instanced trees with LOD, likely in Blender.
8. **Footprints:** "terrible". The current system is `src/world/interact.js`: a 64 m world-locked RGBA8
   prints texture, stamped on the clip's foot-plant events from `character.js` `detectFootsteps`.
   Rework the look (depth, displaced rim, wet/dry sand) and placement.
9. **Grass:** rework it. The current ground cover is `src/world/flora.js` (CPU-picked instanced tufts and
   clover). `src/world/grass.js` is an older GPU grass that is **unused** (dead code).
10. "Just keep working." The open items in `docs/TODO.md` still stand: character face, hair, scarf and
    clipping, idle, run-to-jump, and so on.

---

## 4. What exists now (state at commit `5db6514`)

| Area | Files | Notes |
|---|---|---|
| Boot, loop, modes | `src/main.js` | Renderer, HDR post, world load. Modes: walk / climb / pilot. Interactions on F. Map on M. Worm swallow fade, scorpion hit flash. `window.__fw` debug handle. |
| UI | `src/ui.js`, `index.html`, `src/style.css` | Logo title, wordless pause card (music/world/detail dots in localStorage `fairway.settings.v1`), whispers, F prompt glyph. |
| Debug panel | `src/debug.js` | F3. Stats, teleports (island + mainland), system toggles, sliders (wave height, time scale, fog, render scale, time of day, day speed), fly mode, airship buttons. |
| Character | `blender/traveler.py` → `public/models/traveler.glb`; `src/player/character.js` | Clips: idle, walk, run, wade, jump, fall, land, swim, swim_idle, climb, **climb_top**, jump_run, land_run, run_stop. Layered blending, lean springs, head look, two-bone **foot IK** and **arm IK** (`handIK`, `solveArm`), spring bones, phase-based footsteps. `ctx.force` + `ctx.forceTime` scrub a clip. |
| Controller / camera | `src/player/controller.js`, `src/player/camera.js` | Accel/pivot, stumble, swim hysteresis. Camera: orbit, `override` (helm), `manual` (map view blend), `quake` (worm), `collideHook`. |
| Data | `src/world/data.js` | Island map + **mainland map** (`D.main`), `D.uniforms` shared by every land shader, `riverField`. CPU `h/m/b/sd/river` delegate between the maps. |
| Island gen | `src/world/gen.js`, `tools/bake_world.mjs` → `public/world/*.fwz` | 3200 m, 2048² heights. Streams, pool, waterfalls, shore SDF, bakes. |
| Mainland gen | `src/world/gen2.js`, `tools/bake_main.mjs` → `public/world/main/*` | 8192 m centred at (0, −6600). Dunes, mesas/spires, mountains; `wormGrounds`, `nests`, `floaters`. |
| Terrain | `src/world/terrain.js`, `src/world/waves.js` (`TERRAIN_SAMPLE_GLSL`) | GPU clipmap, 7 levels (~4 km), texture array (Poly Haven layers + snow_02), worm mound displacement. |
| Far lands | `src/world/far.js` | Polar mesh to 52 km. Draws both maps from afar and discards within `CLIP_R` = 3900 m of the camera. |
| Water | `ocean.js`, `fft.js`, `waves.js`, `waterfall.js`, `src/render/reflect.js`, the refraction pass in `post.js` | **To be removed** (§5.1). |
| Sky | `src/world/atmosphere.js`, `src/world/daynight.js`, `src/render/clouds.js` | Shared `ATM_GLSL` (skyColor, applyAtmos, bakeSh, dayLight). Day/night drives sun/moon key light, sky keys, exposure, env map (one reused PMREM). Stars and moon in the dome. |
| Ground cover | `src/world/flora.js` | Instanced tufts and clover; thin in the deep desert. |
| Interaction | `src/world/interact.js` | Footprint RT (64 m / 2048) and ripple wave sim (48 m / 256). |
| Airship | `blender/airship.py` → `public/models/airship/{body,door,wheel,propeller,lantern}.glb` + `parts.json`; `src/world/airship.js` | Separate moving parts on pivots, rope ladder with climb-over, rail gates, homing to its berth, lantern pendulums, smoke. Floating-part checker: `airship.py -- floatcheck <script>`. |
| Dock | `blender/dock.py` → `public/models/dock.glb` | Stairs scaled to the ground, gangplank slides out when berthed. |
| Props | `blender/props.py` → `public/models/props.glb` | Barrel, keg, crates, sack, rope coil, bucket, chest. Reuse these. |
| Floating isles | `src/world/floating.js` | Procedural meshes, trees, vine billboards, falls. Walkable tops via `heightAt`. |
| Sandworm | `blender/sandworm.py` → `public/models/sandworm_head.glb`; `src/world/worm.js` | GPU tube body along a 1 m trail texture. Cruise, hunt, breach, sand particles, mound, quake, roar. |
| Scorpions | `blender/scorpion.py` → `public/models/scorpion.glb`; `src/world/scorpion.js` | Rigid joint hierarchy, procedural gait. Wander, notice, chase, claw/sting knockback. |
| Map (M) | `src/ui/mapArt.js` (painted from world data), `src/ui/mapScroll.js` (draw, unroll, read sequence) | The user said "its okay". It must be repainted from the new terrain. |
| Audio | `src/audio/audio.js`, `src/audio/ambience.js`; `tools/build_audio.py`, `tools/build_creatures.py` | Region beds, one-shots, music director. Sources in `_sources/` (gitignored). Credits in `docs/AUDIO_CREDITS.md`. |
| Dead code | `src/world/sandbox.js`, `src/world/grass.js` | Not imported anywhere. Delete or reuse. |

---

## 5. Removal checklists

### 5.1 "Completely remove the water, every little bit"
Everything that is water or exists because of it:
- `src/world/ocean.js`, `src/world/fft.js`, `src/render/reflect.js`. In `src/world/waves.js`: `SWELL`, `SHORE`,
  `seaHeight`, `WAVES_GLSL` (shoreWave, swash, runup). **Move `TERRAIN_SAMPLE_GLSL` out first;** every land
  shader imports it from here.
- `src/world/waterfall.js` (falls, mist, fresh-water rivers and pool). In `world.js`: the falls loop, the
  `fresh` mesh, the mesa giant fall, `waterScene`, `swellAt`/probes, `waterSurface`, `freshWater`, `isSea`,
  `seaLevel`, `setWaveScale`.
- `src/render/post.js`: the `waterScene` refraction pass (opaque copy, `uScene`/`uRes`).
- `src/world/data.js`: `riverField`, `riverK`/`riverSea` (GLSL helpers in waves.js), the shore SDF (`shore.fwz`) if nothing else needs it.
- `src/world/terrain.js`: wet sand, run-up line, left foam, caustics, the `riverK` damping and `WAVES_GLSL` use.
- `src/world/interact.js`: the ripple simulation (`splash()`); footprints stay.
- Player: swim/wade logic in `controller.js`, camera water floor in `camera.js`. Swim clips can stay in the GLB but stop being driven.
- Audio: sea beds (`ocean_beach`, `ocean_cliffs`, `rock_lap`, `water_lap`), `wavecrash`, `splash`, `wade`, `swimStroke`, waterfall beds, and their mix in `ambience.js`.
- Debug: the Sea / Rivers / Waterfalls toggles and the wave-height slider. In `world.js`: `noReflect`.
- Elsewhere: `airship.js` `groundUnder` sea clamp; the floating-island waterfalls; the sea band in `skyColor`; the map art's sea ripple lines (repaint later); `far.js` "the sea covers it" discard.
- Generators: `gen.js` streams/pool/waterfalls/sandbar and `gen2.js` seabed shaping. Both are going anyway with the terrain.

### 5.2 "Get rid of the whole terrain" (the user will make their own map)
- `src/world/gen.js`, `src/world/gen2.js`, `tools/bake_world.mjs`, `tools/bake_main.mjs`, `tools/preview_island.mjs`, and `public/world/**`.
- **Keep the renderer machinery and feed it new data:** the clipmap (`terrain.js`), `data.js` (`WorldData`, `D.uniforms`),
  `TERRAIN_SAMPLE_GLSL`, `far.js`. Write a new importer: user map → height/mask/bake textures (bake shadow + AO can be computed in the browser or by a node tool).
- Things positioned on the old terrain that must be re-placed: spawn (`meta.spawn`), airship berth `moor` (−175, 292) and the dock,
  `wormGrounds` / `nests` / `floaters` (main.json), debug teleports, map art labels and coordinates (`mapArt.js` `MAP_BOUNDS`),
  ambience region tests, and `flora.js` mask use.
- Make a **flat or simple procedural test ground** available immediately, so creatures, the airship and the character can be tested before the map arrives.

---

## 6. Testing recipe (headless; how every screenshot so far was made)
- The dev server must be running: `npx vite --port 5173 --strictPort`.
- Scripts in `tools/` use `puppeteer-core` with Chrome at `/Applications/Google Chrome.app/...` and `--use-angle=metal`.
  They wait for `#status` to read "Click", hide `#overlay`, and drive the game through `window.__fw`
  (`ctl`, `cam`, `world`, `hero`, `dayNight`, `mode()`, `mapCanvas()`, `dbg`).
- Handy ones:
  - `angles.mjs`: water from 8 angles.
  - `water2.mjs`: rivers and falls.
  - `dock.mjs`: board via the dock, fly, return.
  - `climb.mjs`: ladder climb-over and hands on the wheel.
  - `fly.mjs`: ladder flight.
  - `look.mjs '[["ship",x,y,z,yaw,pitch,dist,walker]]'`: camera-only views.
  - `main_look.mjs`: mainland views.
  - `worm.mjs [hour] [cine]`: breach.
  - `scorp.mjs`: chase.
  - `map.mjs [hour]`: map sequence and the art PNG.
  - `day.mjs`: times of day.
  - `dbg_eval.mjs "<js>"`: evaluate in the page.
  - `perf2.mjs`: fps with systems toggled.
- Output goes to `tools/out/`. Stitch grids with PIL and look at them.
- **Performance numbers are unreliable** while the user's Roblox player pegs the CPU (it did for days:
  load average 12–18, headless 1–3 fps). Ask the user for real FPS in their browser.

## 7. Gotchas worth knowing
- **Blender headless:** `/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/<script>.py -- export render`.
  The Blender MCP was not connected in this session.
- **Axes:** Blender (x, y, z) → three (x, z, −y). A Blender rotation about Y by θ is a three rotation about Z by −θ.
- **Bone names:** three strips the dots (`foot.L` → `footL`). Use `character.bone()`.
- **Vite and `.gz`:** Vite serves `.gz` files with Content-Encoding, so baked data uses the `.fwz` extension plus a gzip magic check.
- **Audio tools:** ffmpeg is broken on this machine (missing x265 dylib). Use `afconvert` for audio and PIL for images.
- **GLSL template literals:** `${x}.0` breaks for non-integers. Use `x.toFixed(2)`.
- **Shared materials:** `patchMaterial(mat, bake, half, { key, aoStrength, noBake })` adds aerial perspective and baked shade to any built-in material.
- **Small parts:** airship part GLBs export without images and borrow the body's materials by name.
- **Shore SDF:** the shore signed-distance field is int16 /10 (so ±3276 m).
- **Git:** pushes sometimes need `http.postBuffer` raised and retries (HTTP 408).

## 8. Licences (checked)
- **Sonniss GDC 2026 bundle:** royalty-free, games OK, no attribution needed, no reselling or redistributing the raw sounds, no AI training. Raw WAVs stay out of git (`_sources/`).
- **Poly Haven:** CC0 (terrain layers, snow_02, the three wood sets).
- **Wikimedia Commons waterfall recordings:** CC BY-SA 4.0. Attribution is required (`docs/AUDIO_CREDITS.md`).
- **OpenGameArt:** CC0 for the footsteps, splashes and waves.
- **Music:** Musopen Symphony recordings on Commons (public-domain recordings of public-domain works).
