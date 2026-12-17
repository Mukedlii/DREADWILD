"use client";
import {useEffect,useRef} from "react";
import Phaser from "phaser";
import { ENEMY_ATLAS, HERO_ATLAS, HERO_SHEETS, HERO_SHEET_ANIMATIONS, WORLD_ASSETS } from "@/lib/game-assets";
import { RARITY_COLORS, rollItem } from "@/lib/rpg";
import type { GearItem } from "@/lib/rpg";

export type GameEvent =
 | {type:"player";hp:number;cp:number}
 | {type:"kill";name:string}
 | {type:"loot";item?:GearItem}
 | {type:"log";text:string};
type WorldStats={damage:number;maxHp:number;armor:number;level?:number;bagCount?:number};
type Props={form:"sage"|"wolf";onEvent:(e:GameEvent)=>void;stats:WorldStats;skills:Record<string,number>};
type Mob={root:Phaser.GameObjects.Container;body:Phaser.GameObjects.Sprite;bar:Phaser.GameObjects.Graphics;label:Phaser.GameObjects.Text;x:number;y:number;hx:number;hy:number;hp:number;maxHp:number;name:string;speed:number;damage:number;kind:number;boss:boolean;dead:boolean;lastAttack:number;kx:number;ky:number;wanderAt:number;wx:number;wy:number};
/** A real item lying on the ground: glow + slot glyph in the world, D2-style name label floating above it. */
type GroundDrop={root:Phaser.GameObjects.Container;glow:Phaser.GameObjects.Ellipse;label:Phaser.GameObjects.Text;item:GearItem;x:number;y:number;labelY:number};
type StoredDrop={item:GearItem;x:number;y:number};
/** Ground loot survives zone changes for the whole page session (it is not written into the save). */
const groundLootStore:Record<string,StoredDrop[]>={};
const SLOT_GLYPH:Record<GearItem["slot"],string>={weapon:"⚔",helm:"♜",armor:"▣",gloves:"♧",boots:"⌑",belt:"═",ring:"◉",amulet:"◇"};
const BAG_LIMIT=60;
type Bolt={dot:Phaser.GameObjects.Arc;target:Mob|null;x:number;y:number;vx:number;vy:number;damage:number;life:number};
type Obstacle={x:number;y:number;r:number};

/**
 * DREADWILD playable core — Diablo / Path of Exile style top-down ARPG.
 *
 * The previous core moved the hero in isometric grid space projected onto a
 * painted backdrop whose perspective did not match the projection, which made
 * movement, clicking and targeting feel broken. This core works directly in
 * world pixel space: click-to-move is pixel-accurate, the camera follows with
 * a lerp inside world bounds, enemies run a small aggro/chase/attack state
 * machine, and all communication with the React shell keeps the original
 * GameEvent / CustomEvent interface.
 */
const WORLD_W=1664,WORLD_H=960;
const HERO_RADIUS=16,MOB_RADIUS=16;
const WILDS_SPAWN={x:832,y:560};
const WILDS_PORTAL={x:832,y:884};
const DUNGEON_SPAWN={x:340,y:730};
const DUNGEON_PORTAL={x:215,y:615};
/** Dungeon rooms in world pixels; walkable area is the union of these rects. */
const DUNGEON_ROOMS=[{x:120,y:560,w:440,h:320},{x:470,y:625,w:300,h:130},{x:700,y:420,w:480,h:460},{x:862,y:170,w:160,h:330},{x:690,y:55,w:560,h:250}];
const DUNGEON_PILLARS:Obstacle[]=[{x:800,y:520,r:20},{x:1080,y:520,r:20},{x:800,y:790,r:20},{x:1080,y:790,r:20},{x:970,y:140,r:20}];
/** Wilds props double as obstacles: drawn dead trees and rock clusters. */
const WILDS_PROPS:{x:number;y:number;r:number;kind:"tree"|"rock"}[]=[
 {x:238,y:214,r:26,kind:"tree"},{x:428,y:646,r:30,kind:"rock"},{x:646,y:296,r:24,kind:"tree"},
 {x:906,y:764,r:32,kind:"rock"},{x:1126,y:238,r:25,kind:"tree"},{x:1306,y:566,r:29,kind:"rock"},
 {x:1484,y:318,r:24,kind:"tree"},{x:566,y:826,r:27,kind:"rock"},{x:1246,y:842,r:25,kind:"tree"},
 {x:296,y:486,r:23,kind:"rock"},{x:1010,y:452,r:22,kind:"tree"},{x:1450,y:760,r:26,kind:"rock"}];

class AshenDepths extends Phaser.Scene{
 hero!:Phaser.GameObjects.Sprite;
 heroShadow!:Phaser.GameObjects.Ellipse;
 heroLight!:Phaser.GameObjects.Image;
 heroX=WILDS_SPAWN.x;heroY=WILDS_SPAWN.y;hp=180;cp=35;form:"sage"|"wolf"="sage";
 facing=1;lungeX=0;lungeY=0;
 mobs:Mob[]=[];drops:GroundDrop[]=[];bolts:Bolt[]=[];
 target:Mob|null=null;moveTo:{x:number;y:number}|null=null;pickupTarget:GroundDrop|null=null;
 heroLevel=1;bagCount=0;lastFullBagMsg=0;zoneKey="wilds";
 inDungeon=false;dungeonFloor=1;
 keys!:Record<string,Phaser.Input.Keyboard.Key>;cursors!:Phaser.Types.Input.Keyboard.CursorKeys;
 lastAttack=0;lastPulse=0;damageBonus=0;maxHp=180;armor=0;skillLevels:Record<string,number>={};
 damageMultiplier=1;damageReduction=0;emit:(e:GameEvent)=>void;
 dmgPool:Phaser.GameObjects.Text[]=[];dmgIdx=0;
 constructor(emit:(e:GameEvent)=>void,form:"sage"|"wolf",stats:WorldStats,skills:Record<string,number>){super("AshenDepths");this.emit=emit;this.form=form;this.damageBonus=stats.damage;this.maxHp=stats.maxHp;this.armor=stats.armor;this.skillLevels=skills;this.hp=stats.maxHp;this.heroLevel=stats.level||1;this.bagCount=stats.bagCount||0;}
 init(data?:{dungeon?:boolean;floor?:number}){
  // Stash the ground loot of the zone we are leaving; create() restores the new zone's pile.
  groundLootStore[this.zoneKey]=this.drops.map(d=>({item:d.item,x:d.x,y:d.y}));
  this.inDungeon=!!data?.dungeon;this.dungeonFloor=data?.floor||1;
  this.zoneKey=this.inDungeon?"dungeon-"+this.dungeonFloor:"wilds";
  this.mobs=[];this.drops=[];this.bolts=[];this.target=null;this.moveTo=null;this.pickupTarget=null;
  const s=this.inDungeon?DUNGEON_SPAWN:WILDS_SPAWN;this.heroX=s.x;this.heroY=s.y;
  this.hp=Math.min(this.hp,this.maxHp);this.damageMultiplier=1;this.damageReduction=0;
 }
 preload(){
  this.load.spritesheet(HERO_ATLAS.key,HERO_ATLAS.url,{frameWidth:HERO_ATLAS.frameWidth,frameHeight:HERO_ATLAS.frameHeight});
  for(const sheet of Object.values(HERO_SHEETS))this.load.spritesheet(sheet.key,sheet.url,{frameWidth:sheet.frameWidth,frameHeight:sheet.frameHeight});
  this.load.image(WORLD_ASSETS.painted.key,WORLD_ASSETS.painted.url);
  this.load.image(WORLD_ASSETS.scene.key,WORLD_ASSETS.scene.url);
  this.load.spritesheet(ENEMY_ATLAS.key,ENEMY_ATLAS.url,{frameWidth:ENEMY_ATLAS.frameWidth,frameHeight:ENEMY_ATLAS.frameHeight});
 }
 /** Animation key for the current hero form. Falls back to the legacy SVG sheet if the PNG sheet is missing. */
 a(name:string){return (this.textures.exists(HERO_SHEETS[this.form].key)?this.form:"hero")+"-"+name;}
 create(){
  for(const animation of HERO_ATLAS.animations){
   if(!this.anims.exists(animation.key))this.anims.create({key:animation.key,frames:this.anims.generateFrameNumbers(HERO_ATLAS.key,{start:animation.start,end:animation.end}),frameRate:animation.frameRate,repeat:animation.repeat});
  }
  for(const f of ["sage","wolf"] as const){
   const sheet=HERO_SHEETS[f];if(!this.textures.exists(sheet.key))continue;
   for(const an of HERO_SHEET_ANIMATIONS){const key=f+"-"+an.name;if(!this.anims.exists(key))this.anims.create({key,frames:this.anims.generateFrameNumbers(sheet.key,{start:an.start,end:an.end}),frameRate:an.frameRate,repeat:an.repeat});}
  }
  for(const animation of ENEMY_ATLAS.animations){
   if(!this.anims.exists(animation.key))this.anims.create({key:animation.key,frames:this.anims.generateFrameNumbers(ENEMY_ATLAS.key,{start:animation.start,end:animation.end}),frameRate:animation.frameRate,repeat:animation.repeat});
  }
  for(let kind=0;kind<4;kind++){
   const start=kind*4,end=start+3;
   for(const state of [{name:"walk",frameRate:8+kind,repeat:-1},{name:"attack",frameRate:14,repeat:0}]){
    const key=`enemy-${state.name}-${kind}`;
    if(!this.anims.exists(key))this.anims.create({key,frames:this.anims.generateFrameNumbers(ENEMY_ATLAS.key,{start,end}),frameRate:state.frameRate,repeat:state.repeat});
   }
  }
  this.cameras.main.setBackgroundColor("#090d0b");
  if(this.inDungeon)this.drawDungeon();else this.drawWilds();
  this.addGrimOverlay();
  this.drawPortal();
  this.heroShadow=this.add.ellipse(this.heroX,this.heroY+8,42,14,0x000000,.58);
  this.hero=this.makeHero();this.add.existing(this.hero);
  this.spawnMobs();
  this.restoreGroundLoot();
  this.addAtmosphere();
  for(let i=0;i<24;i++){const t=this.add.text(0,0,"",{fontFamily:"Georgia",fontSize:"15px",color:"#f3d9a4",stroke:"#0a0503",strokeThickness:4}).setOrigin(.5).setDepth(95000).setVisible(false);this.dmgPool.push(t);}
  const cam=this.cameras.main;
  cam.setBounds(0,0,WORLD_W,WORLD_H);
  cam.setZoom(1.12);cam.setLerp(.12,.12);cam.setDeadzone(70,46);cam.roundPixels=true;
  cam.startFollow(this.hero,true);
  cam.centerOn(this.heroX,this.heroY);
  this.cursors=this.input.keyboard!.createCursorKeys();
  this.keys=this.input.keyboard!.addKeys({w:Phaser.Input.Keyboard.KeyCodes.W,a:Phaser.Input.Keyboard.KeyCodes.A,s:Phaser.Input.Keyboard.KeyCodes.S,d:Phaser.Input.Keyboard.KeyCodes.D,space:Phaser.Input.Keyboard.KeyCodes.SPACE,q:Phaser.Input.Keyboard.KeyCodes.Q,e:Phaser.Input.Keyboard.KeyCodes.E,r:Phaser.Input.Keyboard.KeyCodes.R,f:Phaser.Input.Keyboard.KeyCodes.F}) as Record<string,Phaser.Input.Keyboard.Key>;
  this.input.on("pointerdown",(p:Phaser.Input.Pointer)=>{
   const wp=this.cameras.main.getWorldPoint(p.x,p.y);
   // Clicking a ground item (or its floating name label) walks the hero over to pick it up.
   let drop:GroundDrop|null=null,dropD=48;
   for(const d of this.drops){
    const dist=Phaser.Math.Distance.Between(wp.x,wp.y,d.x,d.y);
    const labelDist=(Math.abs(wp.x-d.x)<=d.label.width/2+10&&Math.abs(wp.y-d.labelY)<=13)?0:999;
    const eff=Math.min(dist,labelDist);
    if(eff<dropD){dropD=eff;drop=d;}
   }
   if(drop){this.pickupTarget=drop;this.target=null;this.moveTo=null;return;}
   let best:Mob|null=null,bestD=64;
   for(const m of this.mobs){if(m.dead)continue;const d=Phaser.Math.Distance.Between(wp.x,wp.y,m.x,m.y-26);if(d<bestD){bestD=d;best=m;}}
   if(best){this.target=best;this.moveTo=null;this.pickupTarget=null;}
   else{
    this.target=null;this.pickupTarget=null;
    const tx=Phaser.Math.Clamp(wp.x,26,WORLD_W-26),ty=Phaser.Math.Clamp(wp.y,26,WORLD_H-26);
    this.moveTo={x:tx,y:ty};
    const ripple=this.add.circle(tx,ty,5,0xc59b62,.0).setStrokeStyle(2,0xd8bc84,.9).setDepth(3);
    this.tweens.add({targets:ripple,scale:2.6,alpha:0,duration:300,onComplete:()=>ripple.destroy()});
   }
  });
  const handler=()=>this.basicAttack();const skillHandler=(event:Event)=>this.castSkill((event as CustomEvent<{id:string}>).detail?.id||"");const potionHandler=(event:Event)=>this.drinkPotion((event as CustomEvent<{kind:"health"|"mana"}>).detail?.kind||"health");window.addEventListener("dread-attack",handler);window.addEventListener("dread-skill",skillHandler);window.addEventListener("dread-potion",potionHandler);this.events.once("shutdown",()=>{window.removeEventListener("dread-attack",handler);window.removeEventListener("dread-skill",skillHandler);window.removeEventListener("dread-potion",potionHandler);});
  this.events.on("form-change",(f:"sage"|"wolf")=>{if(f!==this.form){this.form=f;this.rebuildHero();this.emit({type:"player",hp:this.hp,cp:this.cp});}});
  this.events.on("stats-change",(v:{damage:number;maxHp:number;armor:number;skills:Record<string,number>;level?:number;bagCount?:number})=>{this.damageBonus=v.damage;this.maxHp=v.maxHp;this.armor=v.armor;this.skillLevels=v.skills;if(typeof v.level==="number")this.heroLevel=v.level;if(typeof v.bagCount==="number")this.bagCount=v.bagCount;this.hp=Math.min(this.hp,this.maxHp);this.emit({type:"player",hp:this.hp,cp:this.cp});});
  this.emit({type:"player",hp:this.hp,cp:this.cp});
  this.emit({type:"log",text:this.inDungeon?"A Hollow Crypt mélye sötét és csendes. A király a szentélyben vár.":"Kattints a mozgáshoz, kattints ellenfélre a támadáshoz."});
 }
 /* ------------------------------------------------------------------ world */
 drawWilds(){
  const textureKey=this.textures.exists(WORLD_ASSETS.painted.key)?WORLD_ASSETS.painted.key:WORLD_ASSETS.scene.key;
  // Grim treatment: the painted backdrop is darkened and desaturated so the scene reads Diablo, not postcard.
  this.add.image(WORLD_W/2,WORLD_H/2,textureKey).setDisplaySize(WORLD_W,WORLD_H).setDepth(0).setTint(0x8d867a);
  // Drawn props sit exactly on their colliders, so what blocks you is what you see.
  for(const prop of WILDS_PROPS){
   const c=this.add.container(prop.x,prop.y);c.setDepth(prop.y+6);
   c.add(this.add.ellipse(0,6,prop.r*2.1,prop.r*.8,0x020403,.55));
   const g=this.add.graphics();c.add(g);
   if(prop.kind==="tree"){
    g.fillStyle(0x2e2820,1);g.fillTriangle(-6,4,-2,-52,5,4);
    g.lineStyle(6,0x27231c,1);g.lineBetween(-1,-38,-26,-66);g.lineBetween(0,-44,24,-72);g.lineBetween(-1,-50,-8,-84);
    g.lineStyle(2,0x5d4c34,.8);g.lineBetween(-22,-60,-38,-74);g.lineBetween(20,-66,34,-82);
    g.fillStyle(0x232b21,.92);g.fillEllipse(-16,-72,44,20);g.fillEllipse(14,-80,50,22);g.fillEllipse(0,-94,38,17);
    g.fillStyle(0x39402f,.8);g.fillEllipse(-4,-84,30,13);
   }else{
    g.fillStyle(0x3a3a34,1);g.fillEllipse(0,-8,prop.r*2,prop.r*1.15);
    g.fillStyle(0x4b4a41,1);g.fillEllipse(-prop.r*.3,-16,prop.r*1.3,prop.r*.8);
    g.fillStyle(0x5d594c,.85);g.fillEllipse(-prop.r*.45,-20,prop.r*.7,prop.r*.42);
    g.fillStyle(0x2c2c27,1);g.fillEllipse(prop.r*.55,0,prop.r*.9,prop.r*.55);
   }
  }
 }
 drawDungeon(){
  this.add.rectangle(WORLD_W/2,WORLD_H/2,WORLD_W,WORLD_H,0x060807).setDepth(0);
  const g=this.add.graphics().setDepth(1);
  for(const r of DUNGEON_ROOMS){
   for(let ty=r.y;ty<r.y+r.h;ty+=48)for(let tx=r.x;tx<r.x+r.w;tx+=48){
    const w=Math.min(48,r.x+r.w-tx),h=Math.min(48,r.y+r.h-ty),shade=((tx/48|0)+(ty/48|0))%2;
    g.fillStyle(shade?0x35332d:0x2e2d28,1);g.fillRect(tx,ty,w,h);
    if(((tx*7+ty*13)%11)===0){g.fillStyle(0x191c1b,.5);g.fillCircle(tx+w/2,ty+h/2,3);}
   }
   g.lineStyle(10,0x141311,1);g.strokeRect(r.x,r.y,r.w,r.h);
   g.lineStyle(2,0x77694e,.75);g.strokeRect(r.x+5,r.y+5,r.w-10,r.h-10);
  }
  for(const p of DUNGEON_PILLARS){
   const c=this.add.container(p.x,p.y);c.setDepth(p.y+5);
   c.add([this.add.ellipse(0,6,40,14,0x050707,.65),this.add.rectangle(0,-26,25,52,0x514b3e).setStrokeStyle(2,0x201f1b),this.add.rectangle(0,-55,33,9,0x72654e).setStrokeStyle(2,0x28251f),this.add.ellipse(0,-58,19,6,0xb29b70,.16)]);
  }
  const title=this.add.text(WORLD_W/2,26,"THE HOLLOW CRYPT · FLOOR "+this.dungeonFloor,{fontFamily:"Georgia",fontSize:"16px",color:"#c8ad7b",stroke:"#090b0a",strokeThickness:5}).setOrigin(.5);title.setDepth(10000);
 }
 drawPortal(){
  const pos=this.inDungeon?DUNGEON_PORTAL:WILDS_PORTAL,portal=this.add.container(pos.x,pos.y);
  portal.add([this.add.ellipse(0,7,74,26,0x000000,.65),this.add.ellipse(0,-7,44,18,0x34251f,.95).setStrokeStyle(4,0x92704c),this.add.ellipse(0,-14,32,13,0x7e3f61,.55).setStrokeStyle(3,0xc17a8c,.9),this.add.ellipse(0,-15,20,8,0xb56d88,.25)]);
  portal.setDepth(pos.y+8);this.tweens.add({targets:portal,alpha:{from:.82,to:1},yoyo:true,repeat:-1,duration:1100});
  this.add.text(pos.x,pos.y-56,this.inDungeon?"EXIT TO THE WILDS":"ENTER THE HOLLOW CRYPT",{fontFamily:"Georgia",fontSize:"10px",color:"#d5b987",stroke:"#080b09",strokeThickness:4}).setOrigin(.5).setDepth(pos.y+20);
 }
 /** A thin dark wash over the ground painting only (depth 2: above the backdrop, below every prop and actor), plus soft dirt blotches in the wilds. */
 addGrimOverlay(){
  this.add.rectangle(WORLD_W/2,WORLD_H/2,WORLD_W,WORLD_H,0x060705,this.inDungeon?.14:.22).setDepth(2);
  if(this.inDungeon)return;
  for(let i=0;i<14;i++){
   this.add.ellipse(Phaser.Math.Between(80,WORLD_W-80),Phaser.Math.Between(80,WORLD_H-80),Phaser.Math.Between(90,260),Phaser.Math.Between(36,90),0x000000,Phaser.Math.FloatBetween(.05,.1)).setDepth(2);
  }
 }
 /** Dark, foggy Diablo-style mood: vignette, drifting fog and a warm light that follows the hero. */
 addAtmosphere(){
  if(!this.textures.exists("d2-vignette")){const t=this.textures.createCanvas("d2-vignette",512,320);if(t){const c=t.getContext();const g=c.createRadialGradient(256,160,60,256,160,290);g.addColorStop(0,"rgba(0,0,0,0)");g.addColorStop(.55,"rgba(4,3,3,.35)");g.addColorStop(1,"rgba(2,1,1,.92)");c.fillStyle=g;c.fillRect(0,0,512,320);t.refresh();}}
  if(!this.textures.exists("d2-fog")){const t=this.textures.createCanvas("d2-fog",256,256);if(t){const c=t.getContext();const g=c.createRadialGradient(128,128,0,128,128,128);g.addColorStop(0,"rgba(255,255,255,.55)");g.addColorStop(1,"rgba(255,255,255,0)");c.fillStyle=g;c.fillRect(0,0,256,256);t.refresh();}}
  if(!this.textures.exists("d2-light")){const t=this.textures.createCanvas("d2-light",256,256);if(t){const c=t.getContext();const g=c.createRadialGradient(128,128,0,128,128,128);g.addColorStop(0,"rgba(255,176,96,.6)");g.addColorStop(.5,"rgba(200,110,50,.2)");g.addColorStop(1,"rgba(120,50,20,0)");c.fillStyle=g;c.fillRect(0,0,256,256);t.refresh();}}
  for(let i=0;i<8;i++){
   const fog=this.add.image(Phaser.Math.Between(120,1550),Phaser.Math.Between(160,820),"d2-fog").setScale(Phaser.Math.FloatBetween(2.6,4.6)).setAlpha(.11).setTint(0x9aa59c).setDepth(90000);
   this.tweens.add({targets:fog,x:fog.x+Phaser.Math.Between(-160,160),alpha:{from:.06,to:.15},yoyo:true,repeat:-1,duration:Phaser.Math.Between(12000,22000),ease:"Sine.easeInOut"});
  }
  this.heroLight=this.add.image(this.heroX,this.heroY-26,"d2-light").setBlendMode(Phaser.BlendModes.ADD).setAlpha(.32).setScale(2.3).setDepth(99990);
  this.tweens.add({targets:this.heroLight,alpha:{from:.24,to:.38},yoyo:true,repeat:-1,duration:520,ease:"Sine.easeInOut"});
  this.add.image(480,270,"d2-vignette").setScrollFactor(0).setDisplaySize(1120,640).setDepth(99999);
 }
 /* -------------------------------------------------------------- collision */
 obstacles():Obstacle[]{return this.inDungeon?DUNGEON_PILLARS:WILDS_PROPS;}
 walkable(x:number,y:number,radius:number){
  if(x<radius||y<radius||x>WORLD_W-radius||y>WORLD_H-radius)return false;
  if(!this.inDungeon)return true;
  return DUNGEON_ROOMS.some(rm=>x>rm.x+radius*.4&&x<rm.x+rm.w-radius*.4&&y>rm.y+radius*.4&&y<rm.y+rm.h-radius*.4);
 }
 /** Axis-separated movement with obstacle push-out; returns true if any movement happened. */
 slide(e:{x:number;y:number},dx:number,dy:number,radius:number){
  let moved=false;
  if(dx!==0){const nx=e.x+dx;if(this.walkable(nx,e.y,radius)&&!this.hitsObstacle(nx,e.y,radius)){e.x=nx;moved=true;}}
  if(dy!==0){const ny=e.y+dy;if(this.walkable(e.x,ny,radius)&&!this.hitsObstacle(e.x,ny,radius)){e.y=ny;moved=true;}}
  return moved;
 }
 hitsObstacle(x:number,y:number,radius:number){
  for(const o of this.obstacles()){const rr=o.r+radius;const dx=x-o.x,dy=y-o.y;if(dx*dx+dy*dy<rr*rr)return true;}
  return false;
 }
 /** Hero movement goes through slide() via an {x,y} proxy written back to heroX/heroY. */
 slideHero(dx:number,dy:number){
  const p={x:this.heroX,y:this.heroY};
  const moved=this.slide(p,dx,dy,HERO_RADIUS);
  this.heroX=p.x;this.heroY=p.y;
  return moved;
 }
 /* ------------------------------------------------------------------ hero */
 makeHero(){
  const sheet=HERO_SHEETS[this.form],has=this.textures.exists(sheet.key);
  const hero=has?this.add.sprite(this.heroX,this.heroY,sheet.key,0).setOrigin(.5,sheet.originY).setScale(sheet.scale):this.add.sprite(this.heroX,this.heroY,"hero-rogue",0).setOrigin(.5,.94).setScale(1.22);
  hero.play(this.a("idle"));
  if(this.form==="wolf")hero.setTint(0xc58b86);
  hero.setDepth(this.heroY+20);
  return hero;
 }
 rebuildHero(){this.hero.destroy();this.hero=this.makeHero();this.cameras.main.startFollow(this.hero,true);}
 heroSpeed(){return this.form==="wolf"?248:218;}
 attackRange(){return this.form==="wolf"?80:336;}
 drinkPotion(kind:"health"|"mana"){if(kind==="health"){this.hp=Math.min(this.maxHp,this.hp+Math.floor(this.maxHp*.45));this.emit({type:"log",text:"Életerő ital felhasználva."});}else{this.cp=Math.min(100,this.cp+45);this.emit({type:"log",text:"Töltet ital felhasználva."});}this.emit({type:"player",hp:this.hp,cp:this.cp});}
 /* ------------------------------------------------------------------ mobs */
 spawnMobs(){
  const defs=[{name:"Rotfang",kind:0,hp:72,speed:66,damage:7},{name:"Mire Stalker",kind:1,hp:92,speed:56,damage:9},{name:"Ash Brute",kind:2,hp:170,speed:38,damage:15},{name:"Grave Warden",kind:3,hp:245,speed:45,damage:18}];
  const dungeonSpots=[[300,640],[480,790],[760,700],[900,560],[1060,760],[950,460],[900,300],[1040,220],[760,640],[1120,500],[420,700],[820,830]];
  const count=this.inDungeon?12:13;
  for(let i=0;i<count;i++){
   const d=defs[i%4];let x=0,y=0;
   if(this.inDungeon){x=dungeonSpots[i][0];y=dungeonSpots[i][1];}
   else{for(let tries=0;tries<24;tries++){x=Phaser.Math.Between(90,WORLD_W-90);y=Phaser.Math.Between(90,WORLD_H-90);if(Phaser.Math.Distance.Between(x,y,WILDS_SPAWN.x,WILDS_SPAWN.y)>260&&!this.hitsObstacle(x,y,44))break;}}
   this.makeMob(d.name,d.kind,Math.floor(d.hp*(1+(this.dungeonFloor-1)*.35)),d.speed,d.damage+(this.inDungeon?this.dungeonFloor*2:0),x,y,false);
  }
  if(this.inDungeon)this.makeMob("THE HOLLOW KING",3,920*this.dungeonFloor,36,29*this.dungeonFloor,970,218,true);
 }
 makeMob(name:string,kind:number,hp:number,speed:number,damage:number,x:number,y:number,boss:boolean){
  const root=this.add.container(x,y);root.setDepth(y+10);
  const shadow=this.add.ellipse(0,5,boss?74:44,boss?24:14,0x020403,.62);
  const ring=this.add.ellipse(0,4,boss?64:52,boss?22:18,0x000000,0).setStrokeStyle(2,0xc59b62,0);
  const body=this.add.sprite(0,0,"enemy-sheet",kind*4).setOrigin(.5,.92).setScale(boss?1.65:kind===2?1.28:1.16);
  body.play("enemy-idle-"+kind);
  if(boss)body.setTint(0xd4a08b);
  const labelY=boss?-118:-76;
  const label=this.add.text(0,labelY,name,{fontFamily:"Georgia",fontSize:boss?"14px":"11px",color:kind===3?"#d69a80":"#c5c0aa",stroke:"#080b09",strokeThickness:4}).setOrigin(.5);
  const bar=this.add.graphics();
  root.add([shadow,ring,body,label,bar]);
  const m:Mob={root,body,bar,label,x,y,hx:x,hy:y,hp,maxHp:hp,name,speed,damage,kind,boss,dead:false,lastAttack:0,kx:0,ky:0,wanderAt:0,wx:x,wy:y};
  this.mobs.push(m);this.drawMobBar(m);
 }
 drawMobBar(m:Mob){
  const width=m.boss?76:40,barY=m.boss?-106:-64;
  m.bar.clear();m.bar.fillStyle(0x0b0d0b,.9);m.bar.fillRect(-width/2,barY,width,5);
  m.bar.fillStyle(m.boss?0xd64e43:m.kind===3?0xb75a49:0x9a6c54,1);
  m.bar.fillRect(-width/2,barY,width*Math.max(0,m.hp/m.maxHp),5);
 }
 /* ------------------------------------------------------------ ground loot */
 /** Diablo 2 ground loot: the item itself lies in the world — rarity glow on the dirt, slot glyph, and its name on a dark label above it. No more lone star. */
 spawnGroundItem(item:GearItem,x:number,y:number){
  const color=Phaser.Display.Color.HexStringToColor(RARITY_COLORS[item.rarity]).color;
  const root=this.add.container(x,y);root.setDepth(y+4);
  const shadow=this.add.ellipse(0,3,26,9,0x000000,.5);
  const glow=this.add.ellipse(0,3,42,15,color,.26);
  const glyph=this.add.text(0,-8,SLOT_GLYPH[item.slot],{fontFamily:"Georgia",fontSize:"17px",color:RARITY_COLORS[item.rarity],stroke:"#060504",strokeThickness:4}).setOrigin(.5);
  root.add([shadow,glow,glyph]);
  this.tweens.add({targets:glow,alpha:{from:.15,to:.36},scaleX:{from:.92,to:1.08},yoyo:true,repeat:-1,duration:900,ease:"Sine.easeInOut"});
  const label=this.add.text(x,y-36,item.name,{fontFamily:"Georgia",fontSize:"12px",color:RARITY_COLORS[item.rarity],backgroundColor:"rgba(4,4,6,0.78)",padding:{x:7,y:3},stroke:"#000000",strokeThickness:3}).setOrigin(.5).setDepth(94000);
  this.drops.push({root,glow,label,item,x,y,labelY:y-36});
  this.layoutDropLabels();
 }
 /** Stack nearby labels upward so a pile of drops stays readable, like Diablo 2's label column. */
 layoutDropLabels(){
  const sorted=[...this.drops].sort((a,b)=>a.y-b.y||a.x-b.x);
  const placed:{x:number;y:number;half:number}[]=[];
  for(const d of sorted){
   const half=d.label.width/2+4;
   let ly=d.y-36,guard=0;
   while(guard++<48&&placed.some(p=>Math.abs(p.y-ly)<16&&Math.abs(p.x-d.x)<p.half+half))ly-=17;
   d.labelY=ly;d.label.setPosition(d.x,ly);
   placed.push({x:d.x,y:ly,half});
  }
 }
 destroyDrop(d:GroundDrop){
  this.tweens.killTweensOf(d.glow);
  d.root.destroy();d.label.destroy();
  this.drops=this.drops.filter(x=>x!==d);
  if(this.pickupTarget===d)this.pickupTarget=null;
  this.layoutDropLabels();
 }
 /** Rebuild the ground items stashed for this zone (see init): loot stays where it fell when you leave and return. */
 restoreGroundLoot(){
  for(const s of groundLootStore[this.zoneKey]||[])this.spawnGroundItem(s.item,s.x,s.y);
 }
 /* ---------------------------------------------------------------- combat */
 nearestEnemy(maxDist:number,fromX=this.heroX,fromY=this.heroY):Mob|null{
  let best:Mob|null=null,bestD=maxDist;
  for(const m of this.mobs){if(m.dead)continue;const d=Phaser.Math.Distance.Between(fromX,fromY,m.x,m.y);if(d<bestD){bestD=d;best=m;}}
  return best;
 }
 basicDamage(){return Math.floor(((this.form==="wolf"?39:27)+this.damageBonus+(this.form==="wolf"?(this.skillLevels.cleave||0)*5:(this.skillLevels.emberbolt||0)*6))*this.damageMultiplier);}
 basicAttack(){
  const now=this.time.now;if(now-this.lastAttack<(this.form==="wolf"?330:380))return;
  const m=(this.target&&!this.target.dead)?this.target:this.nearestEnemy(this.attackRange()+30);
  if(!m){this.emit({type:"log",text:"Nincs célpont a közelben."});return;}
  const dist=Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y);
  if(dist>this.attackRange()){this.target=m;this.moveTo=null;return;}
  this.lastAttack=now;this.target=m;
  this.facing=m.x<this.heroX?-1:1;
  this.hero.play(this.a("attack"),true);
  if(this.form==="wolf"){
   this.lungeX=(m.x-this.heroX)*.14;this.lungeY=(m.y-this.heroY)*.14;
   const slash=this.add.arc(m.x,m.y-26,30,205,340,false,0xe6d2a0,.8).setStrokeStyle(5,0xd5a47a).setDepth(m.y+30);
   this.tweens.add({targets:slash,alpha:0,scale:1.5,duration:180,onComplete:()=>slash.destroy()});
   this.damageMob(m,this.basicDamage(),(m.x-this.heroX)/(dist||1),(m.y-this.heroY)/(dist||1),150);
   this.cp=Math.min(100,this.cp+5);this.emit({type:"player",hp:this.hp,cp:this.cp});
  }else{
   this.fireBolt(m,this.basicDamage());
  }
 }
 fireBolt(target:Mob,damage:number){
  const sx=this.heroX,sy=this.heroY-34,tx=target.x,ty=target.y-26;
  const d=Math.max(1,Phaser.Math.Distance.Between(sx,sy,tx,ty)),speed=640;
  const dot=this.add.circle(sx,sy,7,0x9bd5c5).setStrokeStyle(2,0xe2e4bb).setDepth(94000);
  this.bolts.push({dot,target,x:sx,y:sy,vx:(tx-sx)/d*speed,vy:(ty-sy)/d*speed,damage,life:.9});
 }
 castSkill(id:string){
  if(id==="emberbolt"){
   if(this.cp<8){this.emit({type:"log",text:"Nincs elég CP a Lángszilánkhoz."});return;}
   const m=(this.target&&!this.target.dead)?this.target:this.nearestEnemy(430);
   if(!m){this.emit({type:"log",text:"Nincs célpont a Lángszilánkhoz."});return;}
   this.cp-=8;this.hero.play(this.a("attack"),true);this.facing=m.x<this.heroX?-1:1;
   this.fireBolt(m,Math.floor(((27+this.damageBonus+(this.skillLevels.emberbolt||0)*9))*this.damageMultiplier*1.35));
   this.emit({type:"player",hp:this.hp,cp:this.cp});return;
  }
  if(id==="frostnova"){
   if(this.cp<20){this.emit({type:"log",text:"Nincs elég CP a Fagyrobbanáshoz."});return;}
   this.cp-=20;this.hero.play(this.a("attack"),true);
   const ring=this.add.circle(this.heroX,this.heroY-10,14,0x79a9c5,.22).setStrokeStyle(4,0x9ccac8,.85).setDepth(93000);
   this.tweens.add({targets:ring,scale:12,alpha:0,duration:420,onComplete:()=>ring.destroy()});
   for(const a of this.mobs){if(a.dead)continue;const d=Phaser.Math.Distance.Between(this.heroX,this.heroY,a.x,a.y);if(d<178)this.damageMob(a,Math.floor((38+(this.skillLevels.frostnova||0)*8)*this.damageMultiplier),(a.x-this.heroX)/(d||1),(a.y-this.heroY)/(d||1),230);}
   this.emit({type:"log",text:this.form==="wolf"?"Véres körkarmolás!":"Fagyott rúnakitörés!"});
   this.emit({type:"player",hp:this.hp,cp:this.cp});return;
  }
  if(id==="cleave"){
   const melee=this.mobs.filter(a=>!a.dead&&Phaser.Math.Distance.Between(this.heroX,this.heroY,a.x,a.y)<112);
   if(!melee.length){this.emit({type:"log",text:"Nincs ellenfél a közelben."});return;}
   this.hero.play(this.a("attack"),true);
   for(const a of melee){const d=Math.max(1,Phaser.Math.Distance.Between(this.heroX,this.heroY,a.x,a.y));this.damageMob(a,Math.floor((this.damageBonus+22+(this.skillLevels.cleave||0)*7)*this.damageMultiplier),(a.x-this.heroX)/d,(a.y-this.heroY)/d,170);}
   this.cp=Math.min(100,this.cp+4);this.emit({type:"log",text:"Hasító csapás!"});this.emit({type:"player",hp:this.hp,cp:this.cp});return;
  }
  if(id==="soulrend"){
   if(this.cp<15){this.emit({type:"log",text:"Nincs elég CP a Lélekszakításhoz."});return;}
   const m=(this.target&&!this.target.dead)?this.target:this.nearestEnemy(540);
   if(!m){this.emit({type:"log",text:"Nincs célpont a Lélekszakításhoz."});return;}
   this.cp-=15;this.target=m;
   const dist=Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y);
   if(dist>64){
    const dirX=(m.x-this.heroX)/dist,dirY=(m.y-this.heroY)/dist,travel=Math.max(0,dist-52);
    const steps=10;let sx=this.heroX,sy=this.heroY;
    for(let i=1;i<=steps;i++){const nx=this.heroX+dirX*travel*(i/steps),ny=this.heroY+dirY*travel*(i/steps);if(this.walkable(nx,ny,HERO_RADIUS)&&!this.hitsObstacle(nx,ny,HERO_RADIUS)){sx=nx;sy=ny;}else break;}
    const trail=this.add.circle(this.heroX,this.heroY-24,16,0xb56d88,.4).setDepth(92000);
    this.tweens.add({targets:trail,alpha:0,scale:2,duration:280,onComplete:()=>trail.destroy()});
    this.heroX=sx;this.heroY=sy;this.facing=dirX<0?-1:1;
   }
   this.hero.play(this.a("attack"),true);
   const d2=Math.max(1,Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y));
   this.damageMob(m,Math.floor((54+(this.skillLevels.soulrend||0)*10+this.damageBonus)*this.damageMultiplier),(m.x-this.heroX)/d2,(m.y-this.heroY)/d2,190);
   this.emit({type:"log",text:"Lélekszakítás!"});this.emit({type:"player",hp:this.hp,cp:this.cp});return;
  }
  if(id==="bloodhowl"||id==="ironhide"){
   const cost=id==="bloodhowl"?18:14;
   if(this.cp<cost){this.emit({type:"log",text:"Nincs elég CP a képességhez."});return;}
   this.cp-=cost;
   if(id==="bloodhowl"){this.damageMultiplier=1.65;this.hp=Math.min(this.maxHp,this.hp+Math.floor(this.maxHp*.22));this.time.delayedCall(8000,()=>{this.damageMultiplier=1;});this.emit({type:"log",text:"Vérüvöltés! Megnövekedett sebzés és életerő."});}
   else{this.damageReduction=.55;this.time.delayedCall(8000,()=>{this.damageReduction=0;});this.emit({type:"log",text:"Vasbőr! Csökkentett beérkező sebzés."});}
   this.emit({type:"player",hp:this.hp,cp:this.cp});
  }
 }
 damageMob(m:Mob,damage:number,kx=0,ky=0,kbPower=0){
  if(m.dead)return;
  m.hp=Math.max(0,m.hp-damage);
  m.kx+=kx*kbPower;m.ky+=ky*kbPower;
  m.body.setTintFill(0xffffff);
  this.time.delayedCall(90,()=>{if(!m.dead){m.body.clearTint();if(m.boss)m.body.setTint(0xd4a08b);}});
  this.spawnDamageNumber(m.x,m.y-58,damage);
  this.drawMobBar(m);
  if(m.hp>0)return;
  m.dead=true;m.root.setVisible(false);
  this.emit({type:"kill",name:m.name});
  if(this.target===m)this.target=null;
  if(m.boss||Math.random()<.78){
   const sx=Phaser.Math.Clamp(m.x+Phaser.Math.Between(-10,10),24,WORLD_W-24),sy=Phaser.Math.Clamp(m.y+Phaser.Math.Between(-6,10),24,WORLD_H-24);
   this.spawnGroundItem(rollItem(this.heroLevel),sx,sy);
  }
  if(!m.boss)this.time.delayedCall(12000,()=>{
   m.x=m.hx;m.y=m.hy;m.hp=m.maxHp;m.dead=false;m.kx=0;m.ky=0;
   m.root.setPosition(m.x,m.y);m.root.setDepth(m.y+10);m.root.setVisible(true);this.drawMobBar(m);
  });
 }
 spawnDamageNumber(x:number,y:number,damage:number){
  const t=this.dmgPool[this.dmgIdx];this.dmgIdx=(this.dmgIdx+1)%this.dmgPool.length;
  this.tweens.killTweensOf(t);
  t.setText(String(damage)).setPosition(x+Phaser.Math.Between(-8,8),y).setAlpha(1).setScale(1).setVisible(true);
  this.tweens.add({targets:t,y:y-34,alpha:0,scale:1.25,duration:620,ease:"Quad.easeOut",onComplete:()=>t.setVisible(false)});
 }
 hurtHero(rawDamage:number){
  const dmg=Math.max(1,Math.round(rawDamage*(1-this.damageReduction)-this.armor*.12));
  this.hp=Math.max(0,this.hp-dmg);
  this.hero.setTintFill(0xd64e43);
  this.time.delayedCall(80,()=>{this.hero.clearTint();if(this.form==="wolf")this.hero.setTint(0xc58b86);});
  this.cameras.main.shake(70,.0028);
  this.emit({type:"player",hp:this.hp,cp:this.cp});
  if(this.hp<=0){
   this.hp=this.maxHp;this.target=null;this.moveTo=null;
   const s=this.inDungeon?DUNGEON_SPAWN:WILDS_SPAWN;this.heroX=s.x;this.heroY=s.y;
   this.cameras.main.centerOn(this.heroX,this.heroY);
   this.emit({type:"log",text:"Elestél. A menedékben térsz magadhoz."});
   this.emit({type:"player",hp:this.hp,cp:this.cp});
  }
 }
 /* ---------------------------------------------------------------- update */
 update(time:number,delta:number){
  const dt=Math.min(delta,40)/1000;
  /* --- hero movement: WASD overrides click-to-move, click target chases --- */
  let dx=0,dy=0;
  if(this.keys.a.isDown||this.cursors.left.isDown)dx--;if(this.keys.d.isDown||this.cursors.right.isDown)dx++;if(this.keys.w.isDown||this.cursors.up.isDown)dy--;if(this.keys.s.isDown||this.cursors.down.isDown)dy++;
  const speed=this.heroSpeed();let moving=false;
  if(dx||dy){
   const l=Math.hypot(dx,dy);
   moving=this.slideHero(dx/l*speed*dt,dy/l*speed*dt);
   this.moveTo=null;this.target=null;this.pickupTarget=null;this.facing=dx<0?-1:dx>0?1:this.facing;
  }else if(this.target&&!this.target.dead){
   const m=this.target,d=Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y);
   if(d>this.attackRange()-8){
    moving=this.slideHero((m.x-this.heroX)/d*speed*dt,(m.y-this.heroY)/d*speed*dt);
    this.facing=m.x<this.heroX?-1:1;
   }else this.basicAttack();
  }else if(this.pickupTarget){
   const d=this.pickupTarget,dist=Phaser.Math.Distance.Between(this.heroX,this.heroY,d.x,d.y);
   if(dist>26){
    moving=this.slideHero((d.x-this.heroX)/dist*speed*dt,(d.y-this.heroY)/dist*speed*dt);
    this.facing=d.x<this.heroX?-1:1;
   }
  }else if(this.moveTo){
   const vx=this.moveTo.x-this.heroX,vy=this.moveTo.y-this.heroY,d=Math.hypot(vx,vy);
   if(d<7)this.moveTo=null;
   else{moving=this.slideHero(vx/d*speed*dt,vy/d*speed*dt);this.facing=vx<0?-1:1;if(!moving)this.moveTo=null;}
  }
  if(this.target&&(this.target.dead))this.target=null;
  /* --- keys --- */
  const portal=this.inDungeon?DUNGEON_PORTAL:WILDS_PORTAL;
  if(Phaser.Input.Keyboard.JustDown(this.keys.f)){
   if(Phaser.Math.Distance.Between(this.heroX,this.heroY,portal.x,portal.y)<96){
    this.emit({type:"log",text:this.inDungeon?"Visszatértél a vadonba.":"Beléptél a Hollow Crypt katakombába."});
    this.scene.restart({dungeon:!this.inDungeon,floor:this.inDungeon?this.dungeonFloor+1:this.dungeonFloor});return;
   }
   this.emit({type:"log",text:"A portál túl messze van. Keresd a lila kaput."});
  }
  if(Phaser.Input.Keyboard.JustDown(this.keys.space)||Phaser.Input.Keyboard.JustDown(this.keys.e))this.basicAttack();
  if(Phaser.Input.Keyboard.JustDown(this.keys.q))this.castSkill("frostnova");
  if(Phaser.Input.Keyboard.JustDown(this.keys.r))this.castSkill("soulrend");
  /* --- projectiles --- */
  this.bolts=this.bolts.filter(b=>{
   b.life-=dt;b.x+=b.vx*dt;b.y+=b.vy*dt;b.dot.setPosition(b.x,b.y);
   if(b.target&&!b.target.dead&&Phaser.Math.Distance.Between(b.x,b.y,b.target.x,b.target.y-26)<30){
    const t=b.target,d=Math.max(1,Phaser.Math.Distance.Between(this.heroX,this.heroY,t.x,t.y));
    this.damageMob(t,b.damage,(t.x-this.heroX)/d,(t.y-this.heroY)/d,90);
    this.cp=Math.min(100,this.cp+5);this.emit({type:"player",hp:this.hp,cp:this.cp});
    const fx=this.add.circle(t.x,t.y-24,22,0x9bd5c5,.5).setDepth(93500);this.tweens.add({targets:fx,alpha:0,scale:1.8,duration:200,onComplete:()=>fx.destroy()});
    b.dot.destroy();return false;
   }
   if(b.life<=0){b.dot.destroy();return false;}
   return true;
  });
  /* --- enemies: knockback, aggro/chase/attack state machine, wandering --- */
  for(const m of this.mobs){
   if(m.dead)continue;
   if(m.kx||m.ky){this.slide(m,m.kx*dt,m.ky*dt,m.boss?26:MOB_RADIUS);const decay=Math.max(0,1-9*dt);m.kx*=decay;m.ky*=decay;if(Math.abs(m.kx)<4)m.kx=0;if(Math.abs(m.ky)<4)m.ky=0;}
   const d=Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y);
   const aggro=m.boss?480:300,reach=m.boss?70:56;
   let anim="enemy-idle-"+m.kind;
   if(d<aggro||m.hp<m.maxHp){
    if(d>reach){
     this.slide(m,(this.heroX-m.x)/d*m.speed*dt,0,m.boss?26:MOB_RADIUS);
     this.slide(m,0,(this.heroY-m.y)/d*m.speed*dt,m.boss?26:MOB_RADIUS);
     anim="enemy-walk-"+m.kind;
    }else if(time-m.lastAttack>1000){
     m.lastAttack=time;anim="enemy-attack-"+m.kind;
     m.body.play(anim,true);
     this.time.delayedCall(180,()=>{if(!m.dead&&Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y)<reach+26)this.hurtHero(m.damage);});
    }
    m.body.setFlipX(this.heroX<m.x);
   }else{
    if(time>m.wanderAt){m.wanderAt=time+Phaser.Math.Between(2400,4600);const a=Phaser.Math.FloatBetween(0,Math.PI*2),r=Phaser.Math.Between(0,74);m.wx=m.hx+Math.cos(a)*r;m.wy=m.hy+Math.sin(a)*r;}
    const wd=Phaser.Math.Distance.Between(m.wx,m.wy,m.x,m.y);
    if(wd>12){this.slide(m,(m.wx-m.x)/wd*m.speed*.32*dt,0,MOB_RADIUS);this.slide(m,0,(m.wy-m.y)/wd*m.speed*.32*dt,MOB_RADIUS);anim="enemy-walk-"+m.kind;m.body.setFlipX(m.wx<m.x);}
   }
   if(anim!=="enemy-attack-"+m.kind){
    const cur=m.body.anims.currentAnim?.key;
    const attackPlaying=cur==="enemy-attack-"+m.kind&&m.body.anims.isPlaying;
    if(!attackPlaying&&cur!==anim)m.body.play(anim,true);
   }
   m.root.setPosition(m.x,m.y);m.root.setDepth(m.y+10);
   const ring=m.root.list[1] as Phaser.GameObjects.Ellipse;
   ring.setStrokeStyle(2,0xc59b62,this.target===m?.9:0);
  }
  /* --- hero rendering --- */
  this.lungeX*=Math.max(0,1-14*dt);this.lungeY*=Math.max(0,1-14*dt);
  const attacking=this.hero.anims.isPlaying&&this.hero.anims.currentAnim?.key===this.a("attack");
  if(!attacking)this.hero.play(this.a(moving?"run":"idle"),true);
  this.hero.setFlipX(this.facing<0);
  this.hero.setPosition(this.heroX+this.lungeX,this.heroY+Math.sin(time/170)*1.5+this.lungeY);
  this.hero.setDepth(this.heroY+20);
  this.heroShadow.setPosition(this.heroX,this.heroY+8);this.heroShadow.setDepth(this.heroY+1);
  if(this.heroLight)this.heroLight.setPosition(this.heroX,this.heroY-26);
  /* --- ground loot pickup: walk over (or click) an item to take it; a full bag leaves it lying on the ground --- */
  for(const d of [...this.drops]){
   if(Phaser.Math.Distance.Between(this.heroX,this.heroY,d.x,d.y)>=34)continue;
   if(this.bagCount>=BAG_LIMIT){
    if(time-this.lastFullBagMsg>2600){this.lastFullBagMsg=time;this.emit({type:"log",text:"A hátizsákod tele van ("+BAG_LIMIT+") — a tárgy a földön marad: "+d.item.name});}
    if(this.pickupTarget===d)this.pickupTarget=null;
    continue;
   }
   const item=d.item;
   this.destroyDrop(d);
   this.emit({type:"loot",item});
  }
  /* --- CP regen pulse (same cadence as before) --- */
  if(time-this.lastPulse>180){this.lastPulse=time;this.cp=Math.min(100,this.cp+.18);this.emit({type:"player",hp:this.hp,cp:this.cp});}
 }
}
export default function PhaserWorld({form,onEvent,stats,skills}:Props){const host=useRef<HTMLDivElement>(null),game=useRef<Phaser.Game|null>(null),cb=useRef(onEvent);cb.current=onEvent;useEffect(()=>{if(!host.current)return;const scene=new AshenDepths(e=>cb.current(e),form,stats,skills);game.current=new Phaser.Game({type:Phaser.AUTO,parent:host.current,width:960,height:540,backgroundColor:"#090d0b",scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},render:{antialias:true,pixelArt:false,transparent:false},scene});const onStats=(event:Event)=>{const detail=(event as CustomEvent<{damage:number;maxHp:number;armor:number;skills:Record<string,number>}>).detail;game.current?.scene.getScene("AshenDepths")?.events.emit("stats-change",detail);};window.addEventListener("dread-stats",onStats);return()=>{window.removeEventListener("dread-stats",onStats);game.current?.destroy(true);game.current=null;};},[]);useEffect(()=>{game.current?.scene.getScene("AshenDepths")?.events.emit("form-change",form);},[form]);useEffect(()=>{game.current?.scene.getScene("AshenDepths")?.events.emit("stats-change",{...stats,skills});},[stats.damage,stats.maxHp,stats.armor,stats.level,stats.bagCount,skills]);return <div ref={host} className="phaser-host" aria-label="DREADWILD izometrikus akció-RPG világ"/>;}
