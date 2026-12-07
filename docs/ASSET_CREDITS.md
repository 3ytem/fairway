# Fairway — 3D model sources and licences

## Generated with Triverse (CC BY 4.0)

These models were generated from text prompts with **Triverse** (https://triverse.ai) on a Free plan, which publishes
generations under the **Creative Commons Attribution 4.0** licence (https://creativecommons.org/licenses/by/4.0/).
Each was then changed for the game by `blender/gen_process.py`: resized, decimated to a game budget with coarser
levels of detail, and its texture replaced by a few flat painted colours per face. The raw downloads are kept out of
the repository (`_sources/triverse/`, git-ignored); the processed models are in `public/models/gen/`.

| Game model | Triverse task | Prompt (short) |
| --- | --- | --- |
| `tree_pine` | ae7f1f1e-100d-445d-82af-c313d91c2ed2 | tall stylized pine, drooping tiers, reddish trunk |
| `tree_broadleaf` | 6476941a-d4f2-42a9-8090-e5267bda9f3b | old oak-like tree, wide rounded crown |
| `tree_dead` | 87a5f564-97ed-4c7a-8557-f79495f2c83d | dead desert tree, bleached twisted trunk |
| `rock_boulder` | a5d86b08-e1de-4922-9112-2add542795df | weathered grey-blue boulder, moss on top |
| `rock_tall` | 7e927885-ed6c-4c06-815f-15f2466ce527 | flat-topped sandstone spire |
| `sea_stack` | ce037cda-d1a8-4383-ba4d-6ad37e041a48 | layered sea stack, grass cap |
| `villager_hat` | 4ea26f94-2cf3-4eca-b910-750dc432ca96 | robed villager, straw hat, wooden mask |
| `villager_veil` | 737f8cd0-fe0b-4428-afcc-c75485a0383e | robed villager, veil-hat, mask |
| `whale` | c1c2c7ed-9bdb-4158-b055-3b3cf7118fd0 | giant whale (Ysolde) |
| `turtle` | 534cdbaf-997d-4520-b81b-1247ee38d593 | colossal sea turtle (Ommoth's body) |
| `longhouse` | fb413afc-35ba-4212-893f-1be10b4e3d27 | Nordic longhouse half sunk in snow (Hoarfast) |
| `horse`, `horse_rig` | 2e6a660e-d80e-4ec0-8c17-7cc79eb96e3e | riding horse, saddle, red blanket (rigged and animated by us) |

Attribution: "3D models generated with Triverse (triverse.ai), CC BY 4.0, modified for Fairway."

## Built in Blender by our scripts

Everything else under `public/models/` (the wanderer and traveler, airship, dock, props, town, weapons, sandworm,
scorpion) is built by the scripts in `blender/`; the wanderer is rigged and painted from the user's own sculpt.
