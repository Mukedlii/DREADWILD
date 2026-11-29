"use client";
import {useEffect,useRef} from "react";
import Phaser from "phaser";

export type GameEvent =
 | {type:"player";hp:number;cp:number}
 | {type:"kill";name:string}
 | {type:"loot"}
 | {type:"log";text:string};
type Props={form:"sage"|"wolf";onEvent:(e:GameEvent)=>void;stats:{damage:number;maxHp:number;armor:number};skills:Record<string,number>};
type Mob={body:Phaser.GameObjects.Container;bar:Phaser.GameObjects.Graphics;label:Phaser.GameObjects.Text;x:number;y:number;hp:number;maxHp:number;name:string;speed:number;damage:number;last:number;dead:boolean;kind:number};
type Drop={body:Phaser.GameObjects.Container;x:number;y:number};

const TW=64,TH=32,MAP=26,OX=832,OY=40;
const project=(x:number,y:number)=>({x:OX+(x-y)*.5,y:OY+(x+y)*.25});
const unproject=(x:number,y:number)=>{const a=(x-OX)*2,b=(y-OY)*4;return{x:(a+b)*.5,y:(b-a)*.5};};

class AshenDepths extends Phaser.Scene{
 hero!:Phaser.GameObjects.Container;
 heroShadow!:Phaser.GameObjects.Ellipse;
 heroX=MAP*TW/2;heroY=MAP*TH;hp=180;cp=35;form:"sage"|"wolf"="sage";
 mobs:Mob[]=[];drops:Drop[]=[];target:Mob|null=null;moveTo:{x:number;y:number}|null=null;inDungeon=false;dungeonFloor=1;portalX=MAP*TW/2;portalY=MAP*TH+108;
 keys!:Record<string,Phaser.Input.Keyboard.Key>;cursors!:Phaser.Types.Input.Keyboard.CursorKeys;
 lastAttack=0;lastPulse=0;pendingSkill=0;damageBonus=0;maxHp=180;armor=0;skillLevels:Record<string,number>={};damageMultiplier=1;damageReduction=0;emit:(e:GameEvent)=>void;attackFlash=0;
 constructor(emit:(e:GameEvent)=>void,form:"sage"|"wolf",stats:{damage:number;maxHp:number;armor:number},skills:Record<string,number>){super("AshenDepths");this.emit=emit;this.form=form;this.damageBonus=stats.damage;this.maxHp=stats.maxHp;this.armor=stats.armor;this.skillLevels=skills;this.hp=stats.maxHp;}
 init(data?:{dungeon?:boolean;floor?:number}){this.inDungeon=!!data?.dungeon;this.dungeonFloor=data?.floor||1;this.mobs=[];this.drops=[];this.target=null;this.moveTo=null;this.heroX=MAP*TW/2;this.heroY=MAP*TH;this.hp=Math.min(this.hp,this.maxHp);}
 create(){
  this.cameras.main.setBackgroundColor("#090d0b");
  this.drawWorld();
  this.drawPortal();
  this.hero=this.makeHero();this.add.existing(this.hero);
  this.heroShadow=this.add.ellipse(0,0,28,12,0x000000,.42);this.heroShadow.setDepth(2);
  this.hero.setDepth(20);
  this.spawnMobs();
  this.cameras.main.setBounds(0,0,OX*2,OY+MAP*TW*.5+120);
  this.cameras.main.startFollow(this.hero,true,.09,.09);this.cameras.main.setZoom(1.12);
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
  this.events.on("form-change",(f:"sage"|"wolf")=>{if(f!==this.form&&this.cp>=25){this.cp-=25;this.form=f;this.rebuildHero();this.emit({type:"player",hp:this.hp,cp:this.cp});}});
  this.events.on("stats-change",(v:{damage:number;maxHp:number;armor:number;skills:Record<string,number>})=>{this.damageBonus=v.damage;this.maxHp=v.maxHp;this.armor=v.armor;this.skillLevels=v.skills;this.hp=Math.min(this.hp,this.maxHp);this.emit({type:"player",hp:this.hp,cp:this.cp});});
  this.emit({type:"log",text:"A hamuösvény mélyén ellenségek vadásznak rád. Kattints egy célpontra."});
 }
 drawWorld(){
  if(this.inDungeon){this.drawDungeon();return;}
  const g=this.add.graphics();
  // Deep forest floor, hand-drawn isometric tiles.
  for(let y=0;y<MAP;y++)for(let x=0;x<MAP;x++){
   const p=project(x*TW,y*TW),tone=(x*17+y*31)%9;
   const colors=[0x202a23,0x242e26,0x1b2621,0x293027,0x222b24,0x1c2822,0x283027,0x202820,0x252c23];
   g.fillStyle(colors[tone],1);g.fillPoints([{x:p.x,y:p.y-TH/2},{x:p.x+TW/2,y:p.y},{x:p.x,y:p.y+TH/2},{x:p.x-TW/2,y:p.y}],true);
   g.lineStyle(1,0x465044,.17);g.strokePoints([{x:p.x,y:p.y-TH/2},{x:p.x+TW/2,y:p.y},{x:p.x,y:p.y+TH/2},{x:p.x-TW/2,y:p.y}],true);
   if((x*13+y*7)%11===0){g.fillStyle(0x59604a,.22);g.fillCircle(p.x+((x%3)-1)*8,p.y+((y%3)-1)*4,1.5);}
   if((x*7+y*19)%23===0){g.lineStyle(2,0x111914,.6);g.lineBetween(p.x-9,p.y+4,p.x-3,p.y-2);g.lineBetween(p.x+5,p.y+5,p.x+11,p.y-1);}
  }
  // Worn stone trail winding through the forest.
  for(let i=0;i<19;i++){const gx=3+i*.9,gy=19-Math.sin(i*.32)*3,p=project(gx*TW,gy*TW);g.fillStyle(i%2?0x4a4b3d:0x555344,.7);g.fillPoints([{x:p.x,y:p.y-10},{x:p.x+17,y:p.y},{x:p.x,y:p.y+8},{x:p.x-17,y:p.y}],true);}
  // Trees and ruined stones are layered objects, not a flat background.
  for(let i=0;i<66;i++){
   const gx=Phaser.Math.Between(1,MAP-2),gy=Phaser.Math.Between(1,MAP-2);
   if(Math.abs(gx-13)+Math.abs(gy-13)<4)continue;
   const p=project(gx*TW+Phaser.Math.Between(-12,12),gy*TW+Phaser.Math.Between(-12,12));
   const tree=this.add.container(p.x,p.y);
   const shadow=this.add.ellipse(0,4,42,16,0x050907,.48);
   const trunk=this.add.rectangle(0,-18,9,38,0x49382a).setStrokeStyle(1,0x211c17);
   const crown1=this.add.triangle(-3,-48,0,-52,-27,4,25,4,0x263b2d).setStrokeStyle(1,0x3c5139);
   const crown2=this.add.triangle(2,-65,0,-42,-23,10,24,10,0x304532).setStrokeStyle(1,0x46563a);
   const crown3=this.add.triangle(0,-82,0,-35,-16,12,17,12,0x1d3026);
   tree.add([shadow,trunk,crown1,crown2,crown3]);tree.setDepth(p.y-10);
  }
  for(let i=0;i<22;i++){
   const gx=Phaser.Math.Between(1,MAP-2),gy=Phaser.Math.Between(1,MAP-2),p=project(gx*TW,gy*TW);
   const rock=this.add.container(p.x,p.y);rock.add([this.add.ellipse(0,4,30,12,0x070b09,.45),this.add.ellipse(0,-4,23,18,0x53594e,1).setStrokeStyle(2,0x252e28),this.add.ellipse(-5,-9,8,4,0x858573,.45)]);rock.setDepth(p.y-1);
  }
  // Fog pools soften the edge of the playable clearing.
  for(let i=0;i<18;i++){const x=Phaser.Math.Between(100,OX*2-100),y=Phaser.Math.Between(100,OY+MAP*TW*.5);this.add.ellipse(x,y,Phaser.Math.Between(65,150),Phaser.Math.Between(20,50),0x9ca08a,.035).setDepth(1);}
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
  const c=this.add.container(0,0);
  const shadow=this.add.ellipse(0,8,34,14,0x000000,.48);
  const legs=this.add.graphics();legs.fillStyle(0x252323);legs.fillRoundedRect(-10,-2,8,19,3);legs.fillRoundedRect(2,-2,8,19,3);legs.fillStyle(0x6a4934);legs.fillRoundedRect(-12,12,11,6,2);legs.fillRoundedRect(1,12,11,6,2);
  const cloak=this.add.graphics();cloak.fillStyle(this.form==="wolf"?0x713b3b:0x39463d);cloak.fillPoints([{x:-14,y:-22},{x:13,y:-22},{x:17,y:4},{x:0,y:14},{x:-18,y:3}],true);cloak.lineStyle(2,this.form==="wolf"?0xb46a5f:0x9d8a62,.8);cloak.strokePoints([{x:-14,y:-22},{x:13,y:-22},{x:17,y:4},{x:0,y:14},{x:-18,y:3}],true);
  const head=this.add.circle(0,-31,10,0xb38b6b).setStrokeStyle(2,0x33271f);
  const hood=this.add.graphics();hood.fillStyle(this.form==="wolf"?0x3b2425:0x242d29);hood.fillPoints([{x:-12,y:-34},{x:-7,y:-47},{x:5,y:-49},{x:13,y:-36},{x:8,y:-28},{x:-9,y:-28}],true);
  const face=this.add.graphics();face.fillStyle(0xd0b27e);face.fillRect(-5,-31,3,2);face.fillRect(3,-31,3,2);
  const weapon=this.add.graphics();if(this.form==="wolf"){weapon.lineStyle(5,0x8e5147);weapon.lineBetween(13,-18,27,-37);weapon.lineStyle(2,0xd1a27a);weapon.lineBetween(25,-39,31,-47);}else{weapon.lineStyle(4,0x6d5037);weapon.lineBetween(15,-13,23,-53);weapon.fillStyle(0x8ac2b0);weapon.fillCircle(23,-55,5);weapon.lineStyle(2,0xd6c28a);weapon.lineBetween(17,-48,29,-48);}
  c.add([shadow,legs,cloak,head,hood,face,weapon]);return c;
 }
 rebuildHero(){const p=project(this.heroX,this.heroY);this.hero.destroy();this.hero=this.makeHero();this.add.existing(this.hero);this.hero.setPosition(p.x,p.y);this.hero.setDepth(p.y+20);}
 spawnMobs(){
  const defs=[{name:"Rotfang",kind:0,hp:72,speed:64,damage:7},{name:"Mire Stalker",kind:1,hp:92,speed:53,damage:9},{name:"Ash Brute",kind:2,hp:170,speed:35,damage:15},{name:"Grave Warden",kind:3,hp:245,speed:42,damage:18}];
  const rooms=[[5,14],[8,12],[11,14],[15,12],[18,8],[20,6],[13,5],[20,11],[16,16],[9,16],[5,12],[11,9],[17,9],[19,12],[14,17],[8,9],[12,7]];
  const count=this.inDungeon?17:12;
  for(let i=0;i<count;i++){const d=defs[i%4],pos=this.inDungeon?rooms[i]:[Phaser.Math.Between(3,MAP-3),Phaser.Math.Between(3,MAP-3)],x=pos[0]*TW,y=pos[1]*TW;this.makeMob(d.name,d.kind,Math.floor(d.hp*(1+(this.dungeonFloor-1)*.35)),d.speed,d.damage+this.dungeonFloor*2,x,y);}
  if(this.inDungeon)this.makeMob("THE HOLLOW KING",3,920*this.dungeonFloor,34,29*this.dungeonFloor,13*TW,4*TW);
 }
 makeMob(name:string,kind:number,hp:number,speed:number,damage:number,x:number,y:number){
  const p=project(x,y),c=this.add.container(p.x,p.y),g=this.add.graphics();
  c.add(this.add.ellipse(0,8,35,13,0x000000,.45));
  if(kind===0){g.fillStyle(0x697b63);g.fillEllipse(0,-18,25,29);g.fillStyle(0x89916d);g.fillEllipse(0,-31,19,17);g.fillStyle(0xcbbf8b);g.fillTriangle(-7,-39,-12,-53,-2,-42);g.fillTriangle(7,-39,12,-53,2,-42);g.fillStyle(0xd95c48);g.fillCircle(-5,-31,2);g.fillCircle(5,-31,2);}
  if(kind===1){g.fillStyle(0x3f6660);g.fillEllipse(0,-19,23,38);g.fillStyle(0x638278);g.fillCircle(0,-39,10);g.fillStyle(0xe4c76d);g.fillCircle(-4,-40,2);g.fillCircle(4,-40,2);g.fillStyle(0x263a35);g.fillTriangle(-10,-8,-24,5,-4,-1);g.fillTriangle(10,-8,24,5,4,-1);}
  if(kind===2){g.fillStyle(0x76513e);g.fillRoundedRect(-18,-45,36,43,8);g.fillStyle(0x9a6b4c);g.fillCircle(0,-48,13);g.fillStyle(0xe18b4e);g.fillCircle(-5,-49,2);g.fillCircle(5,-49,2);g.fillStyle(0x47372d);g.fillRect(-24,-34,8,22);g.fillRect(16,-34,8,22);}
  if(kind===3){g.fillStyle(0x393e3d);g.fillPoints([{x:-17,y:-3},{x:-13,y:-48},{x:0,y:-61},{x:13,y:-48},{x:18,y:-3}],true);g.fillStyle(0x8b9b8a);g.fillCircle(0,-49,11);g.fillStyle(0x9b443a);g.fillCircle(-4,-50,2);g.fillCircle(4,-50,2);g.lineStyle(4,0x9a7a4d);g.lineBetween(19,-4,27,-60);g.lineStyle(3,0xbbb18b);g.lineBetween(19,-58,34,-58);}
  c.add(g);if(name==="THE HOLLOW KING"){c.setScale(1.75);const aura=this.add.circle(0,-24,39,0x9b443a,.12).setStrokeStyle(3,0xb85d4d,.7);c.addAt(aura,1);}const label=this.add.text(p.x,p.y-(name==="THE HOLLOW KING"?112:70),name,{fontFamily:"Georgia",fontSize:"11px",color:kind===3?"#d69a80":"#c5c0aa",stroke:"#080b09",strokeThickness:4}).setOrigin(.5);
  const bar=this.add.graphics();this.mobs.push({body:c,bar,label,x,y,hp,maxHp:hp,name,speed,damage,last:0,dead:false,kind});this.drawMobBar(this.mobs[this.mobs.length-1]);c.setDepth(p.y+10);
 }
 drawMobBar(m:Mob){const p=project(m.x,m.y);m.bar.clear();m.bar.fillStyle(0x0b0d0b,.9);const width=m.name==="THE HOLLOW KING"?72:38,barY=m.name==="THE HOLLOW KING"?p.y-104:p.y-65;m.bar.fillRect(p.x-width/2,barY,width,5);m.bar.fillStyle(m.name==="THE HOLLOW KING"?0xd64e43:m.kind===3?0xb75a49:0x9a6c54,1);m.bar.fillRect(p.x-width/2,barY,width*Math.max(0,m.hp/m.maxHp),5);m.label.setPosition(p.x,p.y-(m.name==="THE HOLLOW KING"?124:82));m.bar.setDepth(p.y+15);m.label.setDepth(p.y+16);}
 drinkPotion(kind:"health"|"mana"){if(kind==="health"){this.hp=Math.min(this.maxHp,this.hp+Math.floor(this.maxHp*.45));this.emit({type:"log",text:"Életerő ital felhasználva."});}else{this.cp=Math.min(100,this.cp+45);this.emit({type:"log",text:"Töltet ital felhasználva."});}this.emit({type:"player",hp:this.hp,cp:this.cp});}
 castSkill(id:string){
  if(id==="emberbolt"){if(this.cp<8){this.emit({type:"log",text:"Nincs elég CP a Lángszilánkhoz."});return;}this.cp-=8;this.emit({type:"player",hp:this.hp,cp:this.cp});this.attack(0);}
  else if(id==="frostnova")this.attack(1);
  else if(id==="soulrend")this.attack(2);
  else if(id==="cleave")this.attack(3);
  else if(id==="bloodhowl"||id==="ironhide"){const cost=id==="bloodhowl"?18:14;if(this.cp<cost){this.emit({type:"log",text:"Nincs elég CP a képességhez."});return;}this.cp-=cost;if(id==="bloodhowl"){this.damageMultiplier=1.65;this.hp=Math.min(this.maxHp,this.hp+Math.floor(this.maxHp*.22));this.time.delayedCall(8000,()=>this.damageMultiplier=1);this.emit({type:"log",text:"Vérüvöltés! Megnövekedett sebzés és életerő."});}else{this.damageReduction=.55;this.time.delayedCall(8000,()=>this.damageReduction=0);this.emit({type:"log",text:"Vasbőr! Csökkentett beérkező sebzés."});}this.emit({type:"player",hp:this.hp,cp:this.cp});}
 }
 attack(skill=0){
  const now=this.time.now;if(now-this.lastAttack<360)return;this.lastAttack=now;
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
 damageMob(m:Mob,damage:number){if(m.dead)return;m.hp=Math.max(0,m.hp-damage);this.drawMobBar(m);const p=project(m.x,m.y),hit=this.add.circle(p.x,p.y-25,17,0xd69b69,.42);this.tweens.add({targets:hit,alpha:0,scale:1.7,duration:180,onComplete:()=>hit.destroy()});if(m.hp<=0){m.dead=true;m.body.setVisible(false);m.bar.setVisible(false);m.label.setVisible(false);this.emit({type:"kill",name:m.name});if(m.name==="THE HOLLOW KING"||Math.random()<.78){const d=this.add.container(p.x,p.y);d.add([this.add.ellipse(0,3,24,9,0x000000,.5),this.add.star(0,-5,4,5,11,0x9bc4bc).setStrokeStyle(2,0xe7d19a)]);d.setDepth(p.y+4);this.drops.push({body:d,x:m.x,y:m.y});}if(m.name!=="THE HOLLOW KING")this.time.delayedCall(10000,()=>{m.x=Phaser.Math.Between(3,MAP-3)*TW;m.y=Phaser.Math.Between(3,MAP-3)*TW;m.hp=m.maxHp;m.dead=false;m.body.setVisible(true);m.bar.setVisible(true);m.label.setVisible(true);const q=project(m.x,m.y);m.body.setPosition(q.x,q.y);this.drawMobBar(m);});}}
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
  for(const m of this.mobs){if(m.dead)continue;const d=Phaser.Math.Distance.Between(this.heroX,this.heroY,m.x,m.y);if(d<9*TW&&d>TW*.85){const vx=this.heroX-m.x,vy=this.heroY-m.y;m.x+=vx/d*m.speed*dt;m.y+=vy/d*m.speed*dt;}else if(d<=TW*.85&&time-m.last>1050){m.last=time;this.hp=Math.max(0,this.hp-Math.max(1,m.damage*(1-this.damageReduction)-this.armor*.06));this.emit({type:"player",hp:this.hp,cp:this.cp});if(this.hp<=0){this.hp=this.maxHp;this.heroX=MAP*TW/2;this.heroY=MAP*TW;this.emit({type:"log",text:"Elestél. A menedékben térsz magadhoz."});}}const p=project(m.x,m.y);m.body.setPosition(p.x,p.y);m.body.setDepth(p.y+10);this.drawMobBar(m);}
  const hp=project(this.heroX,this.heroY);this.hero.setPosition(hp.x,hp.y+Math.sin(time/170)*1.5);this.hero.setDepth(hp.y+25);this.heroShadow.setPosition(hp.x,hp.y+10);this.heroShadow.setDepth(hp.y+1);
  this.drops=this.drops.filter(d=>{if(Phaser.Math.Distance.Between(this.heroX,this.heroY,d.x,d.y)<TW*.65){d.body.destroy();this.emit({type:"loot"});return false;}return true;});
  if(time-this.lastPulse>180){this.lastPulse=time;this.cp=Math.min(100,this.cp+.18);this.emit({type:"player",hp:this.hp,cp:this.cp});}
 }
}
export default function PhaserWorld({form,onEvent,stats,skills}:Props){const host=useRef<HTMLDivElement>(null),game=useRef<Phaser.Game|null>(null),cb=useRef(onEvent);cb.current=onEvent;useEffect(()=>{if(!host.current)return;const scene=new AshenDepths(e=>cb.current(e),form,stats,skills);game.current=new Phaser.Game({type:Phaser.AUTO,parent:host.current,width:960,height:600,backgroundColor:"#090d0b",scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},render:{antialias:true,pixelArt:false,transparent:false},scene});const onStats=(event:Event)=>{const detail=(event as CustomEvent<{damage:number;maxHp:number;armor:number;skills:Record<string,number>}>).detail;game.current?.scene.getScene("AshenDepths")?.events.emit("stats-change",detail);};window.addEventListener("dread-stats",onStats);return()=>{window.removeEventListener("dread-stats",onStats);game.current?.destroy(true);game.current=null;};},[]);useEffect(()=>{game.current?.scene.getScene("AshenDepths")?.events.emit("form-change",form);},[form]);useEffect(()=>{game.current?.scene.getScene("AshenDepths")?.events.emit("stats-change",{...stats,skills});},[stats.damage,stats.maxHp,stats.armor,skills]);return <div ref={host} className="phaser-host" aria-label="DREADWILD izometrikus akció-RPG világ"/>;}
