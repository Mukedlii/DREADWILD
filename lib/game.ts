export type Rarity = "Common" | "Magic" | "Rare" | "Epic" | "Legendary" | "Mythic";
export type Item = { id: string; name: string; slot: "Weapon" | "Armor" | "Ring" | "Amulet"; rarity: Rarity; stats: { attack?: number; defense?: number; vitality?: number; strength?: number; crit?: number }; level: number; flavor: string };
const prefixes = ["Ashen","Dread","Warden's","Grim","Bloodbound","Hollow","Ebon","Doomforged","Starfallen","Wraith"];
const suffixes = ["of the Fallen","of Cinders","of Last Rites","of the Deep","of Ruin","of Hunger","of the Forsaken","of Embers"];
const rarities: Rarity[] = ["Common","Magic","Rare","Epic","Legendary","Mythic"];
export function forgeDrop(level: number, random = Math.random): Item {
 const roll=random(), rarity: Rarity=roll>.997?"Mythic":roll>.975?"Legendary":roll>.91?"Epic":roll>.70?"Rare":roll>.35?"Magic":"Common";
 const tier=rarities.indexOf(rarity)+1, slot=(["Weapon","Armor","Ring","Amulet"] as const)[Math.floor(random()*4)];
 const pool=["attack","defense","vitality","strength","crit"], stats:Record<string,number>={};
 for(let i=0;i<Math.min(4,Math.max(1,tier));i++){const k=pool[Math.floor(random()*pool.length)];stats[k]=(stats[k]||0)+Math.ceil((2+random()*5)*tier*(1+level*.045));}
 const bases=slot==="Weapon"?["Fangblade","Nightcleaver","Soulrender","Duskbrand"]:slot==="Armor"?["Graveplate","Thornmail","Wraithhide","Boneguard"]:slot==="Ring"?["Signet","Band","Loop","Seal"]:["Talisman","Idol","Pendant","Charm"];
 return {id:globalThis.crypto?.randomUUID?.()||String(Date.now()+random()),name:`${prefixes[Math.floor(random()*prefixes.length)]} ${bases[Math.floor(random()*bases.length)]} ${suffixes[Math.floor(random()*suffixes.length)]}`,slot,rarity,stats,level,flavor:rarity==="Mythic"?"A relic whispered into existence by the old gods.":"Its power hums faintly beneath the dust."};
}
