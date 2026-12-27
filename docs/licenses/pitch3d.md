# 3D spectator asset licences

These files belong to the 3D spectator. Walk sheets and skill badges loaded from `packages/ffb-pitch` stay under that package's licences. The 2D sound library stays under `sounds.md`.

Paths below are relative to `packages/ffb-pitch3d/assets/` unless noted.

## Original artwork (Super FUMBBL Media License)

Thierry BUGEAT (NAF `thierry_b`, Discord `De.Vines`, https://spike.bugeat.com) states that the files in this section are his own work. They do not copy the 2D client's media.

They are licensed under the Super FUMBBL Media License (`super-fumbbl-media-license.md`): Super FUMBBL may use, modify and distribute them for any purpose; third parties may do so for non-commercial purposes; credit Super FUMBBL with a link and indicate any changes. Attribution to the creator: Thierry BUGEAT.

| repo file | what it is |
| --- | --- |
| `environment/billboards/barrels.png` | pitch-side poster |
| `environment/billboards/mayhem.png` | pitch-side poster |
| `environment/billboards/dwarf.png` | pitch-side poster |
| `environment/billboards/foulbowl.png` | pitch-side poster |
| `environment/billboards/goblin.png` | pitch-side poster |
| `environment/billboards/mildew.png` | pitch-side poster |
| `environment/billboards/orcish.png` | pitch-side poster |
| `environment/billboards/warren.png` | pitch-side poster |
| `environment/billboards/undead.png` | pitch-side poster |
| `figurines/amazons.png` | roster plate sheet, 11 × 2 cells |
| `figurines/humans.png` | roster plate sheet |
| `figurines/lizardmen.png` | roster plate sheet |
| `figurines/night-goblin.png` | roster plate sheet |
| `figurines/norses.png` | roster plate sheet |
| `figurines/ogres.png` | roster plate sheet |
| `figurines/orcs.png` | roster plate sheet |
| `textures/ball.jpg` | ball surface |
| `textures/block-dice/skull.svg` | block die face, attacker down. Drawn for the 3D spectator |
| `textures/block-dice/both-down.svg` | block die face, both down. Same set, reuses the skull and the burst |
| `textures/block-dice/push.svg` | block die face, push. Same set, used on two faces of the die |
| `textures/block-dice/pow-push.svg` | block die face, defender stumbles. Same set |
| `textures/block-dice/pow.svg` | block die face, defender down. Same set |
| `textures/distracted.png` | mark shown above a distracted player. First drawn for a comic by the same author, then reused here |
| `apps/tauri/src/dev/spectate3d/sounds/block.ogg` | original recording. Played by the 3D page only, outside `assets/sounds/`, so it does not replace the 2D client's licensed block |
| `apps/tauri/src/dev/spectate3d/sounds/explode.ogg` | original recording, explosions |
| `apps/tauri/src/dev/spectate3d/sounds/blitz-thunder.ogg` | original recording, thunder at the start of a blitz |
| `apps/tauri/src/dev/spectate3d/sounds/blitz-crackle.ogg` | original recording, crackle while the blitz lightning is up |
| `environment/grass.svg` | three grass blades. Drawn by the same author for SpikeBowl / Foulbowl, then reused here |
| `environment/skydome/skydome-ground.avif` | Ground under the sky dome, tiled by `skyDome.ts`. Original texture |
| `environment/hut.glb` | cabin, node `Cabane`. Original model. One texture, `HutTextureWood`. Placed by `hutEnvironment.ts` with the same scene origin as `hut-environment.glb` |
| `apps/tauri/src/dev/spectate3d/cards/player-card.svg` | player card, adapted by the same author from SpikeBowl / Foulbowl |
| `apps/tauri/src/dev/spectate3d/cards/player-card-home.svg` | home face of the player card, same adaptation |
| `apps/tauri/src/dev/spectate3d/cards/player-card-home-back.svg` | home back of the player card, same adaptation |
| `apps/tauri/src/dev/spectate3d/cards/player-card-away.svg` | away face of the player card, same adaptation |
| `apps/tauri/src/dev/spectate3d/cards/player-card-away-back.svg` | away back of the player card, same adaptation |
| `apps/tauri/src/dev/spectate3d/skills.svg` | skills button icon, three squares. Drawn for the 3D spectator |
| `apps/tauri/src/dev/spectate3d/score-plate.svg` | score plate background. Drawn for the 3D spectator |
| `environment/trees/pine.svg` | distant pine card, placed by `windTrees.ts`. Drawn for the 3D spectator |
| `environment/trees/oak.svg` | distant round tree card, same set |
| `environment/trees/poplar.svg` | distant poplar card, same set |
| `environment/trees/broad.svg` | distant broadleaf card, same set |
| `environment/trees/twisted.svg` | distant twisted tree card, same set |
| `environment/trees/slender.svg` | distant slender tree card, same set |
| `environment/trees/fir.svg` | distant fir tree card, same set |

The boards are built in code (`environment/billboards.ts`). Only the posters are image files, and those images were drawn specially for the 3D spectator.

## Third-party, licence recorded

| repo file | source | licence | attribution required |
| --- | --- | --- | --- |
| `environment/fluffy-tree.glb` | [leoawen/fluffytree-threejs](https://github.com/leoawen/fluffytree-threejs), Leonardo Soares Gonçalves, 2025. Notice kept in `fluffy-tree.LICENSE.txt`. | MIT | yes — the MIT notice must stay with the file |
| `environment/nature-kit.glb` | Stylized Nature MegaKit, Quaternius. Trees, bushes, flowers, mushrooms, rocks. Autumn models and cliffs from the previews are not in this file. Stated in `src/environment/nature.ts` and the package ATTRIBUTION.md. | CC0 | no |
| `environment/hut-environment.glb` | Placed rocks from the same free kit: `Rock_Medium_1`, `Rock_Medium_2`, `Rock_Medium_3`, `Rock_Medium_3.001`, `RockPath_Round_Small_1`. Loaded by `hutEnvironment.ts` next to the cabin `environment/hut.glb`. | CC0 | no |
| `characters/RobotExpressive.glb` | Robot from the Three.js example [webgl_animation_skinning_morph](https://threejs.org/examples/#webgl_animation_skinning_morph), model by Tomás Laulhé. Stated in the package ATTRIBUTION.md. | CC0 | no |
| `environment/skydome/skydome-sky.jpg` | [Golden Gate Hills](https://polyhaven.com/a/golden_gate_hills), Poly Haven. Photography by Dimitrios Savva, processing by Jarod Guest. JPEG used as the sky dome. Stated in `src/environment/skyDome.ts` and the package ATTRIBUTION.md. | CC0 | no |
| `environment/ground-regular.avif` | One layer from Scisco88's standard pitch, exported at the full canvas, 5413 × 7197. That size is the 200 dpi pitch (34 mm squares, 68.75 × 91.4 cm) in [Free full standard pitch! Donated to the NAF](https://www.reddit.com/r/bloodbowl/comments/hs5k6y/free_full_standard_pitch_donated_to_the_naf/) (16 July 2020). The editable file is the standard-pitch GIMP template released in [Make Your Own Blood Bowl Field](https://www.reddit.com/r/bloodbowl/comments/pzd4w3/make_your_own_blood_bowl_field_free_templates_for/) (1 October 2021). Scisco88: edit the files however you like and share them; do not sell them. `pitchGround.ts` uses this layer in place of the SpikeBowl sevens board. Stated in `src/environment/pitchGround.ts` and the package ATTRIBUTION.md. | use, edit, share; do not sell the files | no |

## Lucide interface icons

These replace the earlier toolbar drawings. Lucide is ISC, which a MIT project may ship. The copyright notice must stay available. The stroke is white so the icon stays visible when the file is used as an image. Attribution required: yes, to the Lucide contributors. Source: [lucide.dev/icons](https://lucide.dev/icons). The licence text from [lucide.dev/license](https://lucide.dev/license) ships beside the icons as `apps/tauri/src/dev/spectate3d/lucide-icons/LICENSE`. `minimize-2` is one of the icons derived from Feather, so that file also carries Feather's MIT notice (Cole Bemis).

| repo file | Lucide icon |
| --- | --- |
| `apps/tauri/src/dev/spectate3d/lucide-icons/maximize-2.svg` | `maximize-2`, enter fullscreen |
| `apps/tauri/src/dev/spectate3d/lucide-icons/minimize-2.svg` | `minimize-2`, leave fullscreen |
| `apps/tauri/src/dev/spectate3d/lucide-icons/message-circle-more.svg` | `message-circle-more`, open the log |
| `apps/tauri/src/dev/spectate3d/lucide-icons/square-terminal.svg` | `square-terminal`, open the console |
| `apps/tauri/src/dev/spectate3d/lucide-icons/rotate-3d.svg` | `rotate-3d`, reset the camera |
| `apps/tauri/src/dev/spectate3d/lucide-icons/scan-eye.svg` | `scan-eye`, camera tracking. Replaces the drawing that was inlined in `spectate3d.html`. |
| `apps/tauri/src/dev/spectate3d/lucide-icons/grid-3x3.svg` | `grid-3x3`, tackle zones |

## Fonts

The turnover banner and the matchup screen use Graduate (`apps/tauri/public/fonts/Graduate-Regular.ttf`), the 2D client's own bundled face. Its SIL OFL 1.1 licence and credit are already in `ATTRIBUTION.md` and `OFL-Graduate.txt`. The 3D page ships no font of its own.

## Not cleared

None. Every file the 3D spectator ships is listed above with its source.

## Left out on purpose

`packages/ffb-pitch/assets/walk/` and the skill-badge images are read by the page and stay with the 2D package. `stadium-001.glb` and `environment/stadium.ts` were removed and are not in this list. `environment/pitch.ts` was removed as well. `environment/forest-house.glb` was removed. The cabin is `environment/hut.glb`. `textures/block-dice-atlas.png` was removed. The block die faces are the five files under `textures/block-dice/`. `apps/tauri/public/fonts/VarsityTeam-Bold.otf` was removed: its licence was never found, and Graduate replaces it.
