import { NextResponse } from "next/server";

const rarities = ["Common", "Magic", "Rare", "Epic", "Legendary", "Mythic"] as const;
const slots = ["Weapon", "Armor", "Ring", "Amulet"] as const;

export async function POST(request: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return NextResponse.json({ available: false, reason: "AI loot is not configured" }, { status: 503 });

  try {
    const body = await request.json();
    const level = Math.max(1, Math.min(100, Number(body.level) || 1));
    const monster = String(body.monster || "Fallen creature").slice(0, 60);
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
        input: [
          { role: "system", content: "You are the loot-forge of DREADWILD, a dark fantasy action RPG. Create one original, evocative item. Keep power balanced for the given level. Rarity should usually be Common or Magic; Legendary and Mythic must be very rare. Return only schema-valid data." },
          { role: "user", content: `Create a drop from ${monster} for player level ${level}. Choose a rarity and slot. Stats are small positive integers appropriate to level. Give 1 stat for Common, 1-2 Magic, 2 Rare, 2-3 Epic, 3 Legendary, 3-4 Mythic. Flavor text under 16 words.` }
        ],
        text: {
          format: {
            type: "json_schema",
            name: "dreadwild_loot",
            strict: true,
            schema: {
              type: "object",
              additionalProperties: false,
              properties: {
                name: { type: "string" },
                rarity: { type: "string", enum: rarities },
                slot: { type: "string", enum: slots },
                stats: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    attack: { type: "integer" }, defense: { type: "integer" },
                    vitality: { type: "integer" }, strength: { type: "integer" }, crit: { type: "integer" }
                  },
                  required: ["attack", "defense", "vitality", "strength", "crit"]
                },
                flavor: { type: "string" }
              },
              required: ["name", "rarity", "slot", "stats", "flavor"]
            }
          }
        }
      })
    });
    if (!response.ok) return NextResponse.json({ available: false, reason: "AI forge temporarily unavailable" }, { status: 502 });
    const data = await response.json();
    const output = data.output?.flatMap((part: { content?: Array<{ type?: string; text?: string }> }) => part.content || []).find((part: { type?: string }) => part.type === "output_text");
    if (!output?.text) return NextResponse.json({ available: false, reason: "AI returned no item" }, { status: 502 });
    const item = JSON.parse(output.text);
    if (!rarities.includes(item.rarity) || !slots.includes(item.slot) || typeof item.name !== "string") {
      return NextResponse.json({ available: false, reason: "Invalid generated item" }, { status: 502 });
    }
    const cleanStats: Record<string, number> = {};
    for (const key of ["attack", "defense", "vitality", "strength", "crit"]) {
      const value = Number(item.stats?.[key] || 0);
      cleanStats[key] = Math.max(0, Math.min(500, Math.floor(value)));
    }
    return NextResponse.json({
      available: true,
      item: {
        id: crypto.randomUUID(),
        name: item.name.slice(0, 70),
        rarity: item.rarity,
        slot: item.slot,
        stats: cleanStats,
        level,
        flavor: String(item.flavor || "").slice(0, 120)
      }
    });
  } catch {
    return NextResponse.json({ available: false, reason: "Loot generation failed" }, { status: 500 });
  }
}
