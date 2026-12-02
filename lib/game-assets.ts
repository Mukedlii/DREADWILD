/**
 * Centralized Phaser asset manifest.
 *
 * Sprite frame geometry and state ranges are defined here so the generated
 * painted Ember Sage atlas is used by the live Phaser character.
 */
export type SpriteAnimation = {
  key: string;
  start: number;
  end: number;
  frameRate: number;
  repeat: number;
};

export type SpriteAtlas = {
  key: string;
  url: string;
  frameWidth: number;
  frameHeight: number;
  animations: SpriteAnimation[];
};

/** Legacy SVG hero sheet, retained only as a last-resort fallback. */
export const HERO_ATLAS: SpriteAtlas = {
  key: "hero-rogue",
  url: "/characters/dreadwild-rogue.svg",
  frameWidth: 128,
  frameHeight: 128,
  animations: [
    { key: "hero-idle", start: 0, end: 3, frameRate: 5, repeat: -1 },
    { key: "hero-walk", start: 4, end: 7, frameRate: 8, repeat: -1 },
    { key: "hero-run", start: 8, end: 11, frameRate: 12, repeat: -1 },
    { key: "hero-attack", start: 12, end: 15, frameRate: 15, repeat: 0 },
  ],
};

export type HeroSheet = {
  key: string;
  url: string;
  frameWidth: number;
  frameHeight: number;
  originY: number;
  scale: number;
};

/**
 * Generated transparent 4x4 WebP atlas from the 16-frame Ember Sage animation.
 * Frame rows: movement (0-7), attack (8-11), idle/recovery (12-15).
 * The same painted base character is used for Dreadwolf with a dark tint until
 * a dedicated Dreadwolf atlas is generated.
 */
export const HERO_SHEETS: Record<"sage" | "wolf", HeroSheet> = {
  sage: { key: "hero-sage", url: "/characters/ember-sage-atlas.webp", frameWidth: 48, frameHeight: 48, originY: 0.91, scale: 3.0 },
  wolf: { key: "hero-wolf", url: "/characters/ember-sage-atlas.webp", frameWidth: 48, frameHeight: 48, originY: 0.91, scale: 3.0 },
};

export const HERO_SHEET_ANIMATIONS: { name: string; start: number; end: number; frameRate: number; repeat: number }[] = [
  { name: "idle", start: 12, end: 15, frameRate: 6, repeat: -1 },
  { name: "walk", start: 0, end: 3, frameRate: 9, repeat: -1 },
  { name: "run", start: 4, end: 7, frameRate: 13, repeat: -1 },
  { name: "attack", start: 8, end: 11, frameRate: 12, repeat: 0 },
];

export const ENEMY_ATLAS: SpriteAtlas = {
  key: "enemy-sheet",
  url: "/characters/dreadwild-enemies.svg",
  frameWidth: 128,
  frameHeight: 128,
  animations: [0, 1, 2, 3].map((kind) => ({
    key: `enemy-idle-${kind}`,
    start: kind * 4,
    end: kind * 4 + 3,
    frameRate: 4 + kind,
    repeat: -1,
  })),
};

export const WORLD_ASSETS = {
  painted: { key: "ashen-world", url: "/world/ashen-marches.svg" },
  scene: { key: "ashen-scene", url: "/world/ashen-marches-scene.svg" },
} as const;
