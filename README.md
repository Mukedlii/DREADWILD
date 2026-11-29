# DREADWILD — Ashes of the Forsaken

A dark-fantasy browser ARPG prototype focused on movement, combat, procedural loot, equipment, progression and rebirth.

## Stack
- Next.js 16 / React 19 / TypeScript
- Canvas-rendered isometric world
- AI-assisted item generation with a deterministic fallback loot forge

## Run locally
```bash
npm install
npm run dev
```

## Controls
- WASD / arrow keys: move
- Space or STRIKE: attack nearby enemies
- Inventory: inspect and equip drops
- Character: view attributes and rebirth progress

Copy `.env.example` to `.env.local` and add `OPENAI_API_KEY` to enable AI-generated loot. Without a key, the game uses its local procedural fallback.