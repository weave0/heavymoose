// Self-contained, lightweight Canvas environments. No remote assets, video, audio or clocks.
// Artwork stays unmodified; atmosphere and illumination are drawn behind the existing cover.
export const worlds=Object.freeze([
 {id:'after-dark',name:'After Dark',description:'Midnight violet. Neon architecture.',bg:'#09060f',glow:'#3d1857',colors:['#ff55cd','#a66cff','#52f5ec']},
 {id:'infinite-within',name:'Infinite Within',description:'Orbiting geometry and cosmic depth.',bg:'#060616',glow:'#25225b',colors:['#9271ff','#cfbaff','#75d7ff']},
 {id:'crystal-chamber',name:'Crystal Chamber',description:'Prismatic light and crystalline silhouettes.',bg:'#080c19',glow:'#163c53',colors:['#59e7ef','#a17dff','#e9c7ff']},
 {id:'midnight-ocean',name:'Midnight Ocean',description:'Slow waves under an electric horizon.',bg:'#050b16',glow:'#16324d',colors:['#55b9ef','#87b5ff','#ae79ec']},
 {id:'moose-machine',name:'Moose Machine',description:'Titanium geometry and luminous circuitry.',bg:'#0b0a14',glow:'#332544',colors:['#70ede4','#9379dc','#e376b7']},
 {id:'listening-room',name:'The Listening Room',description:'Quiet, gallery-like illumination.',bg:'#0d0914',glow:'#382847',colors:['#d2badf','#ad89d5','#f0d4c9']}
].map(Object.freeze));
export const worldById=id=>worlds.find(w=>w.id===id)||worlds[0];
const clamp=n=>Number.isFinite(n)?Math.max(0,Math.min(1,n)):0;
export function visualFrameState({motion=true,reduced=false,hidden=false,paused=true,ended=false,mode='living',hasCanvas=true}={}){
 const staticMode=!motion||reduced||mode==='artwork'||!hasCanvas;
 return {staticMode,animate:!staticMode&&!hidden&&!paused&&!ended};
}
export function visualLabel({staticMode,features,track,hasCanvas=true}){
 if(!hasCanvas)return 'Still artwork · graphics unavailable';
 if(!track)return 'Choose music to enter a world';
 if(staticMode)return 'Still artwork · motion off';
 return features?'Music-synchronized · recording intensity':'Ambient motion · not beat-synchronized';
}
export function drawWorld(ctx,w,h,{world='after-dark',seconds=0,levels=[.35,.35,.35],mode='living'}={}){
 if(!(w>0&&h>0))return;
 const p=worldById(world),t=Number.isFinite(seconds)?Math.max(0,seconds):0;
 const bands=[0,1,2].map(i=>clamp(levels[i])),energy=(bands[0]+bands[1]+bands[2])/3;
 const cx=w*.5,cy=h*.43,r=Math.min(w,h)*.38;
 ctx.save();ctx.globalAlpha=1;ctx.fillStyle=p.bg;ctx.fillRect(0,0,w,h);
 const g=ctx.createRadialGradient(cx,cy,0,cx,cy,Math.max(w,h)*.64);
 g.addColorStop(0,p.glow);g.addColorStop(1,p.bg);ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
 if(mode==='artwork'){ctx.restore();return;}
 ctx.translate(cx,cy);ctx.lineWidth=Math.max(1,r/220);
 const line=(points,color,alpha,closed=false)=>{ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));if(closed)ctx.closePath();ctx.strokeStyle=color;ctx.globalAlpha=alpha;ctx.stroke();};
 const ellipse=(x,y,rx,ry,rotation,color,alpha)=>{ctx.beginPath();ctx.ellipse(x,y,rx,ry,rotation,0,Math.PI*2);ctx.strokeStyle=color;ctx.globalAlpha=alpha;ctx.stroke();};
 const poly=(n,radius,angle,x=0,y=0,scale=1)=>Array.from({length:n},(_,i)=>[x+Math.cos(angle+i*2*Math.PI/n)*radius,y+Math.sin(angle+i*2*Math.PI/n)*radius*scale]);
 if(p.id==='after-dark'){
  for(let i=0;i<9;i++){const k=.6+i*.12+bands[i%3]*.035;line([[-r*k,h*.47],[-r*k,-r*k*.7],[0,-r*k*1.05],[r*k,-r*k*.7],[r*k,h*.47]],p.colors[i%3],.10+bands[i%3]*.13);}
  for(let i=-5;i<=5;i++)line([[i*r*.18,r*.52],[i*r*.44,h*.58]],p.colors[1],.09+energy*.08);
 }else if(p.id==='infinite-within'){
  for(let i=0;i<11;i++){const rr=r*(.66+i*.082+bands[i%3]*.07);ellipse(0,0,rr,rr*(.42+i*.037),i*.37+t*.022,p.colors[i%3],.13+bands[i%3]*.16);}
  for(let i=0;i<28;i++){const a=i*2.39996+t*.014,rr=r*(.8+(i%13)*.075);ellipse(Math.cos(a)*rr,Math.sin(a)*rr*.7,1.2,1.2,0,p.colors[i%3],.28);}
 }else if(p.id==='crystal-chamber'){
  for(let side of [-1,1])for(let i=0;i<7;i++){
   const x=side*r*(.55+i*.12),y=r*(.38+(i%3)*.15),hh=r*(.62+(i%4)*.24+bands[i%3]*.05),ww=r*(.12+(i%3)*.045);
   const points=[[x-ww,y],[x-ww*.7,y-hh*.76],[x,y-hh],[x+ww*.7,y-hh*.76],[x+ww,y]];
   line(points,p.colors[i%3],.15+bands[i%3]*.19,true);line([[x,y-hh],[x,y],[x+ww*.7,y-hh*.76]],p.colors[(i+1)%3],.12+energy*.12);
  }
 }else if(p.id==='midnight-ocean'){
  line([[-w*.5,-r*.08],[w*.5,-r*.08]],p.colors[0],.26);
  for(let i=0;i<10;i++){
   const points=Array.from({length:49},(_,j)=>{const x=(j/48-.5)*w;return [x,r*(.08+i*.105)+Math.sin(j*.33-i*.6+t*.11)*r*(.025+i*.006+bands[i%3]*.024)];});
   line(points,p.colors[i%3],.11+i*.014+energy*.07);
  }
 }else if(p.id==='moose-machine'){
  for(let i=0;i<7;i++){const rr=r*(.56+i*.105+bands[i%3]*.03);line(poly(6,rr,Math.PI/6+i*.018),p.colors[i%3],.15+bands[i%3]*.17,true);}
  for(let i=0;i<12;i++){const a=i*Math.PI/6,x=Math.cos(a),y=Math.sin(a);line([[x*r*.89,y*r*.89],[x*r*1.25,y*r*1.25],[x*r*1.47,y*r*1.25]],p.colors[i%3],.15+energy*.16);}
 }else{
  for(let i=0;i<3;i++)ellipse(0,0,r*(.7+i*.24),r*(.7+i*.24),0,p.colors[i],.06+energy*.08);
 }
 if(mode==='living'){
  // A broad, soft halo responds to measured intensity behind, never over, the cover.
  const halo=ctx.createRadialGradient(0,0,r*.18,0,0,r*1.15);
  halo.addColorStop(0,p.colors[1]);halo.addColorStop(1,p.bg+'00');ctx.globalAlpha=.08+energy*.18;ctx.fillStyle=halo;ctx.fillRect(-r*1.15,-r*1.15,r*2.3,r*2.3);
 }else if(mode==='nebula'){
  for(let i=0;i<7;i++){const rr=r*(.55+i*.083+bands[i%3]*.09);ellipse(0,0,rr,rr*(.51+i*.04),i*.48+t*.035,p.colors[i%3],.14+bands[i%3]*.18);}
 }else if(mode==='spectrum'){
  // Three measured bands, repeated as a stylized visual motif rather than a fabricated FFT.
  for(let i=0;i<18;i++){const band=i%3,x=(i-8.5)*r*.105,hh=r*(.12+bands[band]*.48);line([[x,r*.65],[x,r*.65-hh]],p.colors[band],.24+bands[band]*.23);}
 }
 ctx.restore();
}
