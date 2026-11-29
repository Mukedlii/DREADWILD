export type HeroAttribute = "strength" | "dexterity" | "vitality" | "energy";
export type GearSlot = "weapon" | "helm" | "armor" | "gloves" | "boots" | "belt" | "ring" | "amulet";
export type ItemRarity = "Normal" | "Magic" | "Rare" | "Set" | "Unique";
export type GearItem = {id:string;name:string;base:string;slot:GearSlot;rarity:ItemRarity;level:number;damage:number;armor:number;stats:Partial<Record<HeroAttribute,number>>;life:number;mana:number;crit:number;description:string};
export type SkillId = "cleave" | "emberbolt" | "frostnova" | "bloodhowl" | "soulrend" | "ironhide";
export type Skill = {id:SkillId;name:string;branch:"Arcane"|"Beast"|"Warden";level:number;max:number;cost:number;description:string;required:number};
export const ATTRIBUTE_LABELS:Record<HeroAttribute,string>={strength:"Erő",dexterity:"Ügyesség",vitality:"Életerő",energy:"Energia"};
export const GEAR_SLOT_LABELS:Record<GearSlot,string>={weapon:"Fegyver",helm:"Sisak",armor:"Páncél",gloves:"Kesztyű",boots:"Csizma",belt:"Öv",ring:"Gyűrű",amulet:"Amulett"};
export const SLOT_LABELS=GEAR_SLOT_LABELS;
export const RARITY_COLORS:Record<ItemRarity,string>={Normal:"#c9c4b8",Magic:"#70a9ff",Rare:"#e7c65d",Set:"#76c878",Unique:"#d68b48"};
export const SKILL_DEFS:Skill[]=[
{id:"cleave",name:"Hasító csapás",branch:"Warden",level:0,max:10,cost:0,required:1,description:"Erős közelharci csapás. Minden szint növeli a fegyversebzést."},
{id:"emberbolt",name:"Lángszilánk",branch:"Arcane",level:0,max:10,cost:8,required:1,description:"Távolsági tűzvarázslat, amely átütő sebzést okoz."},
{id:"frostnova",name:"Fagyrobbanás",branch:"Arcane",level:0,max:10,cost:20,required:6,description:"Körkörös jégkitörés, amely minden közeli ellenfelet megsebez."},
{id:"bloodhowl",name:"Vérüvöltés",branch:"Beast",level:0,max:10,cost:18,required:1,description:"A bestia ereje megnöveli a sebzést és visszatölti az életerőt."},
{id:"soulrend",name:"Lélekszakítás",branch:"Beast",level:0,max:10,cost:15,required:6,description:"Gyors, brutális roham a kijelölt ellenfélre."},
{id:"ironhide",name:"Vasbőr",branch:"Warden",level:0,max:10,cost:14,required:3,description:"Ideiglenesen csökkenti a beérkező sebzést."}
];
const BASES:Record<GearSlot,string[]>={weapon:["Runeblade","Grim Maul","Ashen Staff","Bloodletter"],helm:["Warden Helm","Bone Circlet","Dread Hood"],armor:["Graveplate","Thorn Hauberk","Wraith Robe"],gloves:["Ruin Grips","Blood Gauntlets","Sable Gloves"],boots:["Mourning Treads","Ironwalkers","Ash Boots"],belt:["Gloom Girdle","War Belt","Sash of Embers"],ring:["Signet of Dust","Blackened Band","Oath Ring"],amulet:["Ashen Talisman","Witch Pendant","Oath Medallion"]};
const PREFIX=["Ashen","Dread","Warden's","Grim","Bloodbound","Hollow","Ebon","Doomforged","Starfallen","Wraith"];
const SUFFIX=["of the Fallen","of Cinders","of Last Rites","of the Deep","of Ruin","of Hunger","of the Forsaken","of Embers"];
export function rollItem(level:number,random=Math.random):GearItem{
 const r=random(),rarity:ItemRarity=r>.996?"Unique":r>.965?"Set":r>.84?"Rare":r>.48?"Magic":"Normal";
 const slot=(Object.keys(BASES) as GearSlot[])[Math.floor(random()*8)],base=BASES[slot][Math.floor(random()*BASES[slot].length)],tier=({Normal:1,Magic:2,Rare:3,Set:4,Unique:5} as Record<ItemRarity,number>)[rarity],scale=Math.max(1,level*.72+tier);
 const stats:Partial<Record<HeroAttribute,number>>={};
 for(let i=0;i<tier;i++){const a=(["strength","dexterity","vitality","energy"] as HeroAttribute[])[Math.floor(random()*4)];stats[a]=(stats[a]||0)+Math.ceil((1+random()*3)*scale);}
 const damage=slot==="weapon"?Math.ceil((5+random()*8)*scale):0,armor=slot!=="weapon"?Math.ceil((2+random()*5)*scale):0;
 const name=rarity==="Unique"?["Doom of the First King","Widowmaker","Ashheart","The Last Oath"][Math.floor(random()*4)]:rarity==="Set"?["Grave Oath","Cinderwatch","The Hollow Crown"][Math.floor(random()*3)]:`${PREFIX[Math.floor(random()*PREFIX.length)]} ${base} ${SUFFIX[Math.floor(random()*SUFFIX.length)]}`;
 return{id:globalThis.crypto?.randomUUID?.()||String(Date.now()+random()),name,base,slot,rarity,level,damage,armor,stats,life:Math.ceil((random()*.12)*scale*tier),mana:Math.ceil((random()*.1)*scale*tier),crit:Math.round(random()*tier*1.8),description:rarity==="Unique"?"Egy elfeledett korszak egyedi ereklyéje.":rarity==="Set"?"Egy ősi készlet darabja.":"A sötétség kovácsai készítették."};
}
export type CharacterSave={level:number;xp:number;gold:number;attributes:Record<HeroAttribute,number>;unspent:number;skills:Skill[];skillPoints:number;inventory:GearItem[];equipment:Partial<Record<GearSlot,GearItem>>;kills:number;act:number;healthPotions:number;manaPotions:number};
export const NEW_SAVE:CharacterSave={level:1,xp:0,gold:80,attributes:{strength:10,dexterity:10,vitality:10,energy:10},unspent:0,skills:SKILL_DEFS.map(s=>({...s})),skillPoints:0,inventory:[],equipment:{},kills:0,act:1,healthPotions:5,manaPotions:3};
export function xpToNext(level:number){return 100+Math.max(0,level-1)*65;}
export function grantKill(save:CharacterSave):CharacterSave{
 let next={...save,kills:save.kills+1,xp:save.xp+35,gold:save.gold+Math.ceil(3+Math.random()*9)};
 while(next.xp>=xpToNext(next.level)){next.xp-=xpToNext(next.level);next.level++;next.unspent+=5;next.skillPoints+=1;}
 return next;
}
export function totals(save:CharacterSave){
 const gear=Object.values(save.equipment) as GearItem[];
 const sum=(key:HeroAttribute)=>save.attributes[key]+gear.reduce((n,i)=>n+(i.stats[key]||0),0);
 return{strength:sum("strength"),dexterity:sum("dexterity"),vitality:sum("vitality"),energy:sum("energy"),damage:Math.floor(sum("strength")*.65+gear.reduce((n,i)=>n+i.damage,0)+(save.skills.find(s=>s.id==="cleave")?.level||0)*3),armor:Math.floor(sum("dexterity")*.25+gear.reduce((n,i)=>n+i.armor,0)),maxHp:180+sum("vitality")*8+gear.reduce((n,i)=>n+i.life,0),maxMana:60+sum("energy")*5+gear.reduce((n,i)=>n+i.mana,0),crit:Math.min(75,gear.reduce((n,i)=>n+i.crit,0)+Math.floor(sum("dexterity")*.15))};
}
export function equipItem(save:CharacterSave,item:GearItem):CharacterSave{
 const old=save.equipment[item.slot];return{...save,inventory:old?[...save.inventory.filter(i=>i.id!==item.id),old]:save.inventory.filter(i=>i.id!==item.id),equipment:{...save.equipment,[item.slot]:item}};
}
