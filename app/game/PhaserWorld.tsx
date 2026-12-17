"use client";
import {useEffect,useRef} from "react";
import Phaser from "phaser";
import { ENEMY_ATLAS, HERO_ATLAS, HERO_SHEETS, HERO_SHEET_ANIMATIONS } from "@/lib/game-assets";
import { RARITY_COLORS, rollItem } from "@/lib/rpg";
import type { GearItem } from "@/lib/rpg";
import { TILE_W, TILE_H, GRID_W, GRID_H, WORLD_PX_W, WORLD_PX_H, cartToIso, isoToCart, screenDirToCart, mulberry32, tileHash, tileIndex, circleFree, hasLineOfSight, findPath } from "./iso";

export type GameEvent =
 | {type:"player";hp:number;cp:number}
 | {type:"kill";name:string}
 | {type:"loot";item?:GearItem}
 | {type:"log";text:string};
type WorldStats={damage:number;maxHp:number;armor:number;level?:number;bagCount?:number};
type Props={form:"sage"|"wolf";onEvent:(e:GameEvent)=>void;stats:WorldStats;skills:Record<string,number>};
type Mob={root:Phaser.GameObjects.Container;body:Phaser.GameObjects.Sprite;bar:Phaser.GameObjects.Graphics;label:Phaser.GameObjects.Text;x:number;y:number;hx:number;hy:number;hp:number;maxHp:number;name:string;speed:number;damage:number;kind:number;boss:boolean;dead:boolean;lastAttack:number;kx:number;ky:number;wanderAt:number;wx:number;wy:number};
/** A real item lying on the ground: glow + slot glyph in the world, D2-style name label floating above it. Positions are cartesian tile coords. */
type GroundDrop={root:Phaser.GameObjects.Container;glow:Phaser.GameObjects.Ellipse;label:Phaser.GameObjects.Text;item:GearItem;x:number;y:number};
type Bolt={dot:Phaser.GameObjects.Arc;target:Mob|null;x:number;y:number;damage:number;life:number};
type PropDef={tx:number;ty:number;kind:"tree"|"rock"|"wall"|"pillar"|"shrine"};
const SLOT_GLYPH:Record<GearItem["slot"],string>={weapon:"⚔",helm:"♜",armor:"▣",gloves:"♧",boots:"⌑",belt:"═",ring:"◉",amulet:"◇"};
const BAG_LIMIT=60;
const HERO_RADIUS=0.32;
const SPAWN={x:24.5,y:42.5};
const BOSS_POS={x:24.5,y:8.0};

/**
 * DREADWILD reboot — isometric ARPG core.
 *
 * The previous cores were top-down on a painted backdrop. This foundation is a
 * true 2:1 diamond-tile isometric world in the Diablo II / Red Stone Online
 * mould: the simulation runs in continuous cartesian tile coordinates (see
 * ./iso.ts) and is projected to screen space only for rendering, so clicks are
 * pixel-accurate in iso space, depth sorting follows the projected Y, and the
 * ground is a real tiled map (generated tile variants + decals baked into one
 * render texture) instead of a single painted image.
 *
 * Controls: click / tap-to-move with A* pathfinding, WASD, and — on touch
 * devices — a left-thumb virtual joystick. Combat, skills, ground loot with
 * floating rarity labels, the merchant/stall/arena systems in the React shell
 * and the lib/rpg.ts rules are unchanged; the GameEvent / CustomEvent
 * interface to page.tsx is identical to the previous core.
 */

/* ------------------------------------------------------------ map layout */
function isArena(tx:number,ty:number){return tx>=17&&tx<=31&&ty>=3&&ty<=13;}
function isPlaza(tx:number,ty:number){const dx=tx+0.5-SPAWN.x,dy=ty+0.5-SPAWN.y;return dx*dx+dy*dy<10;}
function isPath(tx:number,ty:number){
 const centre=24+Math.round(Math.sin(ty*0.35)*1.2);
 if(ty>=13&&Math.abs(tx-centre)<=1)return true;
 if(ty>=26&&ty<=28&&tx>=8&&tx<=23)return true;
 return false;
}
type MapData={blocked:Uint8Array;props:PropDef[]};
function buildMap():MapData{
 const blocked=new Uint8Array(GRID_W*GRID_H);
 const props:PropDef[]=[];
 const rng=mulberry32(0xd2ead);
 const block=(tx:number,ty:number)=>{if(tx>=0&&ty>=0&&tx<GRID_W&&ty<GRID_H)blocked[tileIndex(tx,ty)]=1;};
 // Border ring is solid ruined edge.
 for(let i=0;i<GRID_W;i++){block(i,0);block(i,GRID_H-1);block(0,i);block(GRID_W-1,i);}
 const propAt=(tx:number,ty:number,kind:PropDef["kind"])=>{props.push({tx,ty,kind});block(tx,ty);};
 // Sparse ruins/trees along the border ring itself.
 for(let i=2;i<GRID_W-2;i++){
  if(rng()<0.4)propAt(i,0,rng()<0.4?"wall":rng()<0.5?"tree":"rock");
  if(rng()<0.4)propAt(i,GRID_H-1,rng()<0.4?"wall":rng()<0.5?"tree":"rock");
  if(rng()<0.4)propAt(0,i,rng()<0.45?"wall":"rock");
  if(rng()<0.4)propAt(GRID_W-1,i,rng()<0.45?"wall":"rock");
 }
 // Boss arena: corner pillars and two broken wall segments on the north edge.
 propAt(17,3,"pillar");propAt(31,3,"pillar");propAt(17,13,"pillar");propAt(31,13,"pillar");
 propAt(20,3,"wall");propAt(28,3,"wall");
 // Respawn shrine next to the spawn plaza.
 propAt(23,40,"shrine");
 // Scattered wilderness props, kept off the road / arena / plaza and spread out.
 let placed=0,guard=0;
 while(placed<46&&guard++<600){
  const tx=2+Math.floor(rng()*(GRID_W-4)),ty=2+Math.floor(rng()*(GRID_H-4));
  if(blocked[tileIndex(tx,ty)]||isPath(tx,ty)||isArena(tx,ty)||isPlaza(tx,ty))continue;
  if(props.some(p=>Math.abs(p.tx-tx)<2&&Math.abs(p.ty-ty)<2))continue;
  const r=rng();
  propAt(tx,ty,r<0.45?"tree":r<0.8?"rock":"wall");
  placed++;
 }
 return{blocked,props};
}
const MAP=buildMap();

class IsoDepths extends Phaser.Scene{
 hero!:Phaser.GameObjects.Sprite;
 heroShadow!:Phaser.GameObjects.Image;
 heroLight!:Phaser.GameObjects.Image;
 heroX=SPAWN.x;heroY=SPAWN.y;hp=180;cp=35;form:"sage"|"wolf"="sage";
 facing=1;lungeX=0;lungeY=0;
 mobs:Mob[]=[];drops:GroundDrop[]=[];bolts:Bolt[]=[];
 target:Mob|null=null;pickupTarget:GroundDrop|null=null;
 path:{x:number;y:number}[]=[];pathGoal:{x:number;y:number}|null=null;repathAt=0;
 heroLevel=1;bagCount=0;lastFullBagMsg=0;
 keys:Record<string,Phaser.Input.Keyboard.Key>|null=null;cursors:Phaser.Types.Input.Keyboard.CursorKeys|null=null;
 lastAttack=0;lastPulse=0;damageBonus=0;maxHp=180;armor=0;skillLevels:Record<string,number>={};
 damageMultiplier=1;damageReduction=0;emit:(e:GameEvent)=>void;
 dmgPool:Phaser.GameObjects.Text[]=[];dmgIdx=0;
 // Touch controls: dynamic left-thumb joystick + tap detection.
 joyGraphics!:Phaser.GameObjects.Graphics;
 joyActive=false;joyId=-1;joyBase={x:0,y:0};joyVec={x:0,y:0};
 downState=new Map<number,{x:number;y:number;t:number;touch:boolean;candidate:"joy"|"tap"}>();
 constructor(emit:(e:GameEvent)=>void,form:"sage"|"wolf",stats:WorldStats,skills:Record<string,number>){super("DreadwildIso");this.emit=emit;this.form=form;this.damageBonus=stats.damage;this.maxHp=stats.maxHp;this.armor=stats.armor;this.skillLevels=skills;this.hp=stats.maxHp;this.heroLevel=stats.level||1;this.bagCount=stats.bagCount||0;}
 preload(){
  this.load.spritesheet(HERO_ATLAS.key,HERO_ATLAS.url,{frameWidth:HERO_ATLAS.frameWidth,frameHeight:HERO_ATLAS.frameHeight});
  for(const sheet of Object.values(HERO_SHEETS))this.load.spritesheet(sheet.key,sheet.url,{frameWidth:sheet.frameWidth,frameHeight:sheet.frameHeight});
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
  this.cameras.main.setBackgroundColor("#070807");
  this.makeTileTextures();
  this.makePropTextures();
  this.makeDecalTextures();
  this.buildGround();
  this.buildProps();
  this.heroShadow=this.add.image(0,0,"shadow-blob").setDisplaySize(52,20).setAlpha(.55).setDepth(1);
  this.hero=this.makeHero();this.add.existing(this.hero);
  this.spawnMobs();
  this.addAtmosphere();
  for(let i=0;i<24;i++){const t=this.add.text(0,0,"",{fontFamily:"Georgia",fontSize:"15px",color:"#f3d9a4",stroke:"#0a0503",strokeThickness:4}).setOrigin(.5).setDepth(95000).setVisible(false);this.dmgPool.push(t);}
  const cam=this.cameras.main;
  cam.setBounds(0,0,WORLD_PX_W,WORLD_PX_H);
  cam.setLerp(.12,.12);cam.setDeadzone(60,40);cam.roundPixels=true;
  cam.startFollow(this.hero,true);
  const sp=cartToIso(this.heroX,this.heroY);cam.centerOn(sp.x,sp.y);
  if(this.input.keyboard){
   this.cursors=this.input.keyboard.createCursorKeys();
   this.keys=this.input.keyboard.addKeys({w:Phaser.Input.Keyboard.KeyCodes.W,a:Phaser.Input.Keyboard.KeyCodes.A,s:Phaser.Input.Keyboard.KeyCodes.S,d:Phaser.Input.Keyboard.KeyCodes.D,space:Phaser.Input.Keyboard.KeyCodes.SPACE,q:Phaser.Input.Keyboard.KeyCodes.Q,e:Phaser.Input.Keyboard.KeyCodes.E,r:Phaser.Input.Keyboard.KeyCodes.R}) as Record<string,Phaser.Input.Keyboard.Key>;
  }
  this.input.mouse?.disableContextMenu();
  this.joyGraphics=this.add.graphics().setScrollFactor(0).setDepth(99996);
  this.input.on("pointerdown",(p:Phaser.Input.Pointer)=>{
   if(p.wasTouch){
    // Touch: resolve on release — a drag starting in the left 45% becomes the
    // joystick, a short tap anywhere issues a move / attack / pickup command.
    this.downState.set(p.id,{x:p.x,y:p.y,t:this.time.now,touch:true,candidate:p.x<this.scale.width*0.45?"joy":"tap"});
    return;
   }
   this.issueCommand(p);
  });
  this.input.on("pointermove",(p:Phaser.Input.Pointer)=>{
   const st=this.downState.get(p.id);if(!st||!st.touch)return;
   if(!this.joyActive&&st.candidate==="joy"&&Math.hypot(p.x-st.x,p.y-st.y)>18){
    this.joyActive=true;this.joyId=p.id;this.joyBase={x:st.x,y:st.y};
    this.path=[];this.pathGoal=null;this.target=null;this.pickupTarget=null;
   }
   if(this.joyActive&&p.id===this.joyId){
    const dx=p.x-this.joyBase.x,dy=p.y-this.joyBase.y;
    const d=Math.hypot(dx,dy),max=52,s=d>max?max/d:1;
    this.joyVec={x:dx*s/52,y:dy*s/52};
    this.drawJoystick();
   }
  });
  const endPointer=(p:Phaser.Input.Pointer)=>{
   const st=this.downState.get(p.id);this.downState.delete(p.id);
   if(this.joyActive&&p.id===this.joyId){this.joyActive=false;this.joyVec={x:0,y:0};this.joyGraphics.clear();return;}
   if(st&&st.touch&&this.time.now-st.t<400&&Math.hypot(p.x-st.x,p.y-st.y)<=18)this.issueCommand(p);
  };
  this.input.on("pointerup",endPointer);
  this.input.on("pointerupoutside",endPointer);
  const handler=()=>this.basicAttack();const skillHandler=(event:Event)=>this.castSkill((event as CustomEvent<{id:string}>).detail?.id||"");const potionHandler=(event:Event)=>this.drinkPotion((event as CustomEvent<{kind:"health"|"mana"}>).detail?.kind||"health");window.addEventListener("dread-attack",handler);window.addEventListener("dread-skill",skillHandler);window.addEventListener("dread-potion",potionHandler);this.events.once("shutdown",()=>{window.removeEventListener("dread-attack",handler);window.removeEventListener("dread-skill",skillHandler);window.removeEventListener("dread-potion",potionHandler);});
  this.events.on("form-change",(f:"sage"|"wolf")=>{if(f!==this.form){this.form=f;this.rebuildHero();this.emit({type:"player",hp:this.hp,cp:this.cp});}});
  this.events.on("stats-change",(v:{damage:number;maxHp:number;armor:number;skills:Record<string,number>;level?:number;bagCount?:number})=>{this.damageBonus=v.damage;this.maxHp=v.maxHp;this.armor=v.armor;this.skillLevels=v.skills;if(typeof v.level==="number")this.heroLevel=v.level;if(typeof v.bagCount==="number")this.bagCount=v.bagCount;this.hp=Math.min(this.hp,this.maxHp);this.emit({type:"player",hp:this.hp,cp:this.cp});});
  this.emit({type:"player",hp:this.hp,cp:this.cp});
  this.emit({type:"log",text:"Kattints vagy érints a mozgáshoz, kattints ellenfélre a támadáshoz. Telefonon a bal oldali joystick is működik."});
 }
 drawJoystick(){
  const g=this.joyGraphics;g.clear();
  g.fillStyle(0x000000,.35);g.fillCircle(this.joyBase.x,this.joyBase.y,52);
  g.lineStyle(2,0xc59b62,.65);g.strokeCircle(this.joyBase.x,this.joyBase.y,52);
  g.fillStyle(0xc59b62,.55);g.fillCircle(this.joyBase.x+this.joyVec.x*34,this.joyBase.y+this.joyVec.y*34,23);
 }
 /* ------------------------------------------------------- texture factory */
 diamond(g:Phaser.GameObjects.Graphics,fill:number,speckleSeed:number){
  const pts=[{x:32,y:1},{x:63,y:16},{x:32,y:31},{x:1,y:16}];
  g.fillStyle(fill,1);g.fillPoints(pts,true);
  const rng=mulberry32(speckleSeed);
  for(let i=0;i<26;i++){
   let a=0,b=0,tries=0;
   do{a=rng()*2-1;b=rng()*2-1;}while(Math.abs(a)+Math.abs(b)>0.92&&++tries<8);
   g.fillStyle(rng()<0.6?0x000000:0xfff2d8,0.05+rng()*0.09);
   g.fillRect(32+a*29,16+b*13.5,2,1.4);
  }
  g.lineStyle(1,0x000000,.22);g.strokePoints(pts,true);
  g.lineStyle(1,0xffffff,.045);g.lineBetween(1,16,32,1);g.lineBetween(32,1,63,16);
 }
 makeTileTextures(){
  if(this.textures.exists("tile-dirt-0"))return;
  const dirt=[0x2b2721,0x2e2a23,0x332c22,0x27241f,0x38312a,0x2a2521];
  dirt.forEach((c,i)=>{const g=this.add.graphics();this.diamond(g,c,100+i*17);g.generateTexture("tile-dirt-"+i,TILE_W,TILE_H);g.destroy();});
  [0x3d3428,0x413729].forEach((c,i)=>{
   const g=this.add.graphics();this.diamond(g,c,300+i*23);
   g.fillStyle(0xd8c9a3,.07);g.fillEllipse(32,16,34,15);
   g.fillStyle(0x000000,.1);g.fillEllipse(14,20,12,5);g.fillEllipse(49,11,10,4);
   g.generateTexture("tile-path-"+i,TILE_W,TILE_H);g.destroy();
  });
  [0x35322c,0x3a372f,0x302d28].forEach((c,i)=>{
   const g=this.add.graphics();this.diamond(g,c,500+i*29);
   g.lineStyle(1,0x000000,.3);g.lineBetween(32,1,32,31);g.lineBetween(1,16,63,16);
   g.lineStyle(1,0xffffff,.05);g.strokePoints([{x:32,y:5},{x:58,y:16},{x:32,y:27},{x:6,y:16}],true);
   g.generateTexture("tile-stone-"+i,TILE_W,TILE_H);g.destroy();
  });
  const g=this.add.graphics();this.diamond(g,0x17150f,900);g.generateTexture("tile-edge",TILE_W,TILE_H);g.destroy();
 }
 makeDecalTextures(){
  if(this.textures.exists("decal-crack"))return;
  let g=this.add.graphics();
  g.lineStyle(1.4,0x0c0a08,.5);g.beginPath();g.moveTo(2,10);g.lineTo(12,13);g.lineTo(20,9);g.lineTo(31,14);g.lineTo(40,11);g.strokePath();
  g.lineStyle(1,0x0c0a08,.35);g.beginPath();g.moveTo(20,9);g.lineTo(24,17);g.strokePath();
  g.generateTexture("decal-crack",44,22);g.destroy();
  g=this.add.graphics();
  for(let i=0;i<6;i++){g.fillStyle(i%2?0x171410:0x4a4438,.5);g.fillCircle(4+((i*13)%30),5+((i*7)%12),1.6+(i%3));}
  g.generateTexture("decal-pebbles",40,20);g.destroy();
  g=this.add.graphics();
  g.fillStyle(0x0a0908,.16);g.fillEllipse(24,11,46,20);
  g.generateTexture("decal-ash",48,22);g.destroy();
  g=this.add.graphics();
  g.lineStyle(2,0x191d15,.85);g.lineBetween(6,20,4,6);g.lineBetween(12,20,13,3);g.lineBetween(18,20,21,7);g.lineBetween(24,20,24,5);
  g.lineStyle(1.4,0x232a1e,.8);g.lineBetween(9,20,8,10);g.lineBetween(27,20,29,9);
  g.generateTexture("decal-tuft",32,22);g.destroy();
  g=this.add.graphics();
  g.lineStyle(2.4,0x9a917e,.75);g.lineBetween(4,14,20,8);g.lineBetween(16,16,30,10);
  g.fillStyle(0x9a917e,.75);g.fillCircle(4,14,2.6);g.fillCircle(30,10,2.4);
  g.generateTexture("decal-bones",34,20);g.destroy();
  // Soft radial blob used for every actor / prop shadow.
  if(!this.textures.exists("shadow-blob")){
   const t=this.textures.createCanvas("shadow-blob",64,32);
   if(t){const c=t.getContext();const gr=c.createRadialGradient(32,16,2,32,16,30);gr.addColorStop(0,"rgba(0,0,0,0.85)");gr.addColorStop(1,"rgba(0,0,0,0)");c.fillStyle=gr;c.fillRect(0,0,64,32);t.refresh();}
  }
 }
 makePropTextures(){
  if(this.textures.exists("prop-tree"))return;
  let g=this.add.graphics();
  // Dead tree: dark trunk, bare branches, sparse corpse-foliage.
  g.fillStyle(0x2e2820,1);g.fillTriangle(36,124,41,34,47,124);
  g.lineStyle(6,0x27231c,1);g.lineBetween(41,52,16,22);g.lineBetween(42,44,66,14);g.lineBetween(41,60,34,6);
  g.lineStyle(2.4,0x5d4c34,.85);g.lineBetween(20,28,6,16);g.lineBetween(62,20,76,8);
  g.fillStyle(0x232b21,.92);g.fillEllipse(26,20,46,20);g.fillEllipse(56,14,50,22);g.fillEllipse(41,4,38,15);
  g.fillStyle(0x39402f,.75);g.fillEllipse(38,12,30,12);
  g.generateTexture("prop-tree",84,128);g.destroy();
  g=this.add.graphics();
  // Rock cluster.
  g.fillStyle(0x3a3a34,1);g.fillPoints([{x:4,y:44},{x:14,y:20},{x:34,y:8},{x:54,y:18},{x:62,y:44}],true);
  g.fillStyle(0x4b4a41,1);g.fillPoints([{x:14,y:20},{x:34,y:8},{x:44,y:24},{x:26,y:32}],true);
  g.fillStyle(0x5d594c,.85);g.fillPoints([{x:24,y:16},{x:34,y:8},{x:40,y:18},{x:30,y:24}],true);
  g.fillStyle(0x2c2c27,1);g.fillEllipse(52,40,20,10);
  g.generateTexture("prop-rock",64,48);g.destroy();
  g=this.add.graphics();
  // Broken ruin wall: an isometric box with lit top face.
  g.fillStyle(0x332f28,1);g.fillPoints([{x:2,y:14},{x:34,y:26},{x:34,y:50},{x:2,y:38}],true);
  g.fillStyle(0x3e3a32,1);g.fillPoints([{x:34,y:26},{x:66,y:14},{x:66,y:38},{x:34,y:50}],true);
  g.fillStyle(0x4c463c,1);g.fillPoints([{x:34,y:2},{x:66,y:14},{x:34,y:26},{x:2,y:14}],true);
  g.lineStyle(1,0x14120e,.5);g.lineBetween(2,26,34,38);g.lineBetween(34,38,66,26);g.lineBetween(18,20,18,44);g.lineBetween(50,20,50,44);
  g.generateTexture("prop-wall",68,52);g.destroy();
  g=this.add.graphics();
  // Ruin pillar.
  g.fillStyle(0x2e2b25,1);g.fillRect(8,92,32,10);
  g.fillStyle(0x4a463c,1);g.fillRect(14,26,20,68);
  g.fillStyle(0x35322b,1);g.fillRect(14,26,7,68);
  g.fillStyle(0x5a5445,1);g.fillRect(29,26,5,68);
  g.fillStyle(0x554e3f,1);g.fillRect(9,14,30,12);
  g.lineStyle(1,0x171410,.55);g.lineBetween(18,40,30,52);g.lineBetween(30,52,22,66);
  g.generateTexture("prop-pillar",48,104);g.destroy();
  g=this.add.graphics();
  // Respawn shrine: stone ring and a rune-carved standing stone.
  g.fillStyle(0x3a362e,1);g.fillEllipse(36,72,66,22);
  g.fillStyle(0x24221c,1);g.fillEllipse(36,72,44,14);
  g.fillStyle(0x4a4438,1);g.fillTriangle(24,74,30,14,46,70);
  g.fillStyle(0x5a5344,1);g.fillTriangle(30,14,46,70,38,72);
  g.lineStyle(2,0xc59b62,.9);g.lineBetween(33,30,37,44);g.lineBetween(37,44,32,52);g.lineBetween(32,52,39,58);
  g.generateTexture("prop-shrine",72,84);g.destroy();
 }
 /* ------------------------------------------------------------ world build */
 /** Ground: one render texture — tiled diamonds with per-tile variation, road, stone arena, decals and prop shadows baked in. No single painted backdrop, no checkerboard. */
 buildGround(){
  this.add.rectangle(WORLD_PX_W/2,WORLD_PX_H/2,WORLD_PX_W,WORLD_PX_H,0x070807).setDepth(-100);
  const rt=this.add.renderTexture(0,0,WORLD_PX_W,WORLD_PX_H).setOrigin(0,0).setDepth(-10);
  for(let ty=0;ty<GRID_H;ty++){
   for(let tx=0;tx<GRID_W;tx++){
    const c=cartToIso(tx+0.5,ty+0.5);
    const border=tx===0||ty===0||tx===GRID_W-1||ty===GRID_H-1;
    let key:string;
    if(border)key="tile-edge";
    else if(isArena(tx,ty))key="tile-stone-"+Math.floor(tileHash(tx,ty)*3);
    else if(isPath(tx,ty)||isPlaza(tx,ty))key="tile-path-"+Math.floor(tileHash(tx,ty)*2);
    else key="tile-dirt-"+Math.floor(tileHash(tx,ty)*6);
    rt.draw(key,c.x-TILE_W/2,c.y-TILE_H/2);
   }
  }
  const rng=mulberry32(0xdec41);
  const decalKeys=["decal-crack","decal-pebbles","decal-ash","decal-tuft","decal-bones"];
  const tmp=this.add.image(0,0,decalKeys[0]).setVisible(false);
  for(let i=0;i<170;i++){
   const tx=1+Math.floor(rng()*(GRID_W-2)),ty=1+Math.floor(rng()*(GRID_H-2));
   if(MAP.blocked[tileIndex(tx,ty)]||isArena(tx,ty))continue;
   const c=cartToIso(tx+rng(),ty+rng());
   tmp.setTexture(decalKeys[Math.floor(rng()*decalKeys.length)]);
   tmp.setPosition(c.x,c.y).setRotation(rng()<0.5?0:Math.PI).setAlpha(0.55+rng()*0.4).setVisible(true);
   rt.draw(tmp);
  }
  tmp.destroy();
  // Soft shadows baked under every prop base.
  const sh=this.add.image(0,0,"shadow-blob").setVisible(false);
  for(const p of MAP.props){
   const c=cartToIso(p.tx+0.5,p.ty+1);
   sh.setPosition(c.x,c.y-4).setDisplaySize(p.kind==="tree"?76:64,24).setAlpha(.5).setVisible(true);
   rt.draw(sh);
  }
  sh.destroy();
  rt.setVisible(true);
 }
 buildProps(){
  for(const p of MAP.props){
   const base=cartToIso(p.tx+0.5,p.ty+1);
   const img=this.add.image(base.x,base.y,"prop-"+p.kind).setOrigin(0.5,1);
   img.setDepth(base.y);
   if(p.kind==="shrine"){
    const glow=this.add.image(base.x,base.y-52,"shadow-blob").setDisplaySize(90,90).setTint(0xffb060).setAlpha(.16).setBlendMode(Phaser.BlendModes.ADD).setDepth(base.y+1);
    this.tweens.add({targets:glow,alpha:{from:.1,to:.22},yoyo:true,repeat:-1,duration:1400,ease:"Sine.easeInOut"});
   }
  }
 }
 /** Dark, foggy Diablo-style mood: vignette, drifting fog and a warm light that follows the hero. */
 addAtmosphere(){
  if(!this.textures.exists("d2-vignette")){const t=this.textures.createCanvas("d2-vignette",512,320);if(t){const c=t.getContext();const g=c.createRadialGradient(256,160,60,256,160,290);g.addColorStop(0,"rgba(0,0,0,0)");g.addColorStop(.55,"rgba(4,3,3,.35)");g.addColorStop(1,"rgba(2,1,1,.92)");c.fillStyle=g;c.fillRect(0,0,512,320);t.refresh();}}
  if(!this.textures.exists("d2-fog")){const t=this.textures.createCanvas("d2-fog",256,256);if(t){const c=t.getContext();const g=c.createRadialGradient(128,128,0,128,128,128);g.addColorStop(0,"rgba(255,255,255,.55)");g.addColorStop(1,"rgba(255,255,255,0)");c.fillStyle=g;c.fillRect(0,0,256,256);t.refresh();}}
  if(!this.textures.exists("d2-light")){const t=this.textures.createCanvas("d2-light",256,256);if(t){const c=t.getContext();const g=c.createRadialGradient(128,128,0,128,128,128);g.addColorStop(0,"rgba(255,176,96,.6)");g.addColorStop(.5,"rgba(200,110,50,.2)");g.addColorStop(1,"rgba(120,50,20,0)");c.fillStyle=g;c.fillRect(0,0,256,256);t.refresh();}}
  const rng=mulberry32(0xf06);
  for(let i=0;i<9;i++){
   const c=cartToIso(4+rng()*40,4+rng()*40);
   const fog=this.add.image(c.x,c.y-40,"d2-fog").setScale(Phaser.Math.FloatBetween(2.6,4.6)).setAlpha(.1).setTint(0x9aa59c).setDepth(90000);
   this.tweens.add({targets:fog,x:fog.x+Phaser.Math.Between(-160,160),alpha:{from:.05,to:.14},yoyo:true,repeat:-1,duration:Phaser.Math.Between(12000,22000),ease:"Sine.easeInOut"});
  }
  const sp=cartToIso(this.heroX,this.heroY);
  this.heroLight=this.add.image(sp.x,sp.y-40,"d2-light").setBlendMode(Phaser.BlendModes.ADD).setAlpha(.3).setScale(2.4).setDepth(99990);
  this.tweens.add({targets:this.heroLight,alpha:{from:.22,to:.36},yoyo:true,repeat:-1,duration:520,ease:"Sine.easeInOut"});
  this.add.image(480,270,"d2-vignette").setScrollFactor(0).setDisplaySize(1120,640).setDepth(99999);
 }
 /* ------------------------------------------------------------------ hero */
 makeHero(){
  const sheet=HERO_SHEETS[this.form],has=this.textures.exists(sheet.key);
  const sp=cartToIso(this.heroX,this.heroY);
  const hero=has?this.add.sprite(sp.x,sp.y,sheet.key,0).setOrigin(.5,sheet.originY).setScale(sheet.scale):this.add.sprite(sp.x,sp.y,"hero-rogue",0).setOrigin(.5,.94).setScale(1.22);
  hero.play(this.a("idle"));
  if(this.form==="wolf")hero.setTint(0xc58b86);
  hero.setDepth(sp.y+2);
  return hero;
 }
 rebuildHero(){this.hero.destroy();this.hero=this.makeHero();this.cameras.main.startFollow(this.hero,true);}
 heroSpeed(){return this.form==="wolf"?5.3:4.6;}
 attackRange(){return this.form==="wolf"?1.6:6.5;}
 drinkPotion(kind:"health"|"mana"){if(kind==="health"){this.hp=Math.min(this.maxHp,this.hp+Math.floor(this.maxHp*.45));this.emit({type:"log",text:"Életerő ital felhasználva."});}else{this.cp=Math.min(100,this.cp+45);this.emit({type:"log",text:"Töltet ital felhasználva."});}this.emit({type:"player",hp:this.hp,cp:this.cp});}
 /* -------------------------------------------------------------- movement */
 walkable(cx:number,cy:number,r:number){return circleFree(MAP.blocked,cx,cy,r);}
 /** Axis-separated sliding in cartesian tile space; mutates the point, returns true if it moved. */
 slide(e:{x:number;y:number},dx:number,dy:number,r:number){
  let moved=false;
  if(dx!==0&&this.walkable(e.x+dx,e.y,r)){e.x+=dx;moved=true;}
  if(dy!==0&&this.walkable(e.x,e.y+dy,r)){e.y+=dy;moved=true;}
  return moved;
 }
 /** A* path with line-of-sight smoothing, stored as cart waypoints. */
 setPathTo(tx:number,ty:number){
  const raw=findPath(MAP.blocked,this.heroX,this.heroY,tx,ty);
  if(!raw){this.path=[];this.pathGoal=null;return;}
  const pts=[{x:this.heroX,y:this.heroY},...raw];
  // The final waypoint is the exact requested point, not just the tile centre.
  pts[pts.length-1]={x:tx,y:ty};
  const smooth:typeof pts=[];
  let anchor=0;
  while(anchor<pts.length-1){
   let far=anchor+1;
   for(let i=pts.length-1;i>anchor+1;i--){
    if(hasLineOfSight(MAP.blocked,pts[anchor].x,pts[anchor].y,pts[i].x,pts[i].y,HERO_RADIUS)){far=i;break;}
   }
   smooth.push(pts[far]);anchor=far;
  }
  this.path=smooth;this.pathGoal={x:tx,y:ty};
 }
 /** One input command (mouse click or resolved touch tap) at a pointer. */
 issueCommand(p:Phaser.Input.Pointer){
  const wp=this.cameras.main.getWorldPoint(p.x,p.y);
  const cart=isoToCart(wp.x,wp.y);
  // Ground items first: clicking the item or its floating label walks over to it.
  let drop:GroundDrop|null=null,dropD=56;
  for(const d of this.drops){
   const s=cartToIso(d.x,d.y);
   const dist=Phaser.Math.Distance.Between(wp.x,wp.y,s.x,s.y-6);
   const labelDist=(Math.abs(wp.x-s.x)<=d.label.width/2+10&&Math.abs(wp.y-d.label.y)<=13)?0:999;
   const eff=Math.min(dist,labelDist);
   if(eff<dropD){dropD=eff;drop=d;}
  }
  if(drop){this.pickupTarget=drop;this.target=null;this.setPathTo(drop.x,drop.y);return;}
  let best:Mob|null=null,bestD=64;
  for(const m of this.mobs){if(m.dead)continue;const s=cartToIso(m.x,m.y);const d=Phaser.Math.Distance.Between(wp.x,wp.y,s.x,s.y-30);if(d<bestD){bestD=d;best=m;}}
  if(best){this.target=best;this.pickupTarget=null;this.path=[];this.pathGoal=null;}
  else{
   this.target=null;this.pickupTarget=null;
   const tx=Phaser.Math.Clamp(cart.x,1.2,GRID_W-1.2),ty=Phaser.Math.Clamp(cart.y,1.2,GRID_H-1.2);
   this.setPathTo(tx,ty);
   const ripple=this.add.circle(wp.x,wp.y,5,0xc59b62,0).setStrokeStyle(2,0xd8bc84,.9).setDepth(3);
   this.tweens.add({targets:ripple,scaleX:2.6,scaleY:1.4,alpha:0,duration:300,onComplete:()=>ripple.destroy()});
  }
 }
 /* ------------------------------------------------------------------ mobs */
 spawnMobs(){
  const defs=[{name:"Rotfang",kind:0,hp:72,speed:2.6,damage:7},{name:"Mire Stalker",kind:1,hp:92,speed:2.3,damage:9},{name:"Ash Brute",kind:2,hp:170,speed:1.7,damage:15},{name:"Grave Warden",kind:3,hp:245,speed:2.0,damage:18}];
  const rng=mulberry32(0x5eed);
  for(let i=0;i<13;i++){
   const d=defs[i%4];let x=SPAWN.x,y=SPAWN.y,tries=0;
   do{x=3+rng()*42;y=3+rng()*42;tries++;}
   while(tries<40&&(Phaser.Math.Distance.Between(x,y,SPAWN.x,SPAWN.y)<7||!this.walkable(x,y,0.4)||isArena(Math.floor(x),Math.floor(y))));
   this.makeMob(d.name,d.kind,d.hp,d.speed,d.damage,x,y,false);
  }
  // Two wardens guard the arena, and the Hollow King waits inside it.
  this.makeMob("Grave Warden",3,245,2.0,18,20.5,10.5,false);
  this.makeMob("Grave Warden",3,245,2.0,18,29.5,10.5,false);
  this.makeMob("THE HOLLOW KING",3,920,1.8,29,BOSS_POS.x,BOSS_POS.y,true);
 }
 makeMob(name:string,kind:number,hp:number,speed:number,damage:number,x:number,y:number,boss:boolean){
  const s=cartToIso(x,y);
  const root=this.add.container(s.x,s.y);root.setDepth(s.y);
  const shadow=this.add.image(0,3,"shadow-blob").setDisplaySize(boss?84:50,boss?28:17).setAlpha(.55);
  const ring=this.add.ellipse(0,3,boss?66:50,boss?22:17,0x000000,0).setStrokeStyle(2,0xc59b62,0);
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
 /** Diablo 2 ground loot: the item itself lies in the world — rarity glow on the dirt, slot glyph, and its name on a dark label above it. */
 spawnGroundItem(item:GearItem,x:number,y:number){
  const color=Phaser.Display.Color.HexStringToColor(RARITY_COLORS[item.rarity]).color;
  const s=cartToIso(x,y);
  const root=this.add.container(s.x,s.y);root.setDepth(s.y+4);
  const shadow=this.add.ellipse(0,3,26,9,0x000000,.5);
  const glow=this.add.ellipse(0,3,44,16,color,.26);
  const glyph=this.add.text(0,-8,SLOT_GLYPH[item.slot],{fontFamily:"Georgia",fontSize:"17px",color:RARITY_COLORS[item.rarity],stroke:"#060504",strokeThickness:4}).setOrigin(.5);
  root.add([shadow,glow,glyph]);
  this.tweens.add({targets:glow,alpha:{from:.15,to:.36},scaleX:{from:.92,to:1.08},yoyo:true,repeat:-1,duration:900,ease:"Sine.easeInOut"});
  const label=this.add.text(s.x,s.y-38,item.name,{fontFamily:"Georgia",fontSize:"12px",color:RARITY_COLORS[item.rarity],backgroundColor:"rgba(4,4,6,0.78)",padding:{x:7,y:3},stroke:"#000000",strokeThickness:3}).setOrigin(.5).setDepth(94000);
  this.drops.push({root,glow,label,item,x,y});
  this.layoutDropLabels();
 }
 /** Stack nearby labels upward so a pile of drops stays readable, like Diablo 2's label column. */
 layoutDropLabels(){
  const placed:{x:number;y:number;half:number}[]=[];
  const sorted=[...this.drops].sort((a,b)=>a.y-b.y||a.x-b.x);
  for(const d of sorted){
   const s=cartToIso(d.x,d.y);
   const half=d.label.width/2+4;
   let ly=s.y-38,guard=0;
   while(guard++<48&&placed.some(p=>Math.abs(p.y-ly)<16&&Math.abs(p.x-s.x)<p.half+half))ly-=17;
   d.label.setPosition(s.x,ly);
   placed.push({x:s.x,y:ly,half});
  }
 }
 destroyDrop(d:GroundDrop){
  this.tweens.killTweensOf(d.glow);
  d.root.destroy();d.label.destroy();
  this.drops=this.drops.filter(x=>x!==d);
  if(this.pickupTarget===d)this.pickupTarget=null;
  this.layoutDropLabels();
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
  const m=(this.target&&!this.target.dead)?this.target:this.nearestEnemy(this.attackRange()+0.8);
  if(!m){this.emit({type:"log",text:"Nincs célpont a közelben."});return;}
  const dist=Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y);
  if(dist>this.attackRange()){this.target=m;this.path=[];this.pathGoal=null;return;}
  this.lastAttack=now;this.target=m;
  this.facing=m.x<this.heroX?-1:1;
  this.hero.play(this.a("attack"),true);
  if(this.form==="wolf"){
   const ms=cartToIso(m.x,m.y),hs=cartToIso(this.heroX,this.heroY);
   this.lungeX=(ms.x-hs.x)*.14;this.lungeY=(ms.y-hs.y)*.14;
   const slash=this.add.arc(ms.x,ms.y-26,30,205,340,false,0xe6d2a0,.8).setStrokeStyle(5,0xd5a47a).setDepth(ms.y+30);
   this.tweens.add({targets:slash,alpha:0,scale:1.5,duration:180,onComplete:()=>slash.destroy()});
   this.damageMob(m,this.basicDamage(),(m.x-this.heroX)/(dist||1),(m.y-this.heroY)/(dist||1),2.6);
   this.cp=Math.min(100,this.cp+5);this.emit({type:"player",hp:this.hp,cp:this.cp});
  }else{
   this.fireBolt(m,this.basicDamage());
  }
 }
 fireBolt(target:Mob,damage:number){
  const s=cartToIso(this.heroX,this.heroY);
  const dot=this.add.circle(s.x,s.y-36,7,0x9bd5c5).setStrokeStyle(2,0xe2e4bb).setDepth(94000);
  this.bolts.push({dot,target,x:this.heroX,y:this.heroY-0.4,damage,life:1.4});
 }
 castSkill(id:string){
  if(id==="emberbolt"){
   if(this.cp<8){this.emit({type:"log",text:"Nincs elég CP a Lángszilánkhoz."});return;}
   const m=(this.target&&!this.target.dead)?this.target:this.nearestEnemy(8);
   if(!m){this.emit({type:"log",text:"Nincs célpont a Lángszilánkhoz."});return;}
   this.cp-=8;this.hero.play(this.a("attack"),true);this.facing=m.x<this.heroX?-1:1;
   this.fireBolt(m,Math.floor(((27+this.damageBonus+(this.skillLevels.emberbolt||0)*9))*this.damageMultiplier*1.35));
   this.emit({type:"player",hp:this.hp,cp:this.cp});return;
  }
  if(id==="frostnova"){
   if(this.cp<20){this.emit({type:"log",text:"Nincs elég CP a Fagyrobbanáshoz."});return;}
   this.cp-=20;this.hero.play(this.a("attack"),true);
   const s=cartToIso(this.heroX,this.heroY);
   const ring=this.add.ellipse(s.x,s.y-6,30,15,0x79a9c5,.22).setStrokeStyle(4,0x9ccac8,.85).setDepth(93000);
   this.tweens.add({targets:ring,scaleX:7.2,scaleY:7.2,alpha:0,duration:420,onComplete:()=>ring.destroy()});
   for(const a of this.mobs){if(a.dead)continue;const d=Phaser.Math.Distance.Between(this.heroX,this.heroY,a.x,a.y);if(d<3.4)this.damageMob(a,Math.floor((38+(this.skillLevels.frostnova||0)*8)*this.damageMultiplier),(a.x-this.heroX)/(d||1),(a.y-this.heroY)/(d||1),3.6);}
   this.emit({type:"log",text:this.form==="wolf"?"Véres körkarmolás!":"Fagyott rúnakitörés!"});
   this.emit({type:"player",hp:this.hp,cp:this.cp});return;
  }
  if(id==="cleave"){
   const melee=this.mobs.filter(a=>!a.dead&&Phaser.Math.Distance.Between(this.heroX,this.heroY,a.x,a.y)<2.1);
   if(!melee.length){this.emit({type:"log",text:"Nincs ellenfél a közelben."});return;}
   this.hero.play(this.a("attack"),true);
   for(const a of melee){const d=Math.max(1,Phaser.Math.Distance.Between(this.heroX,this.heroY,a.x,a.y));this.damageMob(a,Math.floor((this.damageBonus+22+(this.skillLevels.cleave||0)*7)*this.damageMultiplier),(a.x-this.heroX)/d,(a.y-this.heroY)/d,2.8);}
   this.cp=Math.min(100,this.cp+4);this.emit({type:"log",text:"Hasító csapás!"});this.emit({type:"player",hp:this.hp,cp:this.cp});return;
  }
  if(id==="soulrend"){
   if(this.cp<15){this.emit({type:"log",text:"Nincs elég CP a Lélekszakításhoz."});return;}
   const m=(this.target&&!this.target.dead)?this.target:this.nearestEnemy(9);
   if(!m){this.emit({type:"log",text:"Nincs célpont a Lélekszakításhoz."});return;}
   this.cp-=15;this.target=m;this.path=[];this.pathGoal=null;
   const dist=Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y);
   if(dist>1.1){
    const dirX=(m.x-this.heroX)/dist,dirY=(m.y-this.heroY)/dist,travel=Math.max(0,dist-0.95);
    const steps=12;let sx=this.heroX,sy=this.heroY;
    for(let i=1;i<=steps;i++){const nx=this.heroX+dirX*travel*(i/steps),ny=this.heroY+dirY*travel*(i/steps);if(this.walkable(nx,ny,HERO_RADIUS)){sx=nx;sy=ny;}else break;}
    const hs=cartToIso(this.heroX,this.heroY);
    const trail=this.add.circle(hs.x,hs.y-24,16,0xb56d88,.4).setDepth(92000);
    this.tweens.add({targets:trail,alpha:0,scale:2,duration:280,onComplete:()=>trail.destroy()});
    this.heroX=sx;this.heroY=sy;this.facing=dirX<0?-1:1;
   }
   this.hero.play(this.a("attack"),true);
   const d2=Math.max(1,Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y));
   this.damageMob(m,Math.floor((54+(this.skillLevels.soulrend||0)*10+this.damageBonus)*this.damageMultiplier),(m.x-this.heroX)/d2,(m.y-this.heroY)/d2,3.1);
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
  const ms=cartToIso(m.x,m.y);
  this.spawnDamageNumber(ms.x,ms.y-58,damage);
  this.drawMobBar(m);
  if(m.hp>0)return;
  m.dead=true;m.root.setVisible(false);
  this.emit({type:"kill",name:m.name});
  if(this.target===m)this.target=null;
  if(m.boss||Math.random()<.78){
   let sx=m.x+Phaser.Math.FloatBetween(-.3,.3),sy=m.y+Phaser.Math.FloatBetween(-.2,.3);
   if(!this.walkable(sx,sy,0.2)){sx=m.x;sy=m.y;}
   this.spawnGroundItem(rollItem(this.heroLevel),sx,sy);
  }
  if(!m.boss)this.time.delayedCall(12000,()=>{
   m.x=m.hx;m.y=m.hy;m.hp=m.maxHp;m.dead=false;m.kx=0;m.ky=0;
   const s=cartToIso(m.x,m.y);m.root.setPosition(s.x,s.y);m.root.setDepth(s.y);m.root.setVisible(true);this.drawMobBar(m);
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
   this.hp=Math.ceil(this.maxHp*0.5);this.target=null;this.pickupTarget=null;this.path=[];this.pathGoal=null;
   this.heroX=SPAWN.x;this.heroY=SPAWN.y;
   const s=cartToIso(this.heroX,this.heroY);this.cameras.main.centerOn(s.x,s.y);
   this.emit({type:"log",text:"Elestél. A szentélyben térsz magadhoz — fél életerővel."});
   this.emit({type:"player",hp:this.hp,cp:this.cp});
  }
 }
 /* ---------------------------------------------------------------- update */
 update(time:number,delta:number){
  const dt=Math.min(delta,40)/1000;
  const speed=this.heroSpeed();
  let moving=false;
  /* --- direct input (WASD / arrows / joystick) overrides everything --- */
  let inX=0,inY=0;
  if(this.keys&&this.cursors){
   if(this.keys.a.isDown||this.cursors.left.isDown)inX-=1;
   if(this.keys.d.isDown||this.cursors.right.isDown)inX+=1;
   if(this.keys.w.isDown||this.cursors.up.isDown)inY-=1;
   if(this.keys.s.isDown||this.cursors.down.isDown)inY+=1;
  }
  const joyMag=Math.hypot(this.joyVec.x,this.joyVec.y);
  if(this.joyActive&&joyMag>0.12){inX=this.joyVec.x;inY=this.joyVec.y;}
  if(inX||inY){
   const dir=screenDirToCart(inX,inY);
   const scale=this.joyActive?Math.min(1,joyMag*1.15):1;
   const p={x:this.heroX,y:this.heroY};
   moving=this.slide(p,dir.x*speed*scale*dt,dir.y*speed*scale*dt,HERO_RADIUS);
   this.heroX=p.x;this.heroY=p.y;
   this.path=[];this.pathGoal=null;this.target=null;this.pickupTarget=null;
   const scr=cartToIso(this.heroX+dir.x,this.heroY+dir.y),cur=cartToIso(this.heroX,this.heroY);
   this.facing=scr.x<cur.x?-1:scr.x>cur.x?1:this.facing;
  }else if(this.target&&!this.target.dead){
   const m=this.target,d=Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y);
   if(d>this.attackRange()-0.15){
    if(!this.pathGoal||Phaser.Math.Distance.Between(this.pathGoal.x,this.pathGoal.y,m.x,m.y)>1.2||time>this.repathAt){
     this.setPathTo(m.x,m.y);this.repathAt=time+300;
    }
    moving=this.followPath(speed,dt);
    this.facing=m.x<this.heroX?-1:1;
   }else this.basicAttack();
  }else if(this.pickupTarget){
   const d=this.pickupTarget;
   if(Phaser.Math.Distance.Between(this.heroX,this.heroY,d.x,d.y)>0.8){
    if(!this.pathGoal||Phaser.Math.Distance.Between(this.pathGoal.x,this.pathGoal.y,d.x,d.y)>0.6)this.setPathTo(d.x,d.y);
    moving=this.followPath(speed,dt);
    this.facing=d.x<this.heroX?-1:1;
   }
  }else if(this.path.length){
   const wp=this.path[0];
   moving=this.followPath(speed,dt);
   if(wp)this.facing=wp.x<this.heroX?-1:wp.x>this.heroX?1:this.facing;
  }
  if(this.target&&this.target.dead)this.target=null;
  /* --- keys --- */
  if(this.keys){
   if(Phaser.Input.Keyboard.JustDown(this.keys.space)||Phaser.Input.Keyboard.JustDown(this.keys.e))this.basicAttack();
   if(Phaser.Input.Keyboard.JustDown(this.keys.q))this.castSkill("frostnova");
   if(Phaser.Input.Keyboard.JustDown(this.keys.r))this.castSkill("soulrend");
  }
  /* --- projectiles (homing-lite in cart space) --- */
  this.bolts=this.bolts.filter(b=>{
   b.life-=dt;
   const t=b.target;
   if(t&&!t.dead){
    const dx=t.x-b.x,dy=(t.y-0.4)-b.y,d=Math.hypot(dx,dy)||1,step=11*dt;
    if(d<0.6){
     const dd=Math.max(1,Phaser.Math.Distance.Between(this.heroX,this.heroY,t.x,t.y));
     this.damageMob(t,b.damage,(t.x-this.heroX)/dd,(t.y-this.heroY)/dd,1.4);
     this.cp=Math.min(100,this.cp+5);this.emit({type:"player",hp:this.hp,cp:this.cp});
     const ts=cartToIso(t.x,t.y);
     const fx=this.add.circle(ts.x,ts.y-24,22,0x9bd5c5,.5).setDepth(93500);this.tweens.add({targets:fx,alpha:0,scale:1.8,duration:200,onComplete:()=>fx.destroy()});
     b.dot.destroy();return false;
    }
    b.x+=dx/d*step;b.y+=dy/d*step;
    const bs=cartToIso(b.x,b.y);
    b.dot.setPosition(bs.x,bs.y-10);
   }
   if(b.life<=0){b.dot.destroy();return false;}
   return true;
  });
  /* --- enemies: knockback, aggro/chase/attack state machine, wandering --- */
  for(const m of this.mobs){
   if(m.dead)continue;
   if(m.kx||m.ky){const p={x:m.x,y:m.y};this.slide(p,m.kx*dt,m.ky*dt,m.boss?0.5:0.32);m.x=p.x;m.y=p.y;const decay=Math.max(0,1-9*dt);m.kx*=decay;m.ky*=decay;if(Math.abs(m.kx)<0.2)m.kx=0;if(Math.abs(m.ky)<0.2)m.ky=0;}
   const d=Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y);
   const aggro=m.boss?10:6.5,reach=m.boss?1.5:1.15;
   let anim="enemy-idle-"+m.kind;
   if(d<aggro||m.hp<m.maxHp){
    if(d>reach){
     const p={x:m.x,y:m.y};
     this.slide(p,(this.heroX-m.x)/d*m.speed*dt,(this.heroY-m.y)/d*m.speed*dt,m.boss?0.5:0.32);
     m.x=p.x;m.y=p.y;
     anim="enemy-walk-"+m.kind;
    }else if(time-m.lastAttack>1000){
     m.lastAttack=time;anim="enemy-attack-"+m.kind;
     m.body.play(anim,true);
     this.time.delayedCall(180,()=>{if(!m.dead&&Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y)<reach+0.6)this.hurtHero(m.damage);});
    }
    m.body.setFlipX(this.heroX<m.x);
   }else{
    if(time>m.wanderAt){m.wanderAt=time+Phaser.Math.Between(2400,4600);const a=Phaser.Math.FloatBetween(0,Math.PI*2),r=Phaser.Math.FloatBetween(0,2.2);const wx=m.hx+Math.cos(a)*r,wy=m.hy+Math.sin(a)*r;if(this.walkable(wx,wy,0.32)){m.wx=wx;m.wy=wy;}}
    const wd=Phaser.Math.Distance.Between(m.wx,m.wy,m.x,m.y);
    if(wd>0.25){const p={x:m.x,y:m.y};this.slide(p,(m.wx-m.x)/wd*m.speed*.35*dt,(m.wy-m.y)/wd*m.speed*.35*dt,0.32);m.x=p.x;m.y=p.y;anim="enemy-walk-"+m.kind;m.body.setFlipX(m.wx<m.x);}
   }
   if(anim!=="enemy-attack-"+m.kind){
    const cur=m.body.anims.currentAnim?.key;
    const attackPlaying=cur==="enemy-attack-"+m.kind&&m.body.anims.isPlaying;
    if(!attackPlaying&&cur!==anim)m.body.play(anim,true);
   }
   const ms=cartToIso(m.x,m.y);
   m.root.setPosition(ms.x,ms.y);m.root.setDepth(ms.y);
   const ring=m.root.list[1] as Phaser.GameObjects.Ellipse;
   ring.setStrokeStyle(2,0xc59b62,this.target===m?.9:0);
  }
  /* --- mob separation: no stacking on one tile --- */
  for(let i=0;i<this.mobs.length;i++){
   const a=this.mobs[i];if(a.dead)continue;
   for(let j=i+1;j<this.mobs.length;j++){
    const b=this.mobs[j];if(b.dead)continue;
    const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
    if(d>0.001&&d<0.8){
     const push=(0.8-d)/2,ux=dx/d,uy=dy/d;
     const pa={x:a.x-ux*push,y:a.y-uy*push},pb={x:b.x+ux*push,y:b.y+uy*push};
     if(this.walkable(pa.x,pa.y,0.32)){a.x=pa.x;a.y=pa.y;}
     if(this.walkable(pb.x,pb.y,0.32)){b.x=pb.x;b.y=pb.y;}
     const as=cartToIso(a.x,a.y);a.root.setPosition(as.x,as.y);a.root.setDepth(as.y);
     const bs=cartToIso(b.x,b.y);b.root.setPosition(bs.x,bs.y);b.root.setDepth(bs.y);
    }
   }
  }
  /* --- hero rendering --- */
  this.lungeX*=Math.max(0,1-14*dt);this.lungeY*=Math.max(0,1-14*dt);
  const attacking=this.hero.anims.isPlaying&&this.hero.anims.currentAnim?.key===this.a("attack");
  if(!attacking)this.hero.play(this.a(moving?"run":"idle"),true);
  this.hero.setFlipX(this.facing<0);
  const hs=cartToIso(this.heroX,this.heroY);
  this.hero.setPosition(hs.x+this.lungeX,hs.y+Math.sin(time/170)*1.5+this.lungeY);
  this.hero.setDepth(hs.y+2);
  this.heroShadow.setPosition(hs.x,hs.y+5);this.heroShadow.setDepth(hs.y-1);
  if(this.heroLight)this.heroLight.setPosition(hs.x,hs.y-40);
  /* --- ground loot pickup: walk over (or click) an item to take it; a full bag leaves it lying on the ground --- */
  for(const d of [...this.drops]){
   if(Phaser.Math.Distance.Between(this.heroX,this.heroY,d.x,d.y)>=0.85)continue;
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
 /** Follow the current A* waypoint list; returns true while moving. */
 followPath(speed:number,dt:number):boolean{
  const p={x:this.heroX,y:this.heroY};
  let moved=false;
  while(this.path.length){
   const wp=this.path[0];
   const d=Phaser.Math.Distance.Between(p.x,p.y,wp.x,wp.y);
   if(d<0.22){this.path.shift();continue;}
   const step=Math.min(d,speed*dt);
   const before={x:p.x,y:p.y};
   this.slide(p,(wp.x-p.x)/d*step,(wp.y-p.y)/d*step,HERO_RADIUS);
   moved=moved||p.x!==before.x||p.y!==before.y;
   if(!moved){this.path=[];this.pathGoal=null;}
   break;
  }
  if(!this.path.length)this.pathGoal=null;
  this.heroX=p.x;this.heroY=p.y;
  return moved;
 }
}
export default function PhaserWorld({form,onEvent,stats,skills}:Props){const host=useRef<HTMLDivElement>(null),game=useRef<Phaser.Game|null>(null),cb=useRef(onEvent);cb.current=onEvent;useEffect(()=>{if(!host.current)return;const scene=new IsoDepths(e=>cb.current(e),form,stats,skills);game.current=new Phaser.Game({type:Phaser.AUTO,parent:host.current,width:960,height:540,backgroundColor:"#070807",scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},render:{antialias:true,pixelArt:false,transparent:false},input:{activePointers:3},scene});const onStats=(event:Event)=>{const detail=(event as CustomEvent<{damage:number;maxHp:number;armor:number;skills:Record<string,number>}>).detail;game.current?.scene.getScene("DreadwildIso")?.events.emit("stats-change",detail);};window.addEventListener("dread-stats",onStats);return()=>{window.removeEventListener("dread-stats",onStats);game.current?.destroy(true);game.current=null;};},[]);useEffect(()=>{game.current?.scene.getScene("DreadwildIso")?.events.emit("form-change",form);},[form]);useEffect(()=>{game.current?.scene.getScene("DreadwildIso")?.events.emit("stats-change",{...stats,skills});},[stats.damage,stats.maxHp,stats.armor,stats.level,stats.bagCount,skills]);return <div ref={host} className="phaser-host" aria-label="DREADWILD izometrikus akció-RPG világ"/>;}
