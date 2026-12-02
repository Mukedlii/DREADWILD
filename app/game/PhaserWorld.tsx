"use client";
import {useEffect,useRef} from "react";
import Phaser from "phaser";
import { ENEMY_ATLAS, HERO_ATLAS, HERO_SHEETS, HERO_SHEET_ANIMATIONS, WORLD_ASSETS } from "@/lib/game-assets";

export type GameEvent =
 | {type:"player";hp:number;cp:number}
 | {type:"kill";name:string}
 | {type:"loot"}
 | {type:"log";text:string};
type Props={form:"sage"|"wolf";onEvent:(e:GameEvent)=>void;stats:{damage:number;maxHp:number;armor:number};skills:Record<string,number>};
type Mob={body:Phaser.GameObjects.Sprite;shadow:Phaser.GameObjects.Ellipse;ring:Phaser.GameObjects.Ellipse;bar:Phaser.GameObjects.Graphics;label:Phaser.GameObjects.Text;x:number;y:number;hp:number;maxHp:number;name:string;speed:number;damage:number;last:number;dead:boolean;kind:number};
type Drop={body:Phaser.GameObjects.Container;x:number;y:number};

const TW=64,TH=32,MAP=26,OX=832,OY=40;
const project=(x:number,y:number)=>({x:OX+(x-y)*.5,y:OY+(x+y)*.25});
const unproject=(x:number,y:number)=>{const a=(x-OX)*2,b=(y-OY)*4;return{x:(a+b)*.5,y:(b-a)*.5};};

class AshenDepths extends Phaser.Scene{
 hero!:Phaser.GameObjects.Sprite;
 heroShadow!:Phaser.GameObjects.Ellipse;
 heroLight!:Phaser.GameObjects.Image;
 heroX=MAP*TW/2;heroY=MAP*TH;hp=180;cp=35;form:"sage"|"wolf"="sage";
 mobs:Mob[]=[];drops:Drop[]=[];target:Mob|null=null;moveTo:{x:number;y:number}|null=null;inDungeon=false;dungeonFloor=1;portalX=MAP*TW/2;portalY=MAP*TH+108;
 keys!:Record<string,Phaser.Input.Keyboard.Key>;cursors!:Phaser.Types.Input.Keyboard.CursorKeys;
 lastAttack=0;lastPulse=0;pendingSkill=0;damageBonus=0;maxHp=180;armor=0;skillLevels:Record<string,number>={};damageMultiplier=1;damageReduction=0;emit:(e:GameEvent)=>void;attackFlash=0;
 constructor(emit:(e:GameEvent)=>void,form:"sage"|"wolf",stats:{damage:number;maxHp:number;armor:number},skills:Record<string,number>){super("AshenDepths");this.emit=emit;this.form=form;this.damageBonus=stats.damage;this.maxHp=stats.maxHp;this.armor=stats.armor;this.skillLevels=skills;this.hp=stats.maxHp;}
 init(data?:{dungeon?:boolean;floor?:number}){this.inDungeon=!!data?.dungeon;this.dungeonFloor=data?.floor||1;this.mobs=[];this.drops=[];this.target=null;this.moveTo=null;this.heroX=MAP*TW/2;this.heroY=MAP*TW;this.hp=Math.min(this.hp,this.maxHp);}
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
  this.drawWorld();
  // The painted environment already contains its architecture, ruins and foliage.\n  // Do not overlay the old flat geometric props on top of the artwork.
  this.drawPortal();
  this.hero=this.makeHero();this.add.existing(this.hero);
  this.heroShadow=this.add.ellipse(0,0,34,13,0x000000,.5);this.heroShadow.setDepth(2);
  this.hero.setDepth(20);
  this.spawnMobs();
  this.addAtmosphere();
  this.cameras.main.setBounds(0,0,1664,960);
  this.cameras.main.startFollow(this.hero,true,.09,.09);this.cameras.main.setZoom(.72);
  this.cursors=this.input.keyboard!.createCursorKeys();
  this.keys=this.input.keyboard!.addKeys({w:Phaser.Input.Keyboard.KeyCodes.W,a:Phaser.Input.Keyboard.KeyCodes.A,s:Phaser.Input.Keyboard.KeyCodes.S,d:Phaser.Input.Keyboard.KeyCodes.D,space:Phaser.Input.Keyboard.KeyCodes.SPACE,q:Phaser.Input.Keyboard.KeyCodes.Q,e:Phaser.Input.Keyboard.KeyCodes.E,r:Phaser.Input.Keyboard.KeyCodes.R,f:Phaser.Input.Keyboard.KeyCodes.F}) as Record<string,Phaser.Input.Keyboard.Key>;
  this.input.on("pointerdown",(p:Phaser.Input.Pointer)=>{
   const wp=this.cameras.main.getWorldPoint(p.x,p.y);
   const candidates=this.mobs.filter(m=>!m.dead).map(m=>({m,p:project(m.x,m.y)})).sort((a,b)=>Phaser.Math.Distance.Between(wp.x,wp.y,a.p.x,a.p.y)-Phaser.Math.Distance.Between(wp.x,wp.y,b.p.x,b.p.y));
   const nearest=candidates[0];
   if(nearest&&Phaser.Math.Distance.Between(wp.x,wp.y,nearest.p.x,nearest.p.y)<48){this.target=nearest.m;this.moveTo={x:nearest.m.x,y:nearest.m.y};if(Phaser.Math.Distance.Between(this.heroX,this.heroY,nearest.m.x,nearest.m.y)<105)this.attack();}
   else{this.target=null;this.moveTo=unproject(wp.x,wp.y);this.moveTo.x=Phaser.Math.Clamp(this.moveTo.x,40,(MAP-1)*TW);this.moveTo.y=Phaser.Math.Clamp(this.moveTo.y,40,(MAP-1)*TW);}
  });
  const handler=()=>this.attack();const skillHandler=(event:Event)=>this.castSkill((event as CustomEvent<{id:string}>).detail?.id||"");const potionHandler=(event:Event)=>this.drinkPotion((event as CustomEvent<{kind:"health"|"mana"}>).detail?.kind||"health");window.addEventListener("dread-attack",handler);window.addEventListener("dread-skill",skillHandler);window.addEventListener("dread-potion",potionHandler);this.events.once("shutdown",()=>{window.removeEventListener("dread-attack",handler);window.removeEventListener("dread-skill",skillHandler);window.removeEventListener("dread-potion",potionHandler);});
  this.events.on("form-change",(f:"sage"|"wolf")=>{if(f!==this.form){this.form=f;this.rebuildHero();this.emit({type:"player",hp:this.hp,cp:this.cp});}});
  this.events.on("stats-change",(v:{damage:number;maxHp:number;armor:number;skills:Record<string,number>})=>{this.damageBonus=v.damage;this.maxHp=v.maxHp;this.armor=v.armor;this.skillLevels=v.skills;this.hp=Math.min(this.hp,this.maxHp);this.emit({type:"player",hp:this.hp,cp:this.cp});});
  this.emit({type:"log",text:"A hamuösvény mélyén ellenségek vadásznak rád. Kattints egy célpontra."});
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
  this.heroLight=this.add.image(0,0,"d2-light").setBlendMode(Phaser.BlendModes.ADD).setAlpha(.32).setScale(2.3).setDepth(99990);
  this.tweens.add({targets:this.heroLight,alpha:{from:.24,to:.38},yoyo:true,repeat:-1,duration:520,ease:"Sine.easeInOut"});
  this.add.image(480,300,"d2-vignette").setScrollFactor(0).setDisplaySize(1240,700).setDepth(99999);
 }
 drawWorld(){
  if(this.inDungeon){this.drawDungeon();return;}
  // Render the full-resolution vector world; avoid stretching the legacy low-res scene image.
  // Prefer the full-resolution vector environment. The legacy scene.svg embeds a\n  // 480x277 JPEG and becomes visibly blurred when stretched across the game world.\n  const textureKey = this.textures.exists(WORLD_ASSETS.painted.key)
   ? WORLD_ASSETS.painted.key
   : WORLD_ASSETS.scene.key;
  this.add.image(832,480,textureKey).setDisplaySize(1664,960).setDepth(0);
 }
 drawWorldProps(){
  // Layered props add depth and readable silhouettes over the painted ground.
  const tree=(gx:number,gy:number,variant:number)=>{
   const p=project(gx*TW,gy*TW),c=this.add.container(p.x,p.y);
   c.add(this.add.ellipse(0,7,82,27,0x030605,.62));
   const trunk=this.add.graphics();trunk.fillStyle(0x302a22,1);trunk.fillPoints([{x:-7,y:0},{x:-11,y:-45},{x:-5,y:-88},{x:7,y:-91},{x:10,y:-45},{x:5,y:1}],true);trunk.lineStyle(3,0x62503a,.65);trunk.strokePoints([{x:-5,y:-8},{x:-7,y:-43},{x:-2,y:-82},{x:4,y:-91}],false);c.add(trunk);
   const branches=this.add.graphics();branches.lineStyle(9,0x292720,1);branches.lineBetween(-3,-62,-36,-102);branches.lineBetween(1,-69,35,-112);branches.lineBetween(-2,-83,-20,-126);branches.lineStyle(3,0x746047,.7);branches.lineBetween(-30,-97,-51,-117);branches.lineBetween(29,-103,48,-127);branches.lineBetween(-17,-117,-10,-140);c.add(branches);
   const leaves=this.add.graphics();const colors=[0x34392d,0x454334,0x292f28,0x514333];for(let i=0;i<13;i++){const a=i*2.399+variant,b=18+(i%4)*8;leaves.fillStyle(colors[(i+variant)%colors.length],.92);leaves.fillEllipse(Math.cos(a)*b, -105+Math.sin(a)*b*.58, 24+(i%3)*8, 12+(i%2)*6);leaves.lineStyle(1,0x786044,.25);leaves.strokeEllipse(Math.cos(a)*b,-105+Math.sin(a)*b*.58,24+(i%3)*8,12+(i%2)*6);}c.add(leaves);c.setDepth(p.y+12);
  };
  const torch=(gx:number,gy:number)=>{
   const p=project(gx*TW,gy*TW),c=this.add.container(p.x,p.y);
   c.add(this.add.ellipse(0,5,34,12,0x020403,.6));
   c.add(this.add.rectangle(0,-17,5,34,0x4a3825).setStrokeStyle(1,0x8a6b43));
   c.add(this.add.rectangle(0,-34,13,5,0x766043));
   const glow=this.add.circle(0,-42,31,0xe58a3d,.12);c.add(glow);
   const flame=this.add.triangle(0,-43,0,-18,11,8,-11,8,0xe7a34e,.9);c.add(flame);
   const core=this.add.triangle(0,-40,0,-10,5,5,-5,5,0xffdca0,.95);c.add(core);c.setDepth(p.y+8);
   this.tweens.add({targets:flame,scaleX:{from:.75,to:1.18},scaleY:{from:.85,to:1.25},angle:{from:-5,to:5},yoyo:true,repeat:-1,duration:130+Math.random()*90});
   this.tweens.add({targets:glow,alpha:{from:.07,to:.18},scale:{from:.8,to:1.25},yoyo:true,repeat:-1,duration:780+Math.random()*350});
  };
  const ruin=(gx:number,gy:number,broken:boolean)=>{
   const p=project(gx*TW,gy*TW),c=this.add.container(p.x,p.y);
   c.add(this.add.ellipse(0,8,90,25,0x020403,.58));
   c.add(this.add.rectangle(-18,-18,31,48,0x34332c).setStrokeStyle(3,0x655a45));
   c.add(this.add.rectangle(18,-12,28,58,0x3c3930).setStrokeStyle(3,0x746448));
   c.add(this.add.rectangle(0,-47,76,13,0x514a3b).setStrokeStyle(3,0x8b7654));
   if(broken){c.add(this.add.triangle(30,-58,0,-12,18,0,-18,0,0x292c27));c.add(this.add.rectangle(-35,-5,23,10,0x5d5140).setAngle(-18));}
   for(let i=0;i<7;i++){const x=-37+(i*13)%76,y=4+(i*7)%17;c.add(this.add.ellipse(x,y,8+(i%3)*4,4,0x615744,.75).setAngle(i*17));}
   c.setDepth(p.y+6);
  };
  [[2,5,0],[6,2,1],[22,4,2],[24,14,1],[3,21,2],[20,22,0],[11,2,1],[1,14,0],[24,7,2]].forEach(v=>tree(v[0],v[1],v[2]));
  [[4,7],[18,4],[22,18],[7,20],[14,3],[2,17],[24,10]].forEach(v=>torch(v[0],v[1]));
  for(const [x,y,broken] of [[7,5,true],[21,8,false],[4,18,true],[17,21,false],[10,3,true]] as [number,number,boolean][])ruin(x,y,broken);
  // Scattered stones, bones and dead grass break up the ground's repetition.
  for(let i=0;i<95;i++){
   const gx=2+((i*37)%22),gy=2+((i*19+7)%22),p=project(gx*TW,gy*TW),size=3+(i%5)*1.7;
   if(i%3===0){const stone=this.add.ellipse(p.x,p.y,size*2,size, i%2?0x4a493f:0x343a34,.8).setAngle((i*31)%180);stone.setDepth(p.y+2);}
   else if(i%3===1){const grass=this.add.graphics();grass.lineStyle(2,i%2?0x55533c:0x3f4a38,.7);grass.lineBetween(p.x,p.y,p.x-4,p.y-8);grass.lineBetween(p.x,p.y,p.x+3,p.y-11);grass.lineBetween(p.x,p.y,p.x+8,p.y-6);grass.setDepth(p.y+1);}
   else{const bone=this.add.graphics();bone.lineStyle(2,0x8a8068,.6);bone.lineBetween(p.x-5,p.y-2,p.x+5,p.y+2);bone.fillStyle(0x9a8d70,.65);bone.fillCircle(p.x-5,p.y-2,2);bone.fillCircle(p.x+5,p.y+2,2);bone.setDepth(p.y+1);}
  }
 }
 drawDungeon(){
  const g=this.add.graphics();
  const inside=(x:number,y:number)=>((x>=3&&x<=9&&y>=11&&y<=17)||(x>=8&&x<=18&&y>=8&&y<=18)||(x>=16&&x<=23&&y>=3&&y<=10)||(x>=10&&x<=16&&y>=2&&y<=9)||(x>=18&&x<=23&&y>=8&&y<=13));
  for(let y=0;y<MAP;y++)for(let x=0;x<MAP;x++){
   const p=project(x*TW,y*TW);
   if(inside(x,y)){
    const shade=(x*11+y*7)%5,tones=[0x34342f,0x3b3932,0x302f2b,0x403b32,0x363832];
    g.fillStyle(tones[shade],1);g.fillPoints([{x:p.x,y:p.y-TH/2},{x:p.x+TW/2,y:p.y},{x:p.x,y:p.y+TH/2},{x:p.x-TW/2,y:p.y}],true);
    g.lineStyle(1,0x7d725b,.2);g.strokePoints([{x:p.x,y:p.y-TH/2},{x:p.x+TW/2,y:p.y},{x:p.x,y:p.y+TH/2},{x:p.x-TW/2,y:p.y}],true);
    if((x*13+y*5)%9===0){g.fillStyle(0x171b1b,.55);g.fillCircle(p.x+4,p.y-2,3);}
    if(!inside(x,y-1)||!inside(x+1,y)){g.fillStyle(0x171b1a,.9);g.fillPoints([{x:p.x-TW/2,y:p.y-2},{x:p.x,y:p.y+TH/2-2},{x:p.x,y:p.y+TH/2+13},{x:p.x-TW/2,y:p.y+13}],true);}
   }else if((x+y)%2===0){g.fillStyle(0x090d0d,.55);g.fillPoints([{x:p.x,y:p.y-TH/2},{x:p.x+TW/2,y:p.y},{x:p.x,y:p.y+TH/2},{x:p.x-TW/2,y:p.y}],true);}
  }
  for(const [x,y] of [[5,13],[20,6],[13,4],[20,11],[8,16]]){const p=project(x*TW,y*TW);const pillar=this.add.container(p.x,p.y);pillar.add([this.add.ellipse(0,6,35,13,0x050707,.6),this.add.rectangle(0,-24,23,48,0x514b3e).setStrokeStyle(2,0x201f1b),this.add.rectangle(0,-50,31,9,0x72654e).setStrokeStyle(2,0x28251f),this.add.ellipse(0,-53,18,6,0xb29b70,.15)]);pillar.setDepth(p.y+5);}
  const title=this.add.text(OX,35,"THE HOLLOW CRYPT · FLOOR "+this.dungeonFloor,{fontFamily:"Georgia",fontSize:"15px",color:"#c8ad7b",stroke:"#090b0a",strokeThickness:5}).setOrigin(.5);title.setDepth(10000);
 }
 drawPortal(){
  const p=project(this.portalX,this.portalY),portal=this.add.container(p.x,p.y);
  portal.add([this.add.ellipse(0,7,72,25,0x000000,.65),this.add.ellipse(0,-7,43,17,0x34251f,.95).setStrokeStyle(4,0x92704c),this.add.ellipse(0,-14,31,12,0x7e3f61,.55).setStrokeStyle(3,0xc17a8c,.9),this.add.ellipse(0,-15,19,7,0xb56d88,.25)]);
  portal.setDepth(p.y+8);this.tweens.add({targets:portal,alpha:{from:.82,to:1},yoyo:true,repeat:-1,duration:1100});
  this.add.text(p.x,p.y-58,this.inDungeon?"EXIT TO THE WILDS":"ENTER THE HOLLOW CRYPT",{fontFamily:"Georgia",fontSize:"10px",color:"#d5b987",stroke:"#080b09",strokeThickness:4}).setOrigin(.5).setDepth(p.y+20);
 }
 isDungeonWalkable(x:number,y:number){if(!this.inDungeon)return true;const tx=Math.floor(x/TW),ty=Math.floor(y/TW);return (tx>=3&&tx<=9&&ty>=11&&ty<=17)||(tx>=8&&tx<=18&&ty>=8&&ty<=18)||(tx>=16&&tx<=23&&ty>=3&&ty<=10)||(tx>=10&&tx<=16&&ty>=2&&ty<=9)||(tx>=18&&tx<=23&&ty>=8&&ty<=13);}
 makeHero(){
  const sheet=HERO_SHEETS[this.form],has=this.textures.exists(sheet.key);
  const hero=has?this.add.sprite(0,0,sheet.key,0).setOrigin(.5,sheet.originY).setScale(sheet.scale):this.add.sprite(0,0,"hero-rogue",0).setOrigin(.5,.94).setScale(1.22);
  hero.play(this.a("idle"));
  if(this.form==="wolf")hero.setTint(0xc58b86);
  return hero;
 }
 rebuildHero(){const p=project(this.heroX,this.heroY);this.hero.destroy();this.hero=this.makeHero();this.add.existing(this.hero);this.hero.setPosition(p.x,p.y);this.hero.setDepth(p.y+20);this.cameras.main.startFollow(this.hero,true,.09,.09);}
 spawnMobs(){
  const defs=[{name:"Rotfang",kind:0,hp:72,speed:64,damage:7},{name:"Mire Stalker",kind:1,hp:92,speed:53,damage:9},{name:"Ash Brute",kind:2,hp:170,speed:35,damage:15},{name:"Grave Warden",kind:3,hp:245,speed:42,damage:18}];
  const rooms=[[5,14],[8,12],[11,14],[15,12],[18,8],[20,6],[13,5],[20,11],[16,16],[9,16],[5,12],[11,9],[17,9],[19,12],[14,17],[8,9],[12,7]];
  const count=this.inDungeon?17:12;
  for(let i=0;i<count;i++){const d=defs[i%4],pos=this.inDungeon?rooms[i]:[Phaser.Math.Between(3,MAP-3),Phaser.Math.Between(3,MAP-3)],x=pos[0]*TW,y=pos[1]*TW;this.makeMob(d.name,d.kind,Math.floor(d.hp*(1+(this.dungeonFloor-1)*.35)),d.speed,d.damage+this.dungeonFloor*2,x,y);}
  if(this.inDungeon)this.makeMob("THE HOLLOW KING",3,920*this.dungeonFloor,34,29*this.dungeonFloor,13*TW,4*TW);
 }
 makeMob(name:string,kind:number,hp:number,speed:number,damage:number,x:number,y:number){
  const p=project(x,y),shadow=this.add.ellipse(p.x,p.y+5,name==="THE HOLLOW KING"?70:42,name==="THE HOLLOW KING"?23:14,0x020403,.62).setDepth(p.y+1),ring=this.add.ellipse(p.x,p.y+4,52,18,0x000000,0).setStrokeStyle(2,0xc59b62,.0),sprite=this.add.sprite(p.x,p.y,"enemy-sheet",kind*4).setOrigin(.5,.92).setScale(name==="THE HOLLOW KING"?1.65:kind===2?1.28:1.16);
  sprite.play("enemy-idle-"+kind);
  if(name==="THE HOLLOW KING")sprite.setTint(0xd4a08b);
  const label=this.add.text(p.x,p.y-(name==="THE HOLLOW KING"?112:70),name,{fontFamily:"Georgia",fontSize:"11px",color:kind===3?"#d69a80":"#c5c0aa",stroke:"#080b09",strokeThickness:4}).setOrigin(.5);
  const bar=this.add.graphics();this.mobs.push({body:sprite,shadow,ring,bar,label,x,y,hp,maxHp:hp,name,speed,damage,last:0,dead:false,kind});this.drawMobBar(this.mobs[this.mobs.length-1]);sprite.setDepth(p.y+10);
 }
 drawMobBar(m:Mob){const p=project(m.x,m.y);m.bar.clear();m.bar.fillStyle(0x0b0d0b,.9);const width=m.name==="THE HOLLOW KING"?72:38,barY=m.name==="THE HOLLOW KING"?p.y-104:p.y-65;m.bar.fillRect(p.x-width/2,barY,width,5);m.bar.fillStyle(m.name==="THE HOLLOW KING"?0xd64e43:m.kind===3?0xb75a49:0x9a6c54,1);m.bar.fillRect(p.x-width/2,barY,width*Math.max(0,m.hp/m.maxHp),5);m.label.setPosition(p.x,p.y-(m.name==="THE HOLLOW KING"?124:82));m.shadow.setPosition(p.x,p.y+5).setDepth(p.y+1);m.ring.setPosition(p.x,p.y+4).setDepth(p.y+2);m.bar.setDepth(p.y+15);m.label.setDepth(p.y+16);}
 drinkPotion(kind:"health"|"mana"){if(kind==="health"){this.hp=Math.min(this.maxHp,this.hp+Math.floor(this.maxHp*.45));this.emit({type:"log",text:"Életerő ital felhasználva."});}else{this.cp=Math.min(100,this.cp+45);this.emit({type:"log",text:"Töltet ital felhasználva."});}this.emit({type:"player",hp:this.hp,cp:this.cp});}
 castSkill(id:string){
  if(id==="emberbolt"){if(this.cp<8){this.emit({type:"log",text:"Nincs elég CP a Lángszilánkhoz."});return;}this.cp-=8;this.emit({type:"player",hp:this.hp,cp:this.cp});this.attack(0);}
  else if(id==="frostnova")this.attack(1);
  else if(id==="soulrend")this.attack(2);
  else if(id==="cleave")this.attack(3);
  else if(id==="bloodhowl"||id==="ironhide"){const cost=id==="bloodhowl"?18:14;if(this.cp<cost){this.emit({type:"log",text:"Nincs elég CP a képességhez."});return;}this.cp-=cost;if(id==="bloodhowl"){this.damageMultiplier=1.65;this.hp=Math.min(this.maxHp,this.hp+Math.floor(this.maxHp*.22));this.time.delayedCall(8000,()=>this.damageMultiplier=1);this.emit({type:"log",text:"Vérüvöltés! Megnövekedett sebzés és életerő."});}else{this.damageReduction=.55;this.time.delayedCall(8000,()=>this.damageReduction=0);this.emit({type:"log",text:"Vasbőr! Csökkentett beérkező sebzés."});}this.emit({type:"player",hp:this.hp,cp:this.cp});}
 }
 attack(skill=0){
  const now=this.time.now;if(now-this.lastAttack<360)return;this.lastAttack=now;this.hero.play(this.a("attack"),true);
  const alive=this.mobs.filter(m=>!m.dead);const m=this.target&&!this.target.dead?this.target:alive.sort((a,b)=>Phaser.Math.Distance.Between(this.heroX,this.heroY,a.x,a.y)-Phaser.Math.Distance.Between(this.heroX,this.heroY,b.x,b.y))[0];
  if(!m){this.emit({type:"log",text:"Nincs célpont a közelben."});return;}
  const dist=Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y);
  if(skill===1){
   if(this.cp<20){this.emit({type:"log",text:"Nincs elég CP a képességhez."});return;}this.cp-=20;
   const center=project(this.heroX,this.heroY);const ring=this.add.circle(center.x,center.y,12,0x79a9c5,.22).setStrokeStyle(4,0x9ccac8,.8);this.tweens.add({targets:ring,scale:7,alpha:0,duration:420,onComplete:()=>ring.destroy()});
   alive.filter(a=>Phaser.Math.Distance.Between(this.heroX,this.heroY,a.x,a.y)<TW*2.6).forEach(a=>this.damageMob(a,Math.floor((38+this.skillLevels.frostnova*8)*this.damageMultiplier)));this.emit({type:"log",text:this.form==="wolf"?"Véres körkarmolás!":"Fagyott rúnakitörés!"});this.emit({type:"player",hp:this.hp,cp:this.cp});return;
  }
  if(skill===3){const melee=this.mobs.filter(a=>!a.dead&&Phaser.Math.Distance.Between(this.heroX,this.heroY,a.x,a.y)<TW*1.7);if(!melee.length){this.emit({type:"log",text:"Nincs ellenfél a közelben."});return;}melee.forEach(a=>this.damageMob(a,Math.floor((this.damageBonus+22+this.skillLevels.cleave*7)*this.damageMultiplier)));this.cp=Math.min(100,this.cp+4);this.emit({type:"log",text:"Hasító csapás!"});this.emit({type:"player",hp:this.hp,cp:this.cp});return;}
  if(skill===2){if(this.cp<15){this.emit({type:"log",text:"Nincs elég CP a rúnacsapáshoz."});return;}if(dist>TW*6){this.moveTo={x:m.x,y:m.y};this.target=m;this.pendingSkill=2;return;}this.cp-=15;this.damageMob(m,Math.floor((54+this.skillLevels.soulrend*10+this.damageBonus)*this.damageMultiplier));this.emit({type:"log",text:"Ősi rúnacsapás!"});this.emit({type:"player",hp:this.hp,cp:this.cp});return;}
  const range=this.form==="wolf"?TW*1.65:TW*6;
  if(dist>range){this.target=m;this.moveTo={x:m.x,y:m.y};this.emit({type:"log",text:"Közelebb kell kerülnöd a célponthoz."});return;}
  const a=project(this.heroX,this.heroY),b=project(m.x,m.y);
  if(this.form==="sage"){
   const orb=this.add.circle(a.x,a.y-30,7,0x9bd5c5).setStrokeStyle(2,0xe2e4bb);this.tweens.add({targets:orb,x:b.x,y:b.y-25,scale:.4,duration:180,onComplete:()=>{orb.destroy();const fx=this.add.circle(b.x,b.y-22,25,0x9bd5c5,.5);this.tweens.add({targets:fx,alpha:0,scale:1.8,duration:220,onComplete:()=>fx.destroy()});}});
  }else{
   const slash=this.add.arc(b.x,b.y-24,28,205,340,false,0xe6d2a0,.8).setStrokeStyle(5,0xd5a47a);this.tweens.add({targets:slash,alpha:0,scale:1.5,duration:180,onComplete:()=>slash.destroy()});
   this.tweens.add({targets:this.hero,x:a.x+(b.x-a.x)*.12,y:a.y+(b.y-a.y)*.12,duration:80,yoyo:true});
  }
  this.damageMob(m,Math.floor((this.form==="wolf"?39:27)+this.damageBonus+(this.form==="wolf"?this.skillLevels.cleave*5:this.skillLevels.emberbolt*6))*this.damageMultiplier);this.cp=Math.min(100,this.cp+5);this.emit({type:"player",hp:this.hp,cp:this.cp});
 }
 damageMob(m:Mob,damage:number){if(m.dead)return;m.hp=Math.max(0,m.hp-damage);this.drawMobBar(m);const p=project(m.x,m.y),hit=this.add.circle(p.x,p.y-25,17,0xd69b69,.42);this.tweens.add({targets:hit,alpha:0,scale:1.7,duration:180,onComplete:()=>hit.destroy()});if(m.hp<=0){m.dead=true;m.body.setVisible(false);m.shadow.setVisible(false);m.ring.setVisible(false);m.bar.setVisible(false);m.label.setVisible(false);this.emit({type:"kill",name:m.name});if(m.name==="THE HOLLOW KING"||Math.random()<.78){const d=this.add.container(p.x,p.y);d.add([this.add.ellipse(0,3,24,9,0x000000,.5),this.add.star(0,-5,4,5,11,0x9bc4bc).setStrokeStyle(2,0xe7d19a)]);d.setDepth(p.y+4);this.drops.push({body:d,x:m.x,y:m.y});}if(m.name!=="THE HOLLOW KING")this.time.delayedCall(10000,()=>{m.x=Phaser.Math.Between(3,MAP-3)*TW;m.y=Phaser.Math.Between(3,MAP-3)*TW;m.hp=m.maxHp;m.dead=false;m.body.setVisible(true);m.shadow.setVisible(true);m.ring.setVisible(true);m.bar.setVisible(true);m.label.setVisible(true);const q=project(m.x,m.y);m.body.setPosition(q.x,q.y);this.drawMobBar(m);});}}
 update(time:number,delta:number){
  const dt=Math.min(delta,40)/1000;let dx=0,dy=0;
  if(this.keys.a.isDown||this.cursors.left.isDown)dx--;if(this.keys.d.isDown||this.cursors.right.isDown)dx++;if(this.keys.w.isDown||this.cursors.up.isDown)dy--;if(this.keys.s.isDown||this.cursors.down.isDown)dy++;
  const speed=this.form==="wolf"?205:165;
  if(dx||dy){const l=Math.hypot(dx,dy),nx=Phaser.Math.Clamp(this.heroX+dx/l*speed*dt,40,(MAP-1)*TW),ny=Phaser.Math.Clamp(this.heroY+dy/l*speed*dt,40,(MAP-1)*TW);if(this.isDungeonWalkable(nx,ny)){this.heroX=nx;this.heroY=ny;}this.moveTo=null;this.target=null;}
  else if(this.moveTo){const vx=this.moveTo.x-this.heroX,vy=this.moveTo.y-this.heroY,d=Math.hypot(vx,vy);if(d>9){const nx=this.heroX+vx/d*speed*dt,ny=this.heroY+vy/d*speed*dt;if(this.isDungeonWalkable(nx,ny)){this.heroX=nx;this.heroY=ny;}else this.moveTo=null;}else{this.moveTo=null;if(this.target&&Phaser.Math.Distance.Between(this.heroX,this.heroY,this.target.x,this.target.y)<(this.form==="wolf"?TW*1.65:TW*6)){const skill=this.pendingSkill;this.pendingSkill=0;this.attack(skill);}}}
  if(Phaser.Input.Keyboard.JustDown(this.keys.f)){if(Phaser.Math.Distance.Between(this.heroX,this.heroY,this.portalX,this.portalY)<TW*3){this.emit({type:"log",text:this.inDungeon?"Visszatértél a vadonba.":"Beléptél a Hollow Crypt katakombába."});this.scene.restart({dungeon:!this.inDungeon,floor:this.inDungeon?this.dungeonFloor+1:this.dungeonFloor});return;}else this.emit({type:"log",text:"A portál túl messze van. Keresd a lila kaput."});}
  if(Phaser.Input.Keyboard.JustDown(this.keys.space))this.attack();
  if(Phaser.Input.Keyboard.JustDown(this.keys.q))this.attack(1);
  if(Phaser.Input.Keyboard.JustDown(this.keys.e))this.attack();
  if(Phaser.Input.Keyboard.JustDown(this.keys.r))this.attack(2);
  for(const m of this.mobs){
   if(m.dead)continue;
   const d=Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y);
   const inReach=d<=TW*.85;
   if(d<9*TW&&!inReach){
    const vx=this.heroX-m.x,vy=this.heroY-m.y;
    m.x+=vx/d*m.speed*dt;m.y+=vy/d*m.speed*dt;
    if(!m.body.anims.isPlaying||m.body.anims.currentAnim?.key!==`enemy-walk-${m.kind}`)m.body.play(`enemy-walk-${m.kind}`,true);
   }else if(inReach&&time-m.last>1050){
    m.last=time;m.body.play(`enemy-attack-${m.kind}`,true);
    this.tweens.add({targets:m.body,scaleX:{from:m.body.scaleX*1.12,to:m.body.scaleX},duration:180,ease:"Quad.easeOut"});
    this.hp=Math.max(0,this.hp-Math.max(1,m.damage*(1-this.damageReduction)-this.armor*.06));
    this.emit({type:"player",hp:this.hp,cp:this.cp});
    if(this.hp<=0){this.hp=this.maxHp;this.heroX=MAP*TW/2;this.heroY=MAP*TH;this.emit({type:"log",text:"Elestél. A menedékben térsz magadhoz."});}
   }else if(!m.body.anims.isPlaying||m.body.anims.currentAnim?.key!==`enemy-attack-${m.kind}`){
    if(!m.body.anims.isPlaying||m.body.anims.currentAnim?.key!==`enemy-idle-${m.kind}`)m.body.play(`enemy-idle-${m.kind}`,true);
   }
   const p=project(m.x,m.y);m.body.setPosition(p.x,p.y);m.body.setDepth(p.y+10);
   m.ring.setStrokeStyle(2,0xc59b62,this.target===m?0.85:0);this.drawMobBar(m);
  }
  const moving=!!(dx||dy||this.moveTo);
  const attacking=this.hero.anims.isPlaying&&this.hero.anims.currentAnim?.key===this.a("attack");
  if(!attacking)this.hero.play(this.a((dx||dy)?"run":moving?"walk":"idle"),true);
  if(dx<0||(this.moveTo&&this.moveTo.x<this.heroX))this.hero.setFlipX(true);else if(dx>0||(this.moveTo&&this.moveTo.x>this.heroX))this.hero.setFlipX(false);
  const hp=project(this.heroX,this.heroY);this.hero.setPosition(hp.x,hp.y+Math.sin(time/170)*1.5);this.hero.setDepth(hp.y+25);this.heroShadow.setPosition(hp.x,hp.y+10);this.heroShadow.setDepth(hp.y+1);
  if(this.heroLight)this.heroLight.setPosition(hp.x,hp.y-26);
  this.drops=this.drops.filter(d=>{if(Phaser.Math.Distance.Between(this.heroX,this.heroY,d.x,d.y)<TW*.65){d.body.destroy();this.emit({type:"loot"});return false;}return true;});
  if(time-this.lastPulse>180){this.lastPulse=time;this.cp=Math.min(100,this.cp+.18);this.emit({type:"player",hp:this.hp,cp:this.cp});}
 }
}
export default function PhaserWorld({form,onEvent,stats,skills}:Props){const host=useRef<HTMLDivElement>(null),game=useRef<Phaser.Game|null>(null),cb=useRef(onEvent);cb.current=onEvent;useEffect(()=>{if(!host.current)return;const scene=new AshenDepths(e=>cb.current(e),form,stats,skills);game.current=new Phaser.Game({type:Phaser.AUTO,parent:host.current,width:960,height:540,backgroundColor:"#090d0b",scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},render:{antialias:true,pixelArt:false,transparent:false},scene});const onStats=(event:Event)=>{const detail=(event as CustomEvent<{damage:number;maxHp:number;armor:number;skills:Record<string,number>}>).detail;game.current?.scene.getScene("AshenDepths")?.events.emit("stats-change",detail);};window.addEventListener("dread-stats",onStats);return()=>{window.removeEventListener("dread-stats",onStats);game.current?.destroy(true);game.current=null;};},[]);useEffect(()=>{game.current?.scene.getScene("AshenDepths")?.events.emit("form-change",form);},[form]);useEffect(()=>{game.current?.scene.getScene("AshenDepths")?.events.emit("stats-change",{...stats,skills});},[stats.damage,stats.maxHp,stats.armor,skills]);return <div ref={host} className="phaser-host" aria-label="DREADWILD izometrikus akció-RPG világ"/>;}
