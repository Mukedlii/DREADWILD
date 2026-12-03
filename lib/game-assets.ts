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
 * Full-resolution transparent 4x4 WebP atlases (384x256 frames) built from the
 * painted 16-frame hero animations. Frame 0 is the standing pose, 0-3 walk,
 * 4-7 run, 8-11 attack (staff cast for the Sage, sword for the Dreadwolf).
 */
export const HERO_SHEETS: Record<"sage" | "wolf", HeroSheet> = {
  sage: { key: "hero-sage", url: "/characters/ember-sage-hd.webp", frameWidth: 384, frameHeight: 256, originY: 0.94, scale: 0.55 },
  wolf: { key: "hero-wolf", url: "/characters/dreadwolf-hd.webp", frameWidth: 384, frameHeight: 256, originY: 0.94, scale: 0.55 },
};

export const HERO_SHEET_ANIMATIONS: { name: string; start: number; end: number; frameRate: number; repeat: number }[] = [
  { name: "idle", start: 0, end: 0, frameRate: 1, repeat: -1 },
  { name: "walk", start: 0, end: 3, frameRate: 8, repeat: -1 },
  { name: "run", start: 4, end: 7, frameRate: 13, repeat: -1 },
  { name: "attack", start: 8, end: 11, frameRate: 12, repeat: 0 },
];

/**
 * Enemy atlas: 4 rows (one per enemy kind) x 4 frames, 192x128 cells, built from
 * the painted hero animations with per-kind recolouring.
 */
export const ENEMY_ATLAS: SpriteAtlas = {
  key: "enemy-sheet",
  url: "/characters/dreadwild-enemies-hd.webp",
  frameWidth: 192,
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
  painted: { key: "ashen-world", url: "/world/ashen-marches-hd.webp" },
  scene: { key: "ashen-scene", url: "/world/ashen-marches-scene.svg" },
} as const;
