# DREADWILD art-system audit

## Baseline inspected

- Default branch: `main`
- Runtime: Next.js 16 / React 19 / TypeScript 5.7 / Phaser 3.90
- Main Phaser scene: `app/game/PhaserWorld.tsx`
- Persistent character state: `localStorage` key `dreadwild-save-v1`
- Existing world textures: `ashen-marches-painted.webp` and `ashen-marches-scene.svg`
- Existing character textures: `dreadwild-rogue.svg` and `dreadwild-enemies.svg`

## Confirmed visual/technical debt

1. The player and enemy sheets are SVG files sliced as 128x128 Phaser spritesheets. They are not high-resolution painted character atlases.
2. The player has idle, walk, run and attack animation definitions. Dedicated hit and death poses are not present in the current atlas.
3. Enemies have four-frame loops per enemy kind, but no dedicated movement, attack, hit or death atlases.
4. The Ashen Marches background is a single 1664x960 image with code-drawn props layered above it. This is a useful staging layer, not a complete modular environment.
5. The scene uses a fixed 960x600 Phaser game size with FIT scaling. This preserves aspect ratio, but mobile interaction and framing still require device testing.
6. Inventory, equipment, skills, loot and character progression are implemented in React and `lib/rpg.ts`; the art migration must not change the save schema or the `dreadwild-save-v1` key.

## Changes in this branch

- Added `lib/game-assets.ts` as a typed asset manifest for character atlases, animation frame ranges and world textures.
- Updated `PhaserWorld.tsx` to load textures and create animations from that manifest rather than duplicating paths and frame ranges inside the scene.
- Existing texture paths and frame geometry are intentionally preserved in this first safe refactor. The legacy SVGs remain active until their replacement raster atlases are committed and verified; this avoids a broken game or a missing-texture regression.

## Next art migration steps

1. Add the original DREADWILD Ember Sage transparent WebP atlas (4x4; idle, walk, run, cast) and switch the player manifest to its real frame dimensions.
2. Add separate enemy atlases for Ash Brute, Rotfang, Mire Stalker and Grave Warden, each with actual movement/combat/death poses.
3. Replace the single scene background with layered terrain, architecture, props, lighting and fog assets while preserving collision and world coordinates.
4. Add Phaser visual regression checks and test desktop plus narrow mobile viewports.
5. Only after the new atlases are present and tested, remove the legacy SVG character textures.

## Verification

- `npm install --no-audit --no-fund`: passed
- `npx tsc --noEmit`: passed
- `npm run build`: passed (Next.js production build)
- Browser/device visual test: not yet performed
