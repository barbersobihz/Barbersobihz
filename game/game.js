import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const $ = id => document.getElementById(id);
const fa = n => String(Math.round(n)).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]);
const sceneEl=$('scene');
let renderer,scene,camera,clock,customer,clipper,hairBits=[],clippings=[],hairGroup,hairCap,head,faceMouth,faceEyes=[],faceBrows=[],faceDetails=null,armGroups=[],hairZoneTotals={front:0,back:0,left:0,right:0,crown:0},currentCharacterId=null,currentCharacterSlug=null,eventMotionUntil=0,eventMotionType='',game={running:false,paused:false,time:75,score:0,mood:18,trim:0,started:0,elapsed:0,sound:false,lastEvent:0,drag:false,clipX:0,clipY:0,shaveCooldown:0,walkoutAt:0,zones:{front:0,back:0,left:0,right:0,crown:0}};
const GAME_URL='https://ujqhacwwyngywvnzzzci.supabase.co',GAME_KEY='sb_publishable_0eQvHu1IXWNt7Bq5tqgNlA_QTCnaTlb';
let remoteSettings={enabled:false,config:{}},remoteCharacters=[],remoteDialogues=[],remoteEvents=[];
let remoteContentReady=false,remoteLoadFailed=false,remoteLoadPromise=Promise.resolve();
let audioContext=null,clipperOsc=null,clipperGain=null,lastHapticAt=0,voiceAudio=null;
let selectedGuard=0,clipperLeverOpen=false,clipperGuardVisual=null,clipperLeverPivot=null,clipperBlade=null;
async function loadRemoteGameContent(){
 try{
  const headers={apikey:GAME_KEY};
  const [s,c,d,e]=await Promise.all([
   fetch(GAME_URL+'/rest/v1/sobi_game_settings?select=*&id=eq.1',{headers}),
   fetch(GAME_URL+'/rest/v1/sobi_game_characters?select=*&active=eq.true&order=sort_order.asc',{headers}),
   fetch(GAME_URL+'/rest/v1/sobi_game_dialogues?select=*&active=eq.true',{headers}),
   fetch(GAME_URL+'/rest/v1/sobi_game_events?select=*&active=eq.true',{headers})
  ]);
  if(!s.ok||!c.ok||!d.ok||!e.ok)throw new Error('Remote game content unavailable');
  remoteSettings=(await s.json())[0]||remoteSettings;
  remoteCharacters=await c.json();remoteDialogues=await d.json();remoteEvents=await e.json();
  const cfg=remoteSettings.config||{};
  if(Number(cfg.round_seconds)>0)game.time=Number(cfg.round_seconds);
  remoteContentReady=true;remoteLoadFailed=false;
 }catch(err){remoteLoadFailed=true;console.warn('Remote game content unavailable:',err.message)}
}
const lines=[
'«داداش فقط یه کوچولو مرتب کن!»',
'«فقط از بغل بزن، بالاها دست نزنیا!»',
'«صبر کن عکس مدل مو رو پیدا کنم…»',
'«داداش آینه رو بده ببینم چی شد!»',
'«یه ذره کوتاه‌تر… نه! همون قبلی خوب بود!»',
'«فقط قیافه‌مو عوض نکن، موهامو عوض کن!»',
'«سریع‌تر استاد، دیرم شده!»',
'«مامانم گفت زیاد کوتاه نکنم!»',
'«این ورش چرا با اون ورش فرق داره؟!»',
'«داداش من بهت اعتماد کردم‌ها…»',
'«یه سلفی بگیرم، وایسا تکون نخور!»',
'«نه نه نه! اون قسمت مال منه!»'
];
const events=[
{t:'📱 گوشی مشتری زنگ خورد؛ حواسش پرت شد!',m:7},{t:'🪞 مشتری آینه خواست؛ دست نگه دار!',m:5},
{t:'😵 مشتری یهو سرش رو تکون داد!',m:11},{t:'✂️ قیچی از روی میز افتاد!',m:4},
{t:'🚪 یکی از بیرون صدات زد؛ تمرکزت پرید!',m:6},{t:'📸 مشتری گفت: از این زاویه عکس بگیر!',m:5},
{t:'😤 «داداش اونجا رو چرا این‌جوری زدی؟!»',m:9},{t:'🤫 مشتری برای سه ثانیه ساکت شد… فرصت طلایی!',m:-4},
{t:'🧃 مشتری وسط کار نوشیدنی خواست!',m:5},{t:'🕺 مشتری با آهنگ سرش رو تکون می‌ده!',m:8}
];
function makeMat(color,rough=.72){return new THREE.MeshStandardMaterial({color,roughness:rough});}
function createStubbleMap(hex){const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;const ctx=canvas.getContext('2d');const base='#'+hex.toString(16).padStart(6,'0');ctx.fillStyle=base;ctx.fillRect(0,0,256,256);const tone=ctx.createLinearGradient(0,0,0,256);tone.addColorStop(0,'rgba(255,224,190,.10)');tone.addColorStop(.48,'rgba(120,66,48,.025)');tone.addColorStop(1,'rgba(58,35,29,.16)');ctx.fillStyle=tone;ctx.fillRect(0,0,256,256);for(let i=0;i<1050;i++){const x=Math.random()*256,y=Math.random()*256,r=.25+Math.random()*.55;ctx.fillStyle=Math.random()>.52?'rgba(75,43,33,.10)':'rgba(255,224,190,.12)';ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();}const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.userData.canvas=canvas;map.userData.context=ctx;map.userData.baseColor=base;map.userData.basePixels=ctx.getImageData(0,0,256,256);return map;}
function addStubblePatch(bit){
 const map=hairCap?.material?.map,ctx=map?.userData?.context;if(!ctx)return;
 const ratio=bit.userData.lastCutRatio??.3,previous=bit.userData.stubbleRatio??1;if(ratio>=previous-.08)return;
 // Convert the tuft center back into the scalp cap's unrotated, normalized sphere space.
 const capScale=hairCap.scale,capPosition=hairCap.position;
 const dx=(bit.position.x-capPosition.x)/Math.max(.001,capScale.x);
 const dy=(bit.position.y-capPosition.y)/Math.max(.001,capScale.y);
 const dz=(bit.position.z-capPosition.z)/Math.max(.001,capScale.z);
 const angle=hairCap.rotation.x,ca=Math.cos(angle),sa=Math.sin(angle);
 const localY=ca*dy+sa*dz,localZ=-sa*dy+ca*dz;
 const radial=Math.max(.0001,Math.hypot(dx,localY,localZ));
 const phi=Math.atan2(localZ,-dx),u=(1-((phi/(Math.PI*2))%1+1)%1)%1;
 const theta=Math.acos(Math.max(-1,Math.min(1,localY/radial)));
 const x=u*256,y=Math.max(0,Math.min(255,(1-theta/Math.PI)*256));
 const density=ratio<=.12?34:ratio<=.22?27:18;
 for(let i=0;i<density;i++){const seed=(bit.id*9301+i*49297+233280)%233280,rand=seed/233280,a=rand*Math.PI*2,spread=ratio<=.12?6.1:ratio<=.22?5.7:5.2,r=Math.sqrt(((seed*9301)%233280)/233280)*spread,alpha=ratio<=.12?.48:ratio<=.22?.39:.29,dot=.48+rand*.48;ctx.fillStyle=i%4===0?'rgba(255,225,195,.16)':'rgba(42,27,22,'+alpha+')';ctx.beginPath();ctx.arc((x+Math.cos(a)*r+256)%256,y+Math.sin(a)*r,dot,0,Math.PI*2);ctx.fill();}
 bit.userData.stubbleApplied=true;bit.userData.stubbleRatio=ratio;map.needsUpdate=true;
}
function resetStubble(){const map=hairCap?.material?.map,ctx=map?.userData?.context,pixels=map?.userData?.basePixels;if(!ctx||!pixels)return;ctx.putImageData(pixels,0,0);map.needsUpdate=true;}
function addMesh(parent,geo,mat,pos,scale){const m=new THREE.Mesh(geo,mat);m.position.set(...pos);if(scale)m.scale.set(...scale);parent.add(m);return m;}
function spawnClippings(point){
 if(!scene)return;
 for(let i=0;i<3;i++){
  const fleck=addMesh(scene,new THREE.SphereGeometry(.012+Math.random()*.012,6,5),makeMat(0x30241d),[point.x+(Math.random()-.5)*.07,point.y+(Math.random()-.5)*.05,point.z+.04]);
  fleck.userData.velocity=new THREE.Vector3((Math.random()-.5)*.65,.35+Math.random()*.55,(Math.random()-.5)*.3);
  fleck.userData.life=.38+Math.random()*.18;clippings.push(fleck);
 }
 while(clippings.length>54){const old=clippings.shift();scene.remove(old);old.geometry.dispose();old.material.dispose();}
}
function init3D(){
 hairBits=[];clippings=[];faceEyes=[];armGroups=[];
 scene=new THREE.Scene();scene.background=new THREE.Color(0x27231d);scene.fog=new THREE.Fog(0x27231d,8,19);
 camera=new THREE.PerspectiveCamera(34,1,.1,100);camera.position.set(0,2.45,8.8);camera.lookAt(0,1.75,0);
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'});renderer.setPixelRatio(Math.min(devicePixelRatio,sceneEl.clientWidth<600?1.35:1.7));renderer.shadowMap.enabled=false;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;sceneEl.prepend(renderer.domElement);
 scene.add(new THREE.HemisphereLight(0xffe8c4,0x27212a,2.1));
 const key=new THREE.DirectionalLight(0xffd79a,3.2);key.position.set(-3,7,5);scene.add(key);
 const rim=new THREE.PointLight(0x4e91a2,24,10);rim.position.set(3,3,1);scene.add(rim);
 const floor=addMesh(scene,new THREE.PlaneGeometry(30,30),makeMat(0x25211c),[0,-.05,0]);floor.rotation.x=-Math.PI/2;
 const wall=addMesh(scene,new THREE.PlaneGeometry(16,8),makeMat(0x332b22),[0,3,-3.5]);wall.rotation.y=0;
 const mirror=addMesh(scene,new THREE.BoxGeometry(3.5,2.6,.12),makeMat(0x9ba6a5,.25),[0,3.1,-3.38]);mirror.material.metalness=.55;
 const frame=addMesh(scene,new THREE.BoxGeometry(3.75,2.85,.13),makeMat(0xb28a48),[0,3.1,-3.48]);frame.position.z=-3.56;
 // Warm mirror bulbs and a narrow floating shelf add salon depth without extra lights.
 const bulbMat=new THREE.MeshStandardMaterial({color:0xffe1a1,emissive:0xffb84d,emissiveIntensity:1.25,roughness:.28});
 for(let n=0;n<5;n++){const x=-1.48+n*.74;addMesh(scene,new THREE.SphereGeometry(.055,10,8),bulbMat,[x,4.38,-3.34]);addMesh(scene,new THREE.SphereGeometry(.055,10,8),bulbMat,[x,1.82,-3.34]);}
 for(let n=0;n<3;n++){const y=2.35+n*.68;addMesh(scene,new THREE.SphereGeometry(.05,10,8),bulbMat,[-1.78,y,-3.34]);addMesh(scene,new THREE.SphereGeometry(.05,10,8),bulbMat,[1.78,y,-3.34]);}
 const mirrorShelf=addMesh(scene,new THREE.BoxGeometry(2.8,.09,.32),makeMat(0x4b3525,.65),[0,1.68,-3.05]);
 addMesh(scene,new THREE.BoxGeometry(2.86,.035,.34),makeMat(0xb28a48,.45),[0,1.735,-3.05]);
 for(let i=0;i<3;i++){const p=addMesh(scene,new THREE.CylinderGeometry(.035,.035,2.3,10),makeMat(0xc9a15a),[-3.1+i*3.1,2.7,-3.3]);}
 // compact barber trolley: visible tools and products make the salon feel lived-in.
 const trolley=new THREE.Group();scene.add(trolley);trolley.position.set(-2.05,0,.28);
 const steel=makeMat(0x777b7d,.32),darkSteel=makeMat(0x292d30,.55);
 addMesh(trolley,new THREE.BoxGeometry(.82,.075,.58),darkSteel,[0,.48,0]);
 addMesh(trolley,new THREE.BoxGeometry(.82,.065,.58),steel,[0,1.02,0]);
 for(const x of [-.34,.34])for(const z of [-.22,.22]){
  addMesh(trolley,new THREE.CylinderGeometry(.025,.025,.98,8),steel,[x,.75,z]);
  const wheel=addMesh(trolley,new THREE.CylinderGeometry(.075,.075,.045,12),darkSteel,[x,.09,z]);wheel.rotation.z=Math.PI/2;
 }
 const productColors=[0x2e8c83,0xb78b45,0x394d78];
 for(let n=0;n<3;n++){
  const x=-.25+n*.25,bodyMat=makeMat(productColors[n],.48);
  addMesh(trolley,new THREE.CylinderGeometry(.075,.085,.31,12),bodyMat,[x,1.205,-.055]);
  addMesh(trolley,new THREE.CylinderGeometry(.045,.045,.075,10),steel,[x,1.395,-.055]);
  addMesh(trolley,new THREE.CylinderGeometry(.052,.052,.025,10),darkSteel,[x,1.445,-.055]);
 }
 // folded dark towel and a gold barber comb on the upper tray.
 addMesh(trolley,new THREE.BoxGeometry(.28,.045,.2),makeMat(0x202126,.95),[.19,1.075,.16]);
 const comb=addMesh(trolley,new THREE.BoxGeometry(.38,.025,.075),makeMat(0xb99a61,.55),[-.19,1.075,.16]);comb.rotation.y=-.12;
 for(let tooth=0;tooth<9;tooth++)addMesh(trolley,new THREE.BoxGeometry(.012,.035,.018),makeMat(0xb99a61,.55),[-.35+tooth*.04,1.045,.19]);
 // chair and base
 const chair=new THREE.Group();scene.add(chair);
 addMesh(chair,new THREE.CylinderGeometry(.16,.28,.16,24),makeMat(0x171719),[0,.12,0]);
 addMesh(chair,new THREE.CylinderGeometry(.09,.12,1.15,16),makeMat(0x77716a),[0,.72,0]);
 addMesh(chair,new THREE.BoxGeometry(1.55,1.55,.28),makeMat(0x4a2020),[0,1.7,-.12]);
 addMesh(chair,new THREE.BoxGeometry(1.45,.35,.95),makeMat(0x592929),[0,1.1,.18]);
 addMesh(chair,new THREE.BoxGeometry(1.9,.18,.35),makeMat(0x171719),[-1,1.55,.18]);
 addMesh(chair,new THREE.BoxGeometry(1.9,.18,.35),makeMat(0x171719),[1,1.55,.18]);
 // customer body/head
 customer=new THREE.Group();scene.add(customer);customer.position.set(0,0,.2);
 const shirt=makeMat(0x263c40);addMesh(customer,new THREE.CylinderGeometry(.55,.75,1.25,24),shirt,[0,1.75,0]);
 addMesh(customer,new THREE.SphereGeometry(.27,20,16),makeMat(0xc58b65),[0,2.35,.02],[1,.65,.8]);
 head=new THREE.Group();customer.add(head);head.position.set(0,3.0,.05);
 addMesh(head,new THREE.SphereGeometry(.72,32,24),makeMat(0xb97852),[0,0,0],[.82,1.02,.78]);
 // ears, nose, eyes, eyebrows, mouth
 const skin=makeMat(0xb97852),dark=makeMat(0x201713),white=makeMat(0xf2e8d8),iris=makeMat(0x2a2018);
 for(const x of [-.68,.68]){addMesh(head,new THREE.SphereGeometry(.19,16,12),skin,[x,-.03,0],[.55,.8,.55]);addMesh(head,new THREE.SphereGeometry(.07,12,10),makeMat(0x8d4d3c),[x*1.07,-.03,.08]);}
 for(const x of [-.27,.27]){const eye=addMesh(head,new THREE.SphereGeometry(.105,16,12),white,[x,.12,.62]);faceEyes.push(eye);const pupil=addMesh(head,new THREE.SphereGeometry(.05,12,10),iris,[x,.12,.71]);faceEyes.push(pupil);const brow=addMesh(head,new THREE.BoxGeometry(.22,.045,.06),dark,[x,.3,.61]);faceBrows.push(brow);}
 addMesh(head,new THREE.ConeGeometry(.12,.27,4),skin,[0,-.03,.67],[.8,1,.7]).rotation.x=Math.PI;
 faceMouth=addMesh(head,new THREE.BoxGeometry(.27,.045,.05),dark,[0,-.35,.62]);
faceDetails=new THREE.Group();head.add(faceDetails);
function updateCharacterDetails(visual){
 while(faceDetails.children.length){const child=faceDetails.children[0];faceDetails.remove(child);if(child.geometry)child.geometry.dispose();if(child.material)child.material.dispose();}
 const metal=makeMat(0xb99a61,.35);
 if(visual==='bandari'||visual==='standard'){
  const m=makeMat(visual==='bandari'?0x211713:0x3a241b);
  addMesh(faceDetails,new THREE.SphereGeometry(.13,14,10),m,[-.105,-.23,.635],[1.25,.58,.55]);
  addMesh(faceDetails,new THREE.SphereGeometry(.13,14,10),m,[.105,-.23,.635],[1.25,.58,.55]);
  if(visual==='bandari')addMesh(faceDetails,new THREE.SphereGeometry(.105,12,8),m,[0,-.3,.62],[.72,.55,.45]);
 }else if(visual==='picky'||visual==='perfectionist'){
  for(const x of [-.27,.27]){const ring=addMesh(faceDetails,new THREE.TorusGeometry(.145,.018,8,24),metal,[x,.12,.65]);ring.scale.y=.82;}
  addMesh(faceDetails,new THREE.BoxGeometry(.13,.025,.025),metal,[0,.12,.65]);
  for(const x of [-.44,.44])addMesh(faceDetails,new THREE.BoxGeometry(.05,.025,.025),metal,[x,.12,.62]);
 }else if(visual==='kid'){
  const freckle=makeMat(0x9b5844);
  for(const x of [-.38,-.31,-.24,.24,.31,.38])addMesh(faceDetails,new THREE.SphereGeometry(.018,8,6),freckle,[x,-.13+Math.abs(x)*.08,.65]);
 }
}
 // hair cap and clumps
 hairGroup=new THREE.Group();head.add(hairGroup);hairGroup.position.y=.38;
 const hairMat=makeMat(0x211a17,.92);
 hairCap=addMesh(hairGroup,new THREE.SphereGeometry(.68,32,20,0,Math.PI*2,0,Math.PI*.56),new THREE.MeshStandardMaterial({map:createStubbleMap(0xb97852),roughness:.9}),[0,.1,-.02],[.93,.78,.9]);hairCap.rotation.x=-.1;
 const hairTuftGeometry=new THREE.SphereGeometry(1,10,8);for(let i=0;i<156;i++){const a=i*2.399963229728653,r=.055+Math.sqrt((i+.5)/156)*.55,x=Math.cos(a)*r,z=Math.sin(a)*r*.74,y=.13+Math.sqrt(Math.max(0,1-(r/.7)**2))*.265+(Math.random()-.5)*.022,tuftRadius=.067+Math.random()*.019;const crown=r<.205,bit=addMesh(hairGroup,hairTuftGeometry,hairMat,[x,y,z],[tuftRadius*.86,tuftRadius*(crown?1.72:1.48),tuftRadius*.78]);bit.rotation.x=-.34+(Math.random()-.5)*.18;bit.rotation.z=Math.max(-.34,Math.min(.34,x*.62))+(Math.random()-.5)*.12;bit.userData.shaved=false;bit.userData.baseScale=bit.scale.clone();bit.userData.zone=crown?'crown':x<-.2?'left':x>.2?'right':z<-.12?'back':'front';bit.userData.flow={x:bit.rotation.x,z:bit.rotation.z};hairBits.push(bit);}hairZoneTotals={front:0,back:0,left:0,right:0,crown:0};for(const bit of hairBits)hairZoneTotals[bit.userData.zone]++;
 // barber cape and articulated arms
 addMesh(customer,new THREE.ConeGeometry(.95,.9,32,1,true),makeMat(0x171719),[0,1.72,.03],[1,.8,1]);
 for(const side of [-1,1]){const arm=new THREE.Group();arm.position.set(side*.62,2.08,.08);customer.add(arm);const upper=addMesh(arm,new THREE.CapsuleGeometry(.105,.46,4,8),skin,[side*.08,-.23,.02]);upper.rotation.z=side*.24;addMesh(arm,new THREE.SphereGeometry(.13,12,10),skin,[side*.16,-.52,.06]);armGroups.push(arm);}
 // clipper
 clipper=new THREE.Group();scene.add(clipper);
 // Compact, recognizable clipper housing with grip, blade plate and fasteners.
 const housing=addMesh(clipper,new THREE.BoxGeometry(.235,.43,.205),makeMat(0x202328,.42),[0,-.015,0]);housing.rotation.z=-.32;
 const grip=addMesh(clipper,new THREE.BoxGeometry(.19,.22,.212),makeMat(0x34383b,.82),[0,-.17,.006]);grip.rotation.z=-.32;
 for(let rib=0;rib<4;rib++){const line=addMesh(clipper,new THREE.BoxGeometry(.145,.012,.012),makeMat(0x777b7d),[0,-.12+rib*.045,.112]);line.rotation.z=-.32;}
 addMesh(clipper,new THREE.BoxGeometry(.255,.075,.225),makeMat(0xb9a16a,.32),[0,.225,0]);
 clipperBlade=addMesh(clipper,new THREE.BoxGeometry(.245,.035,.215),makeMat(0xc4c8c8,.28),[0,.273,.006]);
 for(let tooth=0;tooth<9;tooth++)addMesh(clipper,new THREE.BoxGeometry(.014,.055,.018),makeMat(0xe0e0d9,.3),[-.105+tooth*.026,.307,.02]);
 for(const x of [-.085,.085]){const screw=addMesh(clipper,new THREE.CylinderGeometry(.018,.018,.012,12),makeMat(0x777d80,.25),[x,.247,.117]);screw.rotation.x=Math.PI/2;}
 clipperLeverPivot=new THREE.Group();clipperLeverPivot.position.set(-.133,-.015,.04);clipper.add(clipperLeverPivot);
 const lever=addMesh(clipperLeverPivot,new THREE.BoxGeometry(.025,.17,.035),makeMat(0xb9a16a,.34),[0,-.075,0]);lever.rotation.z=-.18;
 clipperGuardVisual=new THREE.Group();clipper.add(clipperGuardVisual);
 addMesh(clipperGuardVisual,new THREE.BoxGeometry(.235,.035,.205),makeMat(0x34383a),[0,.315,.015]);
 for(let tooth=0;tooth<7;tooth++)addMesh(clipperGuardVisual,new THREE.BoxGeometry(.018,.13,.025),makeMat(0x9a9b97),[-.09+tooth*.03,.385,.02]);
 clipperGuardVisual.visible=false;
 clipper.visible=false;
 let activePixelRatio=renderer.getPixelRatio();const resize=()=>{const w=Math.max(1,sceneEl.clientWidth),h=Math.max(1,sceneEl.clientHeight),nextPixelRatio=Math.min(devicePixelRatio,w<600?1.35:1.7);if(Math.abs(nextPixelRatio-activePixelRatio)>.01){activePixelRatio=nextPixelRatio;renderer.setPixelRatio(activePixelRatio);}renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();};new ResizeObserver(resize).observe(sceneEl);resize();
 clock=new THREE.Clock();$('scene').querySelector('.loading').style.display='none';animate();
}
function animate(){requestAnimationFrame(animate);if(!renderer)return;const t=clock.getElapsedTime();if(customer){const active=game.running&&!game.paused;const eventMotion=active&&Date.now()<eventMotionUntil;const mood=game.mood/100;const personality=currentPersonality;head.rotation.y=eventMotion&&eventMotionType==='shake'?Math.sin(t*27)*.24:active?Math.sin(t*personality.tempo)*personality.idle:Math.sin(t*.6)*.025;head.rotation.z=eventMotion&&eventMotionType==='shake'?Math.sin(t*31)*.09:eventMotion&&eventMotionType==='pose'?.13:active?Math.sin(t*2.2)*(.018+mood*.035):0;head.rotation.x=eventMotion&&eventMotionType==='sneeze'?-0.22+Math.sin(t*34)*.08:eventMotion&&eventMotionType==='flinch'?-0.12+Math.sin(t*25)*.045:eventMotion&&eventMotionType==='reach'?.045:0;customer.position.y=active?Math.sin(t*(personality.tempo+.5))*(visual==='kid'?.032:.018):0;customer.rotation.y=eventMotion&&eventMotionType==='turn'?Math.sin(t*9)*.18:eventMotion&&eventMotionType==='dance'?Math.sin(t*8)*.11:eventMotion&&eventMotionType==='pose'?Math.sin(t*3)*.035:0;if(faceMouth)faceMouth.scale.y=1+mood*2.4;if(faceMouth)faceMouth.rotation.z=mood>.72?Math.sin(t*18)*.18:0;const angry=Math.max(0,(game.mood-42)/58);faceBrows.forEach((b,i)=>{b.rotation.z=(i===0?1:-1)*angry*.32+(eventMotion&&eventMotionType==='shake'?Math.sin(t*22+i)*.08:0);b.position.y=.3-angry*.035;});const eventBlink=eventMotion&&eventMotionType==='blink';const naturalBlink=Math.sin(t*2.7)>.985;faceEyes.forEach(e=>{const closed=eventBlink?Math.sin(t*46)>0:naturalBlink;e.scale.y=closed?.12:1;});armGroups.forEach((a,i)=>{a.rotation.z=eventMotion&&eventMotionType==='shake'?(i?-.35:.35):eventMotion&&eventMotionType==='flinch'?(i?-.48:.48)+Math.sin(t*24+i)*.06:eventMotion&&eventMotionType==='reach'?(i?-.72:.12):eventMotion&&eventMotionType==='dance'?Math.sin(t*8+i)*.3:eventMotion&&eventMotionType==='pose'?(i?-.58:.58):Math.sin(t*(personality.tempo+.3)+i)*personality.idle*.34;});}renderer.toneMappingExposure=1.15;for(let i=clippings.length-1;i>=0;i--){const fleck=clippings[i];fleck.userData.life-=1/60;fleck.userData.velocity.y-=1.25/60;fleck.position.addScaledVector(fleck.userData.velocity,1/60);fleck.rotation.x+=.08;fleck.rotation.y+=.11;if(fleck.userData.life<=0){scene.remove(fleck);fleck.geometry.dispose();fleck.material.dispose();clippings.splice(i,1);}}for(const bit of hairBits){if(bit.userData.cutStartedAt!==undefined){const p=Math.min(1,(performance.now()-bit.userData.cutStartedAt)/(bit.userData.cutDuration||180));const ease=1-Math.pow(1-p,3),from=bit.userData.cutFrom||bit.userData.baseScale,target=bit.userData.cutTargetScale||shavedHairScale;bit.scale.set(from.x+(target.x-from.x)*ease,from.y+(target.y-from.y)*ease,from.z+(target.z-from.z)*ease);if(p>=1){bit.userData.cutting=false;if(bit.userData.shaved)bit.visible=false;delete bit.userData.cutStartedAt;}}}if(clipper?.visible){clipperTarget.set(game.clipX,game.clipY,1.1);clipper.position.lerp(clipperTarget,.28);const buzz=Math.sin(t*92);clipper.rotation.z=-.5+buzz*.018;clipper.position.z=1.1+buzz*.006;if(clipperBlade)clipperBlade.position.x=Math.sin(t*145)*.009;if(clipperLeverPivot)clipperLeverPivot.rotation.z=clipperLeverOpen?-.24:-.04;}else{if(clipperBlade)clipperBlade.position.x=0;if(clipperLeverPivot)clipperLeverPivot.rotation.z=clipperLeverOpen?-.24:-.04;}renderer.render(scene,camera);}
function weightedPick(items,weightOf=x=>Number(x.weight)||1){
 const valid=items.filter(x=>Number(weightOf(x))>0);if(!valid.length)return null;
 const total=valid.reduce((n,x)=>n+Number(weightOf(x)),0);let roll=Math.random()*total;
 for(const item of valid){roll-=Number(weightOf(item));if(roll<=0)return item;}return valid[valid.length-1];
}
function randomizeCustomer(){
 const canonical=s=>({'customer-normal':'normal','customer-bandar':'bandari','customer-rushed':'rushed','customer-kid':'kid','customer-picky':'picky','perfectionist':'picky'}[s]||s);const unique=new Map();for(const c of remoteCharacters.filter(x=>x.character_role==='customer'&&x.active!==false)){const key=canonical(c.slug),old=unique.get(key);if(!old||(c.slug===key&&old.slug!==key))unique.set(key,c);}const remoteNames=[...unique.values()];let available=remoteNames.filter(c=>c.id!==lastCharacterId);if(!available.length)available=remoteNames;const picked=available.length?available[Math.floor(Math.random()*available.length)]:null;lastCharacterId=picked?.id||null;
 const looks=[
  {hair:0x201713,shirt:0x263c40,skin:0xb97852,dialogue:'«داداش فقط یه کوچولو مرتب کن!»'},
  {hair:0x30251d,shirt:0x35402d,skin:0xd09a70,dialogue:'«استاد عجله دارم، ولی تمیز دربیاریا!»'},
  {hair:0x17191d,shirt:0x343044,skin:0x9e654d,dialogue:'«از پشت سرم هم حواست باشه، عکس می‌گیرم!»'},
  {hair:0x4b3021,shirt:0x3b2525,skin:0xc58c68,dialogue:'«من خودم دقیق می‌دونم چی می‌خوام… فکر کنم!»'}
 ];
 const look=looks[Math.floor(Math.random()*looks.length)];
 if(picked&&remoteDialogues.length){const linesFor=remoteDialogues.filter(d=>d.character_id===picked.id&&d.active!==false);const chosen=pickDialogue(linesFor);if(chosen){say(chosen.line_text);playVoice(chosen.audio_path);}else say(picked.display_name+'؛ «خب استاد، شروع کنیم!»');}
 currentCharacterId=picked?.id||null;currentCharacterSlug=picked?.slug||null;const visual=picked?.visual_key||'';currentPersonality=CHARACTER_PERSONALITIES[visual]||CHARACTER_PERSONALITIES.standard;
 const palette={standard:{hair:0x201713,shirt:0x263c40,skin:0xb97852},bandari:{hair:0x251713,shirt:0x1f5260,skin:0xc88a61},perfectionist:{hair:0x171719,shirt:0x343044,skin:0x9e654d},picky:{hair:0x17191d,shirt:0x343044,skin:0x9e654d},rushed:{hair:0x30251d,shirt:0x6a3827,skin:0xd09a70},kid:{hair:0x4b3021,shirt:0x3b603e,skin:0xc58c68},stylish:{hair:0x19151b,shirt:0x4a315c,skin:0xb97852}};
 const chosenLook=palette[visual]||look;
 if(faceDetails)updateCharacterDetails(visual);
 if(hairGroup)hairBits.forEach(m=>m.material.color.setHex(chosenLook.hair));if(hairCap){hairCap.material.map?.dispose();hairCap.material.map=createStubbleMap(chosenLook.skin);hairCap.material.color.setHex(0xffffff);hairCap.material.needsUpdate=true;}if(hairCap){hairCap.scale.set(visual==='kid'?.78:.93,visual==='stylish'?.92:visual==='kid'?.72:.78,visual==='bandari'?1.02:.9);hairCap.position.y=visual==='stylish'?.17:visual==='rushed'?.05:.1;}if(customer){customer.scale.setScalar(visual==='kid'?.84:visual==='bandari'?1.06:visual==='rushed'?.97:1);customer.position.y=visual==='kid'?.02:0;customer.rotation.set(visual==='rushed'?.035:0,0,0);}
 if(customer?.children[0]?.material?.color)customer.children[0].material.color.setHex(chosenLook.shirt);armGroups.forEach(a=>a.children.forEach(m=>{if(m.material?.color)m.material.color.setHex(chosenLook.skin)}));
 if(head?.children[0]?.material?.color)head.children[0].material.color.setHex(chosenLook.skin);
 if(!picked)say(look.dialogue);
}
function updateHud(){const pct=Math.round(game.trim/Math.max(1,hairBits.length)*100);$('timer').textContent=fa(game.time);$('score').textContent=fa(game.score);$('moodValue').textContent=fa(game.mood)+'٪';$('moodBar').style.width=game.mood+'%';const v=$('trimValue'),b=$('trimBar');if(v)v.textContent=fa(pct)+'٪';if(b)b.style.width=pct+'%';}
function say(s){$('dialogue').textContent=s;}
function initAudio(){if(!game.sound)return;try{const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return;if(!audioContext)audioContext=new Ctx();if(audioContext.state==='suspended')audioContext.resume();}catch(e){}}
function playTrimSound(){if(!game.sound)return;initAudio();if(!audioContext)return;try{const o=audioContext.createOscillator(),g=audioContext.createGain();o.type='sawtooth';o.frequency.value=105+Math.random()*35;g.gain.setValueAtTime(.0001,audioContext.currentTime);g.gain.exponentialRampToValueAtTime(.018,audioContext.currentTime+.012);g.gain.exponentialRampToValueAtTime(.0001,audioContext.currentTime+.075);o.connect(g);g.connect(audioContext.destination);o.start();o.stop(audioContext.currentTime+.08);}catch(e){}}
function playVoice(path){if(!game.sound||!path)return;if(voiceAudio){voiceAudio.pause();voiceAudio.currentTime=0;}voiceAudio=new Audio(path);voiceAudio.preload='none';voiceAudio.volume=.72;voiceAudio.play().catch(()=>{});}
const CHARACTER_PERSONALITIES={standard:{idle:.07,tempo:1.4},bandari:{idle:.13,tempo:2.2},picky:{idle:.035,tempo:.8},perfectionist:{idle:.03,tempo:.7},rushed:{idle:.11,tempo:2.7},kid:{idle:.16,tempo:2.4},stylish:{idle:.055,tempo:1.1}};let currentPersonality=CHARACTER_PERSONALITIES.standard;
let startPending=false;
async function loadPublicLeaderboard(){
 const panel=$('publicLeaderboard'),list=$('leaderboardList'),status=$('leaderboardStatus');
 if(!panel||remoteSettings.config?.public_leaderboard!==true){if(panel)panel.hidden=true;return;}
 panel.hidden=false;status.textContent='در حال دریافت جدول…';list.replaceChildren();
 try{
  const response=await fetch(GAME_URL+'/rest/v1/sobi_game_scores?select=player_alias,score,elapsed_seconds,created_at&approved=eq.true&order=score.desc,elapsed_seconds.asc,created_at.asc&limit=10',{headers:{apikey:GAME_KEY}});
  if(!response.ok)throw new Error('leaderboard unavailable');
  const rows=await response.json();
  list.replaceChildren();
  if(!rows.length){status.textContent='هنوز امتیاز تأییدشده‌ای ثبت نشده؛ اولین استاد باش!';return;}
  rows.forEach((row,index)=>{
   const li=document.createElement('li'),name=document.createElement('span'),score=document.createElement('b');
   name.textContent=(index+1)+'. '+String(row.player_alias||'استاد').slice(0,24);
   score.textContent=fa(Number(row.score)||0)+' امتیاز';
   li.append(name,score);list.append(li);
  });
  status.textContent='فقط امتیازهای تأییدشده مدیریت نمایش داده می‌شوند.';
 }catch(error){status.textContent='فعلاً دریافت جدول ممکن نیست؛ بعداً دوباره تلاش کن.';console.warn('Leaderboard load failed:',error.message);}
}
async function start(){
 if(startPending||game.running)return;
 startPending=true;
 $('startBtn').disabled=true;$('againBtn').disabled=true;
 try{
  remoteLoadPromise=loadRemoteGameContent();
  await remoteLoadPromise;
  if(remoteLoadFailed||!remoteContentReady){
   say('اتصال بازی برقرار نشد. اینترنت را بررسی کن و دوباره تلاش کن.');
   $('intro').hidden=false;$('result').hidden=true;return;
  }
  if(remoteSettings.config?.public_leaderboard===true)await loadPublicLeaderboard();
  else{const panel=$('publicLeaderboard');if(panel)panel.hidden=true;}
  if(remoteSettings.enabled===false){
   say('بازی فعلاً توسط مدیریت غیرفعال شده است.');
   $('intro').hidden=false;$('result').hidden=true;return;
  }
  const cfg=remoteSettings.config||{};
  eventMotionType='';eventMotionUntil=0;game={...game,running:true,paused:false,time:Math.max(30,Math.min(180,Number(cfg.round_seconds)||75)),score:0,mood:Math.max(0,Math.min(100,Number(cfg.starting_mood??18))),trim:0,started:Date.now(),elapsed:0,lastEvent:Date.now(),drag:false,clipX:0,clipY:0,shaveCooldown:0,walkoutAt:0,zones:{front:0,back:0,left:0,right:0,crown:0}};
  resetStubble();
  hairBits.forEach(b=>{b.visible=true;b.userData.shaved=false;b.userData.trimmed=false;b.userData.cutting=false;b.userData.stubbleApplied=false;delete b.userData.stubbleRatio;delete b.userData.lastCutRatio;delete b.userData.cutTarget;delete b.userData.cutStartedAt;delete b.userData.cutFrom;delete b.userData.cutTargetScale;if(b.userData.baseScale)b.scale.copy(b.userData.baseScale);});
  randomizeCustomer();$('intro').hidden=true;$('result').hidden=true;
  $('pauseBtn').disabled=false;$('pauseBtn').textContent='Ⅱ مکث';
  $('touchHint').textContent='ماشین اصلاح رو روی موها بکش';
  clipper.visible=false;lastStrokePoint=null;gameLoop();updateHud();
 }catch(err){
  console.error('Game start failed:',err);
  say('شروع بازی انجام نشد؛ دوباره تلاش کن.');
  $('intro').hidden=false;$('result').hidden=true;
 }finally{
  startPending=false;$('startBtn').disabled=false;$('againBtn').disabled=false;
 }
}
let loopId=null,eventCooldowns={},lastCharacterId=null,recentDialogueIds=[],lastStrokePoint=null;
function pickDialogue(pool){const usable=pool.filter(d=>d.active!==false);if(!usable.length)return null;let fresh=usable.filter(d=>!recentDialogueIds.includes(d.id));if(!fresh.length){recentDialogueIds=[];fresh=usable;}const chosen=weightedPick(fresh,d=>d.weight);if(chosen){recentDialogueIds.push(chosen.id);if(recentDialogueIds.length>Math.min(6,usable.length))recentDialogueIds.shift();}return chosen;}
function chooseEvent(){
 const now=Date.now(),source=remoteContentReady?remoteEvents:events;
 const canonical=s=>({'head-move':'head_move','mom-call':'mom_call','mirror-demand':'mirror_now','phone-ring':'phone_call','viral-selfie':'selfie','photo-pose':'selfie','style_photo':'selfie','late_friend':'second-customer','door_call':'second-customer','scissors_drop':'scissors_drop'}[s]||s);
 const unique=new Map();
 for(const ev of source.filter(x=>x.active!==false)){const key=canonical(ev.slug||ev.t||ev.title);const prior=unique.get(key);if(!prior||(ev.slug===key&&prior.slug!==key))unique.set(key,ev);}
 const currentSlug=currentCharacterSlug;
 const eligible=[...unique.values()].filter(ev=>{const meta=ev.metadata||{};const minTime=Number(meta.min_elapsed_seconds||0),maxTime=Number(meta.max_elapsed_seconds||9999);const only=Array.isArray(meta.character_slugs)?meta.character_slugs:[];const charOK=!only.length||only.includes(currentSlug);const windowOK=game.elapsed>=minTime&&game.elapsed<=maxTime;const cooled=now-(eventCooldowns[canonical(ev.slug||ev.t)]||0)>=Math.max(0,Number(ev.cooldown_seconds??ev.cooldown??12))*1000;return charOK&&windowOK&&cooled;});
 // One event roll per interval prevents many independent percentages from
 // stacking into an almost-guaranteed interruption.
 const cfg=remoteSettings.config||{};
 const difficulty=(cfg.difficulty||'normal');
 const eventChance={easy:22,normal:34,hard:46,chaos:58}[difficulty]||34;
 if(Math.random()*100>=eventChance)return null;
 const rarityFactor={common:1,uncommon:.58,rare:.20,legendary:.045};
 const ev=weightedPick(eligible,x=>{
  const rarity=String(x.rarity||'common').toLowerCase();
  const configured=Math.max(0,Math.min(100,Number(x.probability)||0));
  return configured*(rarityFactor[rarity]??1);
 });
 if(!ev)return null;
 const slug=canonical(ev.slug||ev.t);eventCooldowns[slug]=now;
 return {t:ev.message||ev.t||ev.title,m:Number(ev.mood_delta??ev.m)||0,score:Number(ev.score_delta??ev.score)||0,slug};
}
function gameLoop(){
 if(loopId)clearInterval(loopId);eventCooldowns={};recentDialogueIds=[];
 loopId=setInterval(()=>{
  if(!game.running||game.paused)return;
  game.time--;game.elapsed++;
  const difficulty=(remoteSettings.config||{}).difficulty||'normal';const moodRate={easy:1,normal:2,hard:3,chaos:4}[difficulty]||2;if(game.time%5===0&&game.mood<100)game.mood=Math.min(100,game.mood+moodRate);
  let eventShown=false;
  const eventGap={easy:9000,normal:7000,hard:5500,chaos:4000}[difficulty]||7000;if(Date.now()-game.lastEvent>eventGap+Math.random()*3500){
   const ev=chooseEvent();
   if(ev){say(ev.t);const slug=String(ev.slug||'');if(/sneeze/.test(slug)){eventMotionType='sneeze';eventMotionUntil=Date.now()+850;}else if(/head[_-]?move|complaint/.test(slug)){eventMotionType='shake';eventMotionUntil=Date.now()+1050;}else if(/mirror|selfie|photo|style_photo/.test(slug)){eventMotionType='pose';eventMotionUntil=Date.now()+1500;}else if(/phone|mom[_-]?call|door_call|second-customer/.test(slug)){eventMotionType='turn';eventMotionUntil=Date.now()+1250;}else if(/dance/.test(slug)){eventMotionType='dance';eventMotionUntil=Date.now()+1800;}else if(/scissors_drop|clipper-buzz/.test(slug)){eventMotionType='flinch';eventMotionUntil=Date.now()+950;}else if(/drink/.test(slug)){eventMotionType='reach';eventMotionUntil=Date.now()+1250;}else if(/power_flicker/.test(slug)){eventMotionType='blink';eventMotionUntil=Date.now()+900;}game.mood=Math.max(0,Math.min(100,game.mood+Number(ev.m||0)));game.score=Math.max(0,game.score+Number(ev.score||0));eventShown=true;}
   game.lastEvent=Date.now();
  }
  if(!eventShown&&Math.random()<.13){const pool=remoteDialogues.filter(d=>d.active!==false&&d.character_id===currentCharacterId);const next=pickDialogue(pool);if(next){say(next.line_text);playVoice(next.audio_path);}else if(lines.length>1)say(lines[1+Math.floor(Math.random()*(lines.length-1))]);}
  updateHud();if(game.mood>=100){if(!game.walkoutAt)game.walkoutAt=Date.now();else if(Date.now()-game.walkoutAt>=2200){finish('walkout');return;}}else game.walkoutAt=0;if(game.time<=0)finish('time');
 },1000);
}
let scoreSubmissionPending=false,scoreSubmitted=false;
async function submitFinishedScore(){
 const button=$('submitScoreBtn'),status=$('scoreSubmitStatus'),alias=$('playerAlias')?.value?.trim()||'';
 if(scoreSubmissionPending||scoreSubmitted)return;
 if(alias.length<2){status.textContent='برای ثبت امتیاز، یک اسم نمایشی حداقل دوحرفی بنویس.';$('playerAlias').focus();return;}
 scoreSubmissionPending=true;button.disabled=true;status.textContent='در حال ثبت امن امتیاز…';
 try{
  const response=await fetch(GAME_URL+'/rest/v1/rpc/sobi_submit_game_score',{method:'POST',headers:{apikey:GAME_KEY,'Content-Type':'application/json'},body:JSON.stringify({p_player_alias:alias,p_score:Math.max(0,Math.min(10000,Math.round(game.score))),p_elapsed_seconds:Math.max(1,Math.min(180,Math.round(game.elapsed))),p_result_key:game.walkoutAt?'walkout':'time'})});
  if(!response.ok){const detail=(await response.text()).slice(0,160);throw new Error(detail||'خطای ثبت امتیاز');}
  scoreSubmitted=true;status.textContent='امتیازت ثبت شد و پس از بررسی مدیریت در جدول نمایش داده می‌شود.';button.textContent='امتیاز ثبت شد ✓';
 }catch(error){status.textContent='ثبت انجام نشد؛ اتصال اینترنت را بررسی کن و دوباره بزن.';button.disabled=false;console.warn('Score submission failed:',error.message);}
 finally{scoreSubmissionPending=false;}
}
$('submitScoreBtn').addEventListener('click',submitFinishedScore);
function finish(reason='time'){if(!game.running)return;game.running=false;clearInterval(loopId);clipper.visible=false;$('pauseBtn').disabled=true;game.drag=false;activePointerId=null;lastStrokePoint=null;if(navigator.vibrate)navigator.vibrate(0);if(reason==='walkout'&&customer){customer.position.y=-.28;customer.rotation.z=.12;}const clean=game.trim;const total=hairBits.length;const completion=Math.round(clean/Math.max(1,total)*100);const zoneRates=Object.keys(hairZoneTotals).map(zone=>hairZoneTotals[zone]?Math.min(1,(game.zones[zone]||0)/hairZoneTotals[zone]):0);const highestZone=Math.max(0,...zoneRates);const balance=highestZone?Math.round(Math.min(...zoneRates)/highestZone*100):0;const quality=Math.round(completion*(.65+.35*balance/100));let title='استاد، مشتری زنده موند!';let msg='یه اصلاح معمولی بود… البته مشتری نظر دیگه‌ای داره.';if(reason==='walkout'){title='مشتری قهر کرد و رفت!';msg='درجه جنون پر شد؛ مشتری دیگه طاقت نیاورد!';}else if(quality>65&&game.mood<55){title='استاد، ترکوندی!';msg='مشتری هم راضیه؛ این یکی رو باید قاب کرد.';}else if(game.mood>78){title='داداش، آروم‌تر! 😅';msg='مشتری از صندلی بلند شد، ولی حداقل خاطره ساختی.';}else if(completion<12){title='هنوز شروع نکرده بودی؟';msg='مشتری اومد با مو رفت، با مو هم برگشت!';}
$('resultTitle').textContent=title;$('resultText').textContent=msg;$('finalScore').textContent=fa(game.score);$('resultText').textContent=msg+' درصد کوتاهی: '+fa(completion)+'٪ | توازن پنج ناحیه: '+fa(balance)+'٪ | کیفیت اصلاح: '+fa(quality)+'٪';$('finalMood').textContent=fa(game.mood)+'٪';$('finalTime').textContent=fa(game.elapsed);$('result').hidden=false;scoreSubmissionPending=false;scoreSubmitted=false;$('playerAlias').value='';$('submitScoreBtn').disabled=false;$('submitScoreBtn').textContent='ثبت امتیاز برای بررسی مدیریت';$('scoreSubmitStatus').textContent='امتیاز پس از بررسی مدیریت در جدول عمومی نمایش داده می‌شود.';$('touchHint').textContent='';$('result').setAttribute('tabindex','-1');$('result').focus({preventScroll:true});}
const pointer=new THREE.Vector2(),raycaster=new THREE.Raycaster(),trimPlane=new THREE.Plane(new THREE.Vector3(0,0,1),-1.12),trimPoint=new THREE.Vector3(),clipperTarget=new THREE.Vector3(),trimCandidates=[],trimHits=[],trimProjected=new THREE.Vector3(),trimWorldPoint=new THREE.Vector3(),shavedHairScale=new THREE.Vector3(.08,.001,.08);
const guardLengthRatios={'0':.055,'0.5':.20,'1':.29,'1.5':.36,'2':.43,'3':.55,'4':.64,'6':.76,'8':.86};
function getCutScale(bit){
 const guardKey=String(selectedGuard),baseRatio=guardLengthRatios[guardKey]??.055;
 const leverLift=clipperLeverOpen?(selectedGuard===0?.085:.025):0;
 const base=bit.userData.baseScale;
 // A subtle spatial blend gives upper transition hairs more weight while
 // preserving the selected guard as the minimum cutting length.
 const localY=bit.position.y;
 const verticalBlend=THREE.MathUtils.smoothstep(localY,.12,.39);
 const sideZone=bit.userData.zone==='left'||bit.userData.zone==='right';
 const backZone=bit.userData.zone==='back';
 const transition=sideZone?verticalBlend*.105:backZone?verticalBlend*.065:bit.userData.zone==='crown'?.035:verticalBlend*.025;
 const ratio=Math.min(.94,baseRatio+leverLift+transition);
 bit.userData.lastCutRatio=ratio;
 return new THREE.Vector3(base.x*Math.max(.12,ratio),base.y*ratio,base.z*Math.max(.12,ratio));
}
function updateClipperGuardVisual(){
 if(!clipperGuardVisual)return;
 clipperGuardVisual.visible=selectedGuard>0||clipperLeverOpen;
 clipperGuardVisual.scale.y=.48+(selectedGuard/8)*.88+(clipperLeverOpen?.12:0);
}
function updateToolReadout(){
 const readout=$('toolReadout'),lever=$('leverBtn');
 if(lever){lever.textContent=clipperLeverOpen?'باز · نیم‌میلی‌متر بلندتر':'بسته · نزدیک صفر';lever.setAttribute('aria-pressed',String(clipperLeverOpen));}
 if(readout)readout.textContent='گارد '+String(selectedGuard).replace('.', '٫')+' · اهرم '+(clipperLeverOpen?'باز':'بسته')+' · طول برش شبیه‌سازی‌شده';
 updateClipperGuardVisual();
}

function trimAt(e){
 if(!game.running||game.paused||!renderer)return;
 const rect=renderer.domElement.getBoundingClientRect();
 pointer.x=((e.clientX-rect.left)/rect.width)*2-1;
 pointer.y=-((e.clientY-rect.top)/rect.height)*2+1;
 raycaster.setFromCamera(pointer,camera);
 // Reuse the candidate buffer and skip cut tufts without allocating a filtered array.
 // Project once, then raycast only tufts near the pointer.
 trimCandidates.length=0;
 const radius=Math.max(13,Math.min(23,rect.width*.038)),radius2=radius*radius;
 let nearest=null,nearestD=radius2;
 const projected=trimProjected;
 for(const tuft of hairBits){
  if(!tuft.visible||tuft.userData.shaved||tuft.userData.cutting)continue;
  tuft.getWorldPosition(projected);projected.project(camera);
  if(projected.z < -1 || projected.z > 1)continue;
  const sx=rect.left+(projected.x+1)*.5*rect.width;
  const sy=rect.top+(1-projected.y)*.5*rect.height;
  const dx=sx-e.clientX,dy=sy-e.clientY,d2=dx*dx+dy*dy;
  if(d2<radius2*2.2)trimCandidates.push(tuft);
  if(d2<nearestD){nearestD=d2;nearest=tuft;}
 }
 trimHits.length=0;if(trimCandidates.length)raycaster.intersectObjects(trimCandidates,false,trimHits);
 // Hair tufts have tiny visual gaps; only fill a genuinely nearby gap.
 if(!trimHits.length&&nearest){nearest.getWorldPosition(trimWorldPoint);trimHits.push({object:nearest,point:trimWorldPoint});}
 if(trimHits.length){
  const hit=trimHits[0],bit=hit.object;
  {
   const world=hit.point;game.clipX=world.x;game.clipY=world.y;
   const targetScale=getCutScale(bit);
   if(!bit.userData.shaved&&!bit.userData.cutting&&bit.scale.y>targetScale.y+.002){
    const firstTrim=!bit.userData.trimmed;
    bit.userData.cutting=true;bit.userData.trimmed=true;
    bit.userData.cutFrom=bit.scale.clone();bit.userData.cutTargetScale=targetScale;bit.userData.cutStartedAt=performance.now();bit.userData.cutDuration=190;
    if(targetScale.y<=bit.userData.baseScale.y*.07)bit.userData.shaved=true;if(targetScale.y<=bit.userData.baseScale.y*.42)addStubblePatch(bit);
    spawnClippings(world);
    if(firstTrim){
     game.trim++;game.zones[bit.userData.zone]=(game.zones[bit.userData.zone]||0)+1;
     const zoneRates=Object.keys(hairZoneTotals).map(zone=>hairZoneTotals[zone]?(game.zones[zone]||0)/hairZoneTotals[zone]:0);const highestZone=Math.max(0,...zoneRates),zoneBalance=highestZone?Math.min(...zoneRates)/highestZone:0;
     const combo=Math.min(5,1+Math.floor(game.trim/12));game.score+=Math.round((2+Math.min(2,zoneBalance*2))*combo);
     game.mood=Math.max(0,game.mood-0.55);
     if(game.trim%8===0)say(['«اوه! داره خوب می‌شه…»','«فقط اون گوشه رو خراب نکنی استاد!»','«داداش داری زیادی حرفه‌ای می‌زنی!»','«این دفعه انگار بلدی استاد!»'][Math.floor(Math.random()*4)]);
     updateHud();
    }
    playTrimSound();
    if(navigator.vibrate&&Date.now()-lastHapticAt>95){navigator.vibrate(7);lastHapticAt=Date.now();}
   }
   game.shaveCooldown=Date.now();
  }
 }else if(raycaster.ray.intersectPlane(trimPlane,trimPoint)){
  game.clipX=trimPoint.x;game.clipY=trimPoint.y;
 }
}
rendererReady();
function rendererReady(){const boot=()=>{try{init3D();remoteLoadPromise=loadRemoteGameContent();}catch(err){console.error(err);const load=sceneEl.querySelector('.loading');if(load){load.style.display='grid';load.textContent='سه‌بعدی‌ساز بارگذاری نشد؛ اتصال اینترنت را بررسی کن.';}}};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();}
$('startBtn').addEventListener('click',()=>{start();});
$('againBtn').addEventListener('click',()=>{start();});
let pausedAt=0;
function setPaused(paused,message=true){
 if(!game.running||game.paused===paused)return;
 if(paused){
  game.paused=true;pausedAt=performance.now();if(voiceAudio){voiceAudio.pause();voiceAudio.currentTime=0;}game.drag=false;activePointerId=null;lastStrokePoint=null;
  if(clipper)clipper.visible=false;
 }else{
  const pauseDuration=Math.max(0,performance.now()-pausedAt);
  for(const bit of hairBits)if(bit.userData.cutStartedAt!==undefined)bit.userData.cutStartedAt+=pauseDuration;
  game.paused=false;pausedAt=0;
 }
 $('pauseBtn').textContent=game.paused?'▶ ادامه':'Ⅱ مکث';
 if(message)say(game.paused?'یه نفس بگیر استاد…':'خب، بزن بریم!');
}
$('pauseBtn').addEventListener('click',()=>setPaused(!game.paused));
$('soundBtn').addEventListener('click',()=>{game.sound=!game.sound;if(game.sound)initAudio();else if(voiceAudio){voiceAudio.pause();voiceAudio.currentTime=0;} $('soundBtn').textContent=game.sound?'♫ صدا روشن':'♫ صدا خاموش';$('soundBtn').setAttribute('aria-pressed',String(game.sound));});
document.querySelectorAll('.guard-btn').forEach(button=>{
 button.addEventListener('click',()=>{
  selectedGuard=Number(button.dataset.guard);
  document.querySelectorAll('.guard-btn').forEach(item=>{const active=item===button;item.classList.toggle('active',active);item.setAttribute('aria-pressed',String(active));});
  updateToolReadout();
 });
});
$('leverBtn')?.addEventListener('click',()=>{clipperLeverOpen=!clipperLeverOpen;updateToolReadout();});
updateToolReadout();
async function makeShareCard(){const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1350;const ctx=canvas.getContext('2d');const bg=ctx.createLinearGradient(0,0,1080,1350);bg.addColorStop(0,'#33291b');bg.addColorStop(.55,'#171512');bg.addColorStop(1,'#090909');ctx.fillStyle=bg;ctx.fillRect(0,0,1080,1350);ctx.strokeStyle='#d8b46a';ctx.lineWidth=5;ctx.strokeRect(38,38,1004,1274);ctx.strokeStyle='#d8b46a66';ctx.lineWidth=2;ctx.strokeRect(58,58,964,1234);ctx.textAlign='center';ctx.direction='rtl';ctx.fillStyle='#f2d99e';ctx.font='700 42px Vazirmatn,Tahoma,sans-serif';ctx.fillText('SOBI BARBER  💈',540,160);ctx.fillStyle='#fff7e8';ctx.font='900 66px Vazirmatn,Tahoma,sans-serif';ctx.fillText('داداش فقط یه کوچولو!',540,310);ctx.fillStyle='#d8b46a';ctx.font='600 32px Vazirmatn,Tahoma,sans-serif';ctx.fillText($('resultTitle').textContent,540,420);ctx.fillStyle='#fff';ctx.font='800 160px Vazirmatn,Tahoma,sans-serif';ctx.fillText(fa(game.score),540,680);ctx.fillStyle='#d8b46a';ctx.font='600 38px Vazirmatn,Tahoma,sans-serif';ctx.fillText('امتیاز من',540,750);ctx.fillStyle='#f7eddb';ctx.font='500 34px Vazirmatn,Tahoma,sans-serif';ctx.fillText('جنون مشتری: '+fa(game.mood)+'٪',540,880);ctx.fillText('درصد کوتاهی: '+fa(Math.round(game.trim/Math.max(1,hairBits.length)*100))+'٪',540,950);ctx.fillStyle='#bdb09a';ctx.font='500 28px Vazirmatn,Tahoma,sans-serif';ctx.fillText('تو می‌تونی بهتر بزنی؟',540,1110);ctx.fillStyle='#d8b46a';ctx.font='700 26px Arial,sans-serif';ctx.fillText('barbersobihz.github.io/Barbersobihz/',540,1190);return new Promise(resolve=>canvas.toBlob(resolve,'image/png',.94));}
$('shareBtn').addEventListener('click',async()=>{if(remoteSettings.config?.share_enabled===false){say('اشتراک‌گذاری نتیجه فعلاً غیرفعال است.');return;}const shareText='من توی «داداش فقط یه کوچولو!» از Sobi Barber امتیاز '+game.score+' گرفتم! تو می‌تونی بهتر بزنی؟ 💈';try{const blob=await makeShareCard();if(!blob)throw new Error('ساخت کارت نتیجه ناموفق بود');const file=new File([blob],'sobi-barber-result.png',{type:'image/png'});const preview=$('sharePreview');preview.src=URL.createObjectURL(blob);preview.hidden=false;if(navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({title:'نتیجه بازی Sobi Barber',text:shareText,files:[file]});}else if(navigator.share){await navigator.share({title:'Sobi Barber',text:shareText,url:location.href});}else if(navigator.clipboard){await navigator.clipboard.writeText(shareText+' '+location.href);$('shareBtn').textContent='متن چالش کپی شد ✓';}}catch(e){if(e.name!=='AbortError')say('کارت نتیجه آماده شد؛ اگر اشتراک‌گذاری باز نشد از متن چالش استفاده کن.');}});
function trimStroke(e){
 if(!game.running||game.paused)return;
 const current={x:e.clientX,y:e.clientY};
 if(!lastStrokePoint){lastStrokePoint=current;trimAt(e);return;}
 const dx=current.x-lastStrokePoint.x,dy=current.y-lastStrokePoint.y;
 const distance=Math.hypot(dx,dy),steps=Math.min(40,Math.max(1,Math.ceil(distance/10)));
 for(let i=1;i<=steps;i++){
  const t=i/steps;trimAt({clientX:lastStrokePoint.x+dx*t,clientY:lastStrokePoint.y+dy*t});
 }
 lastStrokePoint=current;
}
let activePointerId=null;
function endStroke(){
 game.drag=false;activePointerId=null;lastStrokePoint=null;
 if(clipper)clipper.visible=false;
}
sceneEl.addEventListener('pointerdown',e=>{
 if(!game.running||game.paused||!e.isPrimary||activePointerId!==null)return;
 e.preventDefault();activePointerId=e.pointerId;game.drag=true;
 if(clipper)clipper.visible=true;lastStrokePoint=null;
 try{sceneEl.setPointerCapture(e.pointerId);}catch(_){}
 trimStroke(e);
});
sceneEl.addEventListener('pointermove',e=>{
 if(!game.drag||e.pointerId!==activePointerId)return;
 e.preventDefault();trimStroke(e);
});
sceneEl.addEventListener('pointerup',e=>{
 if(e.pointerId!==activePointerId)return;
 e.preventDefault();endStroke();
});
sceneEl.addEventListener('pointercancel',e=>{if(e.pointerId===activePointerId)endStroke();});
sceneEl.addEventListener('lostpointercapture',e=>{if(e.pointerId===activePointerId)endStroke();});
window.addEventListener('blur',()=>{if(game.running&&!game.paused)setPaused(true,false);});document.addEventListener('visibilitychange',()=>{if(document.hidden&&game.running&&!game.paused){setPaused(true,false);say('بازی برای حفظ زمانت مکث شد.');}});
