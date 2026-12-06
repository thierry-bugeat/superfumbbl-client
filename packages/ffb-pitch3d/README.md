# @fumbbl40k/ffb-pitch3d

Three.js pitch renderer for the 3D spectator view. No Vue, no Tauri, no Pixi: the caller provides a `GameJson` and a host element.

```ts
const pitch = new Pitch3D();
await pitch.init(host);
pitch.present(game);
pitch.destroy();
```

Code ported from the SpikeBowl/FoulBowl UI (GPL-2.0-or-later), rewritten here in TypeScript, is published under MIT with its author's agreement.

Asset credits (Scisco88 pitch, Poly Haven sky, Quaternius kit, fluffy tree, Three.js robot, Lucide icons, original artwork) are in [`ATTRIBUTION.md`](./ATTRIBUTION.md). Every file, its source and its licence are listed in [`docs/licenses/pitch3d.md`](../../docs/licenses/pitch3d.md).
