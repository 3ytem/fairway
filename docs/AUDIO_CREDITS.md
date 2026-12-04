# Fairway — audio sources and licences

All audio in `public/audio/` was cut, looped, levelled and re-encoded by `tools/build_audio.py`
from the sources below. Raw source files are kept out of the repository (`_sources/`, git-ignored).
The edited files are game assets for Fairway and are not offered as a sound library.

## Sound effects

**Sonniss #GameAudioGDC Bundle 2026 (Part 9)** — https://gdc.sonniss.com/
Licence: Sonniss GDC Bundle Licensing Agreement v2.0 (royalty-free, commercial use in games allowed,
no attribution required; not to be resold or redistributed as sound effects; no AI training).
- Just Sound Effects — *Rocky Coast of Norway*: "Medium Waves at Pebble Beach", "Soft Waves Cliffs" → `ocean_beach`, `ocean_cliffs`
- Just Sound Effects — *Highlands of Norway*: "Small Waves sloshing onto Rock Slabs", "Meadow Pipits… Wind blowing through Grass" → `rock_lap`, `meadow`
- Epic Stock Media — *Public Spaces: Storms, Lakes, Parks*: "Summer Tennessee Lake Dock Water Ripples" → `water_lap`
- 344 Audio — *East Coast America Vol. 1*: "Forest Crickets, Birds, Connecticut" → `forest`
- 344 Audio — *Extreme Winds Vol. 1*: "Eye Of The Storm" (calm and strong sections) → `wind_soft`, `wind_strong`
- InMotionAudio — *Foley T-Shirt*, Epic Stock Media — *Fantasy Game 2* (cloth) → `cloth_*`
- 344 Audio — *Climbing Gear Foley Vol. 1* → `gear_*`
- Epic Stock Media — *Ship Repair* (crane motors) → `airship_engine`
- 344 Audio — *Dinosaurs Vol. 2*: "Large Herbivore Roar 01"; Epic Stock Media — *Humanoid Creatures Vol. 4*: "Sea Beast Creature Pain Intense Yell Long 04" (both pitched down and mixed) → `worm_roar`
- Jake Fielding — *Interior Wind, Rain and Storms*: "Interior Thunder Rumble 01" (slowed) → `worm_rumble`
- Cinematic Sound Design — *Colossal Impacts*: "Woosh Debris", "Impact Cut Sweep" → `sand_burst`; "Transition Frantic Shaker Snap" → `scorp_snap_*`
- SoundBits — *Vox Bestiae Source Elements*: "Insectoid Creature Tremble Attack Long 1" → `scorp_hiss`

**OpenGameArt.org (CC0 1.0, public domain dedication)**
- "Fantozzi's Footsteps (Grass/Sand & Stone)" by Fantozzi (from freesound.org pack 10338) → `step_sand_*`, `step_stone_*`
- "42 Snow and Gravel Footsteps", recorded by Corsica_S, extracted by Iwan Gabovitch → `step_gravel_*`
- "6 Short Water Splashes" (ezwa) → `splash_*`
- "Beach Ocean Waves", extracted from freesound.org sound 18363 by jasinski → `wavecrash_*`

**Wikimedia Commons (CC BY-SA 4.0)** — attribution required, edited versions shared under the same licence
- "Catarata Pacchacc.flac" by Yupanasimi — https://commons.wikimedia.org/wiki/File:Catarata_Pacchacc.flac → `waterfall_far`
- "Waterfall and birds sounds.wav" by Blight55 — https://commons.wikimedia.org/wiki/File:Waterfall_and_birds_sounds.wav → `waterfall_near`

## Music

Recordings by the **Musopen Symphony Orchestra**, released into the public domain by Musopen
(Wikimedia Commons: `{{PD-author|Musopen}}`); the compositions are public domain (`PD-old`).
- Felix Mendelssohn — The Hebrides (Fingal's Cave), Op. 26
- Felix Mendelssohn — Symphony No. 3 "Scottish", III. Adagio
- Johannes Brahms — Symphony No. 1, II. Andante sostenuto
- Johannes Brahms — Symphony No. 3, III. Poco allegretto
- Edvard Grieg — Peer Gynt Suite No. 1, II. The Death of Åse

## Textures (not audio, listed for completeness)
Poly Haven (CC0): aerial_beach_01, damp_beach_sand, cliff_side, rock_face_03, forrest_ground_01, ganges_river_pebbles, mossy_rock, leafy_grass, dense_sand, snow_02; wood: weathered_brown_planks, planks_brown_10, wood_planks_dirt.


## Score and magic (2026-12-04)
From the Sonniss GDC 2026 Game Audio Bundle (royalty-free, games OK, no attribution required): Epic Stock Media (Strange Game Ambient Loops 3, Elemental Mutation Whooshes and Impacts, Fantasy Game 2), Alexander Kopeikin (Emotion and Magic, 100 kHz Designed Ice), Sonic Bat (Music Boxes), Ivo Vicic (Church Bells), Jake Fielding (Cinematic Horn Braams), Cinematic Sound Design (Colossal Impacts), 344 Audio (Elemental Palette Designed Vol. 1). Built by tools/build_score.py.
