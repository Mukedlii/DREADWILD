/**
 * Centralized Phaser asset manifest.
 *
 * Keep frame geometry and animation ranges beside the asset URL. This lets
 * the hand-drawn atlas replace the legacy SVG without changing combat logic.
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

/** Legacy SVG hero sheet. Only used as a fallback if the PNG sheets below are missing. */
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

/**
 * Diablo-style painted hero sheets: 4 columns x 4 rows, transparent PNG.
 * Row 1 = idle, row 2 = walk, row 3 = run, row 4 = attack.
 * originY is where the feet sit inside a frame (0..1), scale sizes the hero in the world.
 * Files go to /public/characters/.
 */
export type HeroSheet = {
  key: string;
  url: string;
  frameWidth: number;
  frameHeight: number;
  originY: number;
  scale: number;
};

export const HERO_SHEETS: Record<"sage" | "wolf", HeroSheet> = {
  sage: { key: "hero-sage", url: "/characters/hero-rogue.png", frameWidth: 272, frameHeight: 244, originY: 230 / 244, scale: 0.56 },
  wolf: { key: "hero-wolf", url: "/characters/hero-warrior.png", frameWidth: 292, frameHeight: 260, originY: 246 / 260, scale: 0.54 },
};

export const HERO_SHEET_ANIMATIONS: { name: string; start: number; end: number; frameRate: number; repeat: number }[] = [
  { name: "idle", start: 0, end: 3, frameRate: 5, repeat: -1 },
  { name: "walk", start: 4, end: 7, frameRate: 8, repeat: -1 },
  { name: "run", start: 8, end: 11, frameRate: 12, repeat: -1 },
  { name: "attack", start: 12, end: 15, frameRate: 16, repeat: 0 },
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
  painted: { key: "ashen-world", url: "/world/ashen-marches-painted.webp" },
  scene: { key: "ashen-scene", url: "/world/ashen-marches-scene.svg" },
} as const;
