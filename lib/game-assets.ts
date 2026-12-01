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
