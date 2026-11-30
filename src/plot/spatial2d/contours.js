// Marching squares edge interpolation adapted from legacy L426–428.
// The default masks invalid cells; the explicit legacy profile retains its fill and stride.
import {clamp,scaleValue} from "./color.js";
import {intersectsLegacyTile,validateLegacyTileRegion} from "./tile-backing.js";
export function contourLevels(scale,count,manual){
 if(manual!==undefined){if(!Array.isArray(manual)||manual.length>120||!manual.every(Number.isFinite))throw Error("Invalid contour levels");return [...new Set(manual)].sort((a,b)=>a-b);}
 if(scale.resolvedMin===null)return [];
 const n=Math.max(2,Math.min(120,Math.round(count||12))),out=[];
 for(let i=1;i<n;i++)out.push(scaleValue(i/n,scale));return out;
}
export function contourSegments(g,values,mask,levels,{maxSegments=500000,maxWork=20000000,legacyRange=null}={}){
 const legacy=legacyRange!==null,step=legacy?Math.max(1,Math.floor(Math.max(g.w,g.h)/900)):1;
 const world=legacy?(x,y)=>[x,y]:(x,y)=>g.world(x,y);
 if(legacy){
  if(!Array.isArray(legacyRange)||legacyRange.length!==2||!legacyRange.every(Number.isFinite))throw Error("Invalid legacy contour range");
  if(!(legacyRange[1]>legacyRange[0]))return [];
  // The legacy raster is top-down; use its original neighbor order and Float32 fill.
  const raw=new Float32Array(values.length),work=new Float32Array(values.length);
  for(let y=0;y<g.h;y++)for(let x=0;x<g.w;x++){const i=(g.h-1-y)*g.w+x;raw[y*g.w+x]=mask[i]?values[i]:NaN;}
  work.set(raw);
  for(let y=0;y<g.h;y++)for(let x=0;x<g.w;x++){
   const id=y*g.w+x;if(Number.isFinite(work[id]))continue;let sum=0,n=0;
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;const xx=x+dx,yy=y+dy;if(xx<0||xx>=g.w||yy<0||yy>=g.h)continue;const v=raw[yy*g.w+xx];if(Number.isFinite(v)){sum+=v;n++;}}
   work[id]=n?sum/n:(legacyRange[0]+legacyRange[1])/2;
  }
  values=work;mask=null;
 }
 if((g.w-1)*(g.h-1)*levels.length>maxWork)throw Error("Contour work budget exceeded");
 const out=[];
 for(const [levelIndex,lev] of levels.entries()){
  for(let y=0;y<g.h-step;y+=step)for(let x=0;x<g.w-step;x+=step){
   const x1=Math.min(g.w-1,x+step),y1=Math.min(g.h-1,y+step);
   const i0=y*g.w+x,i1=y*g.w+x1,i2=y1*g.w+x1,i3=y1*g.w+x;
   const a=values[i0],b=values[i1],c=values[i2],d=values[i3];
   if((!legacy&&(!mask[i0]||!mask[i1]||!mask[i2]||!mask[i3]))||!Number.isFinite(a)||!Number.isFinite(b)||!Number.isFinite(c)||!Number.isFinite(d))continue;
   marchCell(a,b,c,d,x,y,x1,y1,lev,legacy,(u,v)=>{
    if(out.length>=maxSegments)throw Error("Contour segment budget exceeded");
    if(legacy||u[0]!==v[0]||u[1]!==v[1])out.push({level:lev,a:world(...u),b:world(...v),...(legacy?{levelIndex}:{})});
   });
  }
 }return out;
}


// Shared marching cell, preserving the legacy saddle pairing and edge order.
function marchCell(a,b,c,d,x,y,x1,y1,lev,legacy,add){
 const side=a<lev;if((b<lev)===side&&(c<lev)===side&&(d<lev)===side)return;
 const vs=[a,b,c,d],p=[[x,y],[x1,y],[x1,y1],[x,y1]],pts=[];
 for(let k=0;k<4;k++){const l=(k+1)%4,a=vs[k],b=vs[l];if((a<lev)===(b<lev))continue;const t=clamp((lev-a)/(b-a),0,1);pts.push([p[k][0]+(p[l][0]-p[k][0])*t,p[k][1]+(p[l][1]-p[k][1])*t]);}
 if(pts.length===2)add(pts[0],pts[1]);
 else if(pts.length===4){
  const d=vs.map(v=>v-lev),s=Math.max(...d.map(Math.abs)),q=(d[0]/s)*(d[2]/s)-(d[1]/s)*(d[3]/s);
  if(legacy||q>=0){add(pts[0],pts[1]);add(pts[2],pts[3]);}else{add(pts[0],pts[3]);add(pts[1],pts[2]);}
 }
}

// Only nodes actually visited by the old contour stride are retained.
// Canonical raster rows arrive bottom-up; fill each sampled row using its
// original top/down neighbors before discarding them. No in-place cascading.
export function createLegacyContourGrid(w,h,range=null){
 if(![w,h].every(n=>Number.isSafeInteger(n)&&n>=2&&n<=8192)||range!==null&&(!Array.isArray(range)||range.length!==2||!range.every(Number.isFinite)))throw Error("Invalid legacy contour grid");
 const step=Math.max(1,Math.floor(Math.max(w,h)/900)),cw=Math.floor((w-1)/step)+1,ch=Math.floor((h-1)/step)+1;
 const values=new Float32Array(cw*ch);let next=0,mid=null,bottom=null,done=false;
 function fill(y,top,row,bot){
  if(y%step!==0)return;
  for(let i=0;i<cw;i++){
   const x=i*step;let v=row[x];
   if(!Number.isFinite(v)){
    let sum=0,n=0;
    for(const [dy,r] of [[-1,top],[0,row],[1,bot]])if(r)for(let dx=-1;dx<=1;dx++){
     if(!dx&&!dy)continue;const xx=x+dx;if(xx<0||xx>=w)continue;
     const a=r[xx];if(Number.isFinite(a)){sum+=a;n++;}
    }
    v=n?sum/n:range?(range[0]+range[1])/2:NaN;
   }
   values[y/step*cw+i]=v;
  }
 }
 function append(tile){
  if(done||tile.row!==next||!Number.isSafeInteger(tile.rows)||tile.rows<1||next+tile.rows>h||tile.values.length!==tile.rows*w||tile.mask.length!==tile.rows*w)throw Error("Invalid contour row sequence");
  for(let j=0;j<tile.rows;j++){
   const row=new Float32Array(w);
   for(let x=0;x<w;x++){const i=j*w+x;row[x]=tile.mask[i]?tile.values[i]:NaN;}
   if(mid)fill(h-next,row,mid,bottom);
   bottom=mid;mid=row;next++;
  }
 }
 function finish(finalRange=range){
  if(done||next!==h||!Array.isArray(finalRange)||finalRange.length!==2||!finalRange.every(Number.isFinite))throw Error("Incomplete contour rows or range");
  fill(0,null,mid,bottom);done=true;mid=bottom=null;
  if(!range)for(let i=0;i<values.length;i++)if(Number.isNaN(values[i]))values[i]=(finalRange[0]+finalRange[1])/2;
  return {w,h,step,cw,ch,values,range:finalRange.slice()};
 }
 return {append,finish};
}
export async function streamLegacyContours(g,levels,{sink,cancel=()=>false,yieldTask=()=>Promise.resolve(),chunkSegments=1024,region=null,pad=0}={}){
 if(!Array.isArray(levels)||levels.length>120||!levels.every(Number.isFinite)||!Number.isSafeInteger(chunkSegments)||chunkSegments<1||chunkSegments>1024||typeof sink!=="function")throw Error("Invalid contour stream");
 if(region)validateLegacyTileRegion(region,g.w,g.h);
 if(!Number.isFinite(pad)||pad<0)throw Error("Invalid contour tile pad");
 const minX=region?Math.max(0,Math.ceil((region.x-pad)/g.step)-1):0,maxX=region?Math.min(g.cw-1,Math.floor((region.x+region.w+pad)/g.step)+1):g.cw-1;
 const minY=region?Math.max(0,Math.ceil((region.y-pad)/g.step)-1):0,maxY=region?Math.min(g.ch-1,Math.floor((region.y+region.h+pad)/g.step)+1):g.ch-1;
 let total=0;
 for(const [levelIndex,lev] of levels.entries()){
  let packed=new Float64Array(chunkSegments*4),n=0;
  const flush=async()=>{if(!n)return;const chunk=packed.slice(0,n*4);total+=n;n=0;await sink({kind:"contour",levelIndex,values:chunk});if(cancel())throw Error("Canceled");};
  // One level can contain many chunks; the consumer must stroke only after
  // its level-end marker, never stroke each packet independently.
  if(g.range[1]>g.range[0])for(let j=minY;j<maxY;j++){
   if(j%8===0){await yieldTask();if(cancel())throw Error("Canceled");}
   for(let i=minX;i<maxX;i++){
    // A cell emits at most two segments. Keep one extra slot until flush.
    const a=g.values[j*g.cw+i],b=g.values[j*g.cw+i+1],c=g.values[(j+1)*g.cw+i+1],d=g.values[(j+1)*g.cw+i],x=i*g.step,y=j*g.step;
    if(![a,b,c,d].every(Number.isFinite))continue;
    const side=a<lev;if((b<lev)===side&&(c<lev)===side&&(d<lev)===side)continue;
    const segments=[];
    marchCell(a,b,c,d,x,y,x+g.step,y+g.step,lev,true,(u,v)=>segments.push([u,v]));
    for(const [u,v] of segments){if(region&&!intersectsLegacyTile([Math.min(u[0],v[0])-pad,Math.min(u[1],v[1])-pad,Math.max(u[0],v[0])+pad,Math.max(u[1],v[1])+pad],region))continue;packed.set([...u,...v],4*n++);if(n===chunkSegments)await flush();}
   }
  }
  await flush();await sink({kind:"contourLevelEnd",levelIndex});if(cancel())throw Error("Canceled");
 }
 return total;
}

// Shared legacy range and level resolution for ordinary and streamed results.
export function legacyContourSettings(rawRange,settings){
 let range=settings.legacyRange??rawRange;
 if(settings.legacySymmetric!==undefined){
  if(!Array.isArray(settings.legacySymmetric)||settings.legacySymmetric.length!==2||!settings.legacySymmetric.every(Number.isFinite))throw Error("Invalid legacy symmetric range");
  const r=Math.max(...range.map(Math.abs),...settings.legacySymmetric.map(Math.abs),1e-12);range=[-r,r];
 }
 if(!Array.isArray(range)||range.length!==2||!range.every(Number.isFinite))throw Error("Invalid legacy contour range");
 const n=Math.max(2,Math.min(120,Math.round(settings.count||12)));
 const levels=settings.legacyLevels??Array.from({length:n-1},(_,i)=>range[0]+(range[1]-range[0])*(i+1)/n);
 if(!Array.isArray(levels)||levels.length>120||!levels.every(Number.isFinite))throw Error("Invalid legacy contour levels");
 return {range,levels};
}
