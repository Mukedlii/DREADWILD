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

## Market, stall & arena
- **Merchant (KERESKEDŐ tab):** every item has a gold value derived from its rarity, level and stats (`itemValue`). The merchant sells potions at fixed prices and a rotating stock of level-scaled gear at full value, and buys backpack items back at 35% of their value.
- **Player stall (Red Stone-style):** list backpack items on your own stall at any price you set. While the game is open, simulated buyers arrive on a per-minute tick — the closer your price is to the item's value, the higher the sale chance. Proceeds collect as stall income you claim with one click. Stall listings and pending income are part of the character save.
- **PvP arena (ARÉNA tab):** duel AI heroes generated at your level, with their own rolled gear and skill levels. Duels are stat-based (damage / armor / HP / crit plus skill bonuses from `totals()`) with a round-by-round combat log. Wins pay gold and sometimes an item; losses carry no penalty. Win/loss record is saved. (Real-time multiplayer PvP is not included yet — the arena is its single-player foundation.)

Copy `.env.example` to `.env.local` and add `OPENAI_API_KEY` to enable AI-generated loot. Without a key, the game uses its local procedural fallback.