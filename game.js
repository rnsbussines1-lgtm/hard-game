'use strict';
// Level geometry and artwork were recovered from the Construct Classic executable.
// Physics and collision handling below are a browser recreation.
const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d');
// Keep the full height of the level visible while adapting its width to the screen.
function resizeGame() {
  if (!canvas.getBoundingClientRect) return;
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const width = Math.max(1, Math.round(700 * bounds.width / bounds.height));
  if (canvas.width !== width || canvas.height !== 700) { canvas.width = width; canvas.height = 700; }
}
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resizeGame).observe(canvas);
window.addEventListener('resize', resizeGame);
resizeGame();
const images = {};
for (const [id, src] of Object.entries(ASSETS)) { const image = new Image(); image.src = src; images[id] = image; }
const art = {0:5, 3:0, 4:7, 5:6, 6:36, 7:8, 8:37, 9:11, 10:12, 11:31, 12:34, 13:35};
const objects = LEVEL.map(([type,x,y,w,h,angle]) => ({type,x,y,w,h,angle}));
const solids = objects.filter(o => [0,3,6,8,11,13].includes(o.type));
const hazards = objects.filter(o => [7,12].includes(o.type));
const keys = {left:false,right:false,jump:false};
let player, camera = 0, attempts = 1, won = false, jumpQueued = false, dust = [];
let audioContext;
function prepareAudio() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  try {
    audioContext ||= new AudioContext();
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
  } catch (_) { /* The game remains playable if audio is unavailable. */ }
}
function playJumpSound() {
  if (!audioContext || audioContext.state !== 'running') return;
  const now = audioContext.currentTime;
  const tone = audioContext.createOscillator();
  const volume = audioContext.createGain();
  tone.type = 'sine';
  tone.frequency.setValueAtTime(390, now);
  tone.frequency.exponentialRampToValueAtTime(620, now + .09);
  volume.gain.setValueAtTime(.0001, now);
  volume.gain.exponentialRampToValueAtTime(.07, now + .012);
  volume.gain.exponentialRampToValueAtTime(.0001, now + .2);
  tone.connect(volume);
  volume.connect(audioContext.destination);
  tone.start(now);
  tone.stop(now + .21);
}
function playLossSound() {
  if (!audioContext || audioContext.state !== 'running') return;
  const now = audioContext.currentTime;
  for (const [offset, frequency, duration] of [[0,330,.12],[.15,245,.27]]) {
    const tone=audioContext.createOscillator(), volume=audioContext.createGain();
    tone.type='triangle';
    tone.frequency.setValueAtTime(frequency,now+offset);
    tone.frequency.exponentialRampToValueAtTime(frequency*.85,now+offset+duration);
    volume.gain.setValueAtTime(.0001,now+offset);
    volume.gain.exponentialRampToValueAtTime(.07,now+offset+.015);
    volume.gain.exponentialRampToValueAtTime(.0001,now+offset+duration);
    tone.connect(volume); volume.connect(audioContext.destination);
    tone.start(now+offset); tone.stop(now+offset+duration+.01);
  }
}
function reset(count = true) {
  if (count) attempts++;
  player = {x:110,y:-127,vx:0,vy:0,r:38,grounded:false};
  camera = 0; won = false; jumpQueued = false; dust = [];
  document.querySelector('#win').hidden = true;
  document.querySelector('#attempts').textContent = attempts;
}
reset(false);
function setKey(key, down) {
  if (down && !keys[key]) prepareAudio();
  if (key === 'jump' && down && !keys.jump) jumpQueued = true;
  keys[key] = down;
}
function keyName(code) {
  if (code === 'ArrowLeft' || code === 'KeyA') return 'left';
  if (code === 'ArrowRight' || code === 'KeyD') return 'right';
  if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') return 'jump';
}
window.addEventListener('keydown', event => {
  const key = keyName(event.code);
  if (key) { event.preventDefault(); setKey(key,true); }
  if (event.code === 'KeyR' && !event.repeat) reset();
});
window.addEventListener('keyup', event => { const key = keyName(event.code); if(key) {event.preventDefault();setKey(key,false);} });
window.addEventListener('blur',()=>{keys.left=keys.right=keys.jump=false;jumpQueued=false;});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){keys.left=keys.right=keys.jump=false;jumpQueued=false;document.querySelectorAll('[data-key]').forEach(button=>button.classList.remove('pressed'));}
});
for (const button of document.querySelectorAll('[data-key]')) {
  const key = button.dataset.key;
  button.addEventListener('pointerdown', event=>{event.preventDefault();button.setPointerCapture(event.pointerId);button.classList.add('pressed');setKey(key,true);});
  for (const type of ['pointerup','pointercancel','lostpointercapture']) button.addEventListener(type,()=>{button.classList.remove('pressed');setKey(key,false);});
}
document.querySelector('#restart').addEventListener('click',()=>reset());
document.querySelector('#again').addEventListener('click',()=>{attempts=1;reset(false);});
function moveToward(current,target,amount){return current<target?Math.min(target,current+amount):Math.max(target,current-amount);}
function landingDust() {
  for(let i=0;i<9;i++) {
    const direction=i<4?-1:1;
    dust.push({x:player.x+(Math.random()-.5)*25,y:player.y+player.r-3,
      vx:direction*(35+Math.random()*95),vy:-35-Math.random()*85,
      size:3+Math.floor(Math.random()*4),life:.3+Math.random()*.2});
  }
}
// Return the supporting height for the whole ball, including platform edges.
function surfaceAt(o,x) {
  const a=o.angle*Math.PI/180, cos=Math.cos(a), sin=Math.sin(a);
  const x1=o.x-cos*o.w/2+sin*o.h/2, x2=o.x+cos*o.w/2+sin*o.h/2;
  const y1=o.y-sin*o.w/2-cos*o.h/2, y2=o.y+sin*o.w/2-cos*o.h/2;
  if(Math.abs(x2-x1)<1) return null;
  const left=Math.max(Math.min(x1,x2),x-player.r), right=Math.min(Math.max(x1,x2),x+player.r);
  if(left>right) return null;
  const slope=(y2-y1)/(x2-x1);
  const contactX=Math.max(left,Math.min(right,x-slope*player.r/Math.sqrt(1+slope*slope)));
  const edgeY=y1+slope*(contactX-x1), offset=contactX-x;
  const contactY=edgeY-Math.sqrt(Math.max(0,player.r*player.r-offset*offset));
  return contactY+player.r;
}
function hitHazard(o) {
  // Triangles and stars use a small inset to match their transparent corners.
  const a=-o.angle*Math.PI/180, dx=player.x-o.x,dy=player.y-o.y;
  const x=dx*Math.cos(a)-dy*Math.sin(a), y=dx*Math.sin(a)+dy*Math.cos(a);
  const rx=player.r*.72, ry=player.r*.72;
  if(o.type===7){
    if(y+ry < -o.h/2 || y-ry > o.h/2) return false;
    const width = o.w/2 * Math.max(0,Math.min(1,(y+ry+o.h/2)/o.h));
    return Math.abs(x) < width+rx;
  }
  return Math.abs(x)<o.w*.34+rx && Math.abs(y)<o.h*.34+ry;
}
function step(dt){
  if(won)return;
  for(const particle of dust){particle.x+=particle.vx*dt;particle.y+=particle.vy*dt;particle.vy+=240*dt;particle.life-=dt;}
  dust=dust.filter(particle=>particle.life>0);
  const direction=(keys.right?1:0)-(keys.left?1:0);
  player.vx=moveToward(player.vx,direction*330,(direction?1500:1500)*dt);
  if(jumpQueued && player.grounded){player.vy=-880;player.grounded=false;playJumpSound();}
  jumpQueued=false;
  const wasGrounded=player.grounded;
  player.vy=Math.min(player.vy+1500*dt,1000);
  const impactSpeed=player.vy;
  const oldX=player.x,oldY=player.y;
  player.x+=player.vx*dt;
  // Side collision on vertical solid walls.
  for(const o of solids){
    if(Math.abs(o.angle)>1 || o.h<=o.w || o.type===6)continue;
    const left=o.x-o.w/2,right=o.x+o.w/2,top=o.y-o.h/2,bottom=o.y+o.h/2;
    if(player.y+player.r<=top||player.y-player.r>=bottom)continue;
    if(player.vx>0 && oldX+player.r<=left && player.x+player.r>left){player.x=left-player.r;player.vx=0;}
    if(player.vx<0 && oldX-player.r>=right && player.x-player.r<right){player.x=right+player.r;player.vx=0;}
  }
  player.y+=player.vy*dt; player.grounded=false;
  for(const o of solids){
    if(o.x+o.w/2+100<player.x||o.x-o.w/2-100>player.x)continue;
    if(Math.abs(o.angle)<1 && o.h>o.w) continue;
    const surface=surfaceAt(o,player.x);
    if(surface!==null && player.vy>=0 && oldY+player.r<=surface+Math.max(5,Math.abs(player.vx*dt)) && player.y+player.r>=surface){player.y=surface-player.r;player.vy=0;player.grounded=true;}
    if(Math.abs(o.angle)<1 && o.type!==6 && o.type!==8 && player.vy<0 && player.x+player.r>o.x-o.w/2 && player.x-player.r<o.x+o.w/2){
      const bottom=o.y+o.h/2;
      if(oldY-player.r>=bottom && player.y-player.r<bottom){player.y=bottom+player.r;player.vy=0;}
    }
  }
  if(player.grounded && !wasGrounded && impactSpeed>120) landingDust();
  if(player.y>1360||hazards.some(o=>Math.abs(o.x-player.x)<o.w+100 && hitHazard(o))){playLossSound();reset();return;}
  if(player.x>=14920){won=true;document.querySelector('#win').hidden=false;}
  camera=Math.max(0,Math.min(15000-canvas.width,player.x-canvas.width*.35));
  document.querySelector('#progress').textContent=Math.max(0,Math.min(100,Math.floor(player.x/14920*100)))+'%';
}
function render(){
  ctx.fillStyle='#d4d4d4';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.save();ctx.translate(-camera,0);
  for(const o of objects){
    if(o.x+Math.max(o.w,o.h)/2<camera-100||o.x-Math.max(o.w,o.h)/2>camera+canvas.width+100)continue;
    const img=images[art[o.type]];
    if(!img||!img.complete||!img.naturalWidth)continue;
    ctx.save();ctx.translate(o.x,o.y);ctx.rotate(o.angle*Math.PI/180);ctx.drawImage(img,-o.w/2,-o.h/2,o.w,o.h);ctx.restore();
  }
  for(const particle of dust){ctx.globalAlpha=Math.min(1,particle.life/.2);ctx.fillStyle='#767676';ctx.fillRect(Math.round(particle.x),Math.round(particle.y),particle.size,particle.size);}
  ctx.globalAlpha=1;
  const ball=images[4];if(ball.complete&&ball.naturalWidth)ctx.drawImage(ball,player.x-39,player.y-40,78,80);
  ctx.restore();
}
let last=0,accumulator=0;
function frame(time){
 if(!last)last=time;accumulator+=Math.min((time-last)/1000,.05);last=time;
 while(accumulator>=1/120){step(1/120);accumulator-=1/120;}
 render();requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
