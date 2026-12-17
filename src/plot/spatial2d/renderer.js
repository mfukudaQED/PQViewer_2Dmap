import {gridGeometry,sampleGrid,sampleGridIndex} from "./grid.js";
import {glyphColorValue} from "./settings.js";
import {rgba,colorAt,writeRGBA,scaleValue} from "./color.js";
import {contourLevels,contourDashPattern,joinContourSegments} from "./contours.js";
const NS="http://www.w3.org/2000/svg";
function el(tag,attrs={},text){const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;return e;}
const fmt=x=>Math.abs(x)>1e4||x!==0&&Math.abs(x)<.001?x.toExponential(2):Number(x.toPrecision(5)).toString();
const makeCanvas=()=>document.createElement("canvas");
const MAX_PIXELS=2000000;
const MAX_EXPORT_PIXELS=8000000;
// Cache only geometry-derived extents; source values and masks are immutable.
const geometryCache=new WeakMap(),positiveCache=new WeakMap();
export function axisGeometry(descriptor){
 let g=geometryCache.get(descriptor);if(!g){g=gridGeometry(descriptor);geometryCache.set(descriptor,g);}return g;
}
function positiveExtent(g,i){
 const lo=g.bounds[2*i],hi=g.bounds[2*i+1];
 if(lo>0)return [lo,hi];
 if(!(hi>0))throw Error("No positive "+["X","Y"][i]+" coordinates");
 let cache=positiveCache.get(g);if(!cache){cache=[];positiveCache.set(g,cache);}
 if(cache[i])return cache[i];
 let min=Infinity;
 for(let j=0;j<g.h;j++)for(let k=0;k<g.w;k++){const q=g.world(k,j)[i];if(q>0&&q<min)min=q;}
 if(!(min<hi))throw Error("Log "+["X","Y"][i]+" auto needs two distinct positive nodes; specify positive fixed range");
 return cache[i]=[min,hi];
}
// Clip a convex polygon in physical coordinates before any logarithms.
function clipPolygon(poly,i,bound,lower){
 const out=[],inside=p=>lower?p[i]>=bound:p[i]<=bound;
 for(let k=0;k<poly.length;k++){
  const a=poly[k],b=poly[(k+1)%poly.length],ia=inside(a),ib=inside(b);
  if(ia)out.push(a);
  if(ia!==ib){const t=(bound-a[i])/(b[i]-a[i]),q=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];q[i]=bound;out.push(q);}
 }return out;
}
function hasArea(poly){
 if(poly.length<3)return false;
 const o=poly[0],dx=Math.max(...poly.map(p=>Math.abs(p[0]-o[0]))),dy=Math.max(...poly.map(p=>Math.abs(p[1]-o[1])));
 if(!(dx>0&&dy>0))return false;
 let sum=0;for(let i=1;i+1<poly.length;i++){const a=poly[i],b=poly[i+1];sum+=((a[0]-o[0])/dx)*((b[1]-o[1])/dy)-((a[1]-o[1])/dy)*((b[0]-o[0])/dx);}
 return Math.abs(sum)>0;
}
export function resolveAxisBounds(g,p,sharedAxis=null){
 const log=["x","y"].map(k=>p?.[k+"Scale"]==="log"),bounds=g.bounds.slice(),fixed=p?.axisRange==="fixed";
 if(log.some(Boolean)){
  let poly=g.corners;
  for(let i=0;i<2;i++)if(log[i])poly=clipPolygon(poly,i,0,true);
  if(!hasArea(poly))throw Error("No positive-area field domain for log axes");
 }
 for(let i=0;i<2;i++){
  const k=["x","y"][i],useAuto=sharedAxis===null?!fixed:sharedAxis===k||!fixed;
  const pair=useAuto?(log[i]?positiveExtent(g,i):g.bounds.slice(2*i,2*i+2)):[p[k+"Min"],p[k+"Max"]];
  if(!pair.every(Number.isFinite)||!(pair[1]>pair[0])||log[i]&&!(pair[0]>0))throw Error("Invalid "+k.toUpperCase()+" range"+(log[i]?" (log requires positive coordinates)":""));
  bounds.splice(2*i,2,...pair);
 }
 if(!fixed&&log.every(Boolean)){
  let poly=g.corners;for(let i=0;i<2;i++){poly=clipPolygon(poly,i,bounds[2*i],true);poly=clipPolygon(poly,i,bounds[2*i+1],false);}
  if(!hasArea(poly))throw Error("Log auto ranges do not overlap the field; specify positive fixed range");
 }
 return bounds;
}
const isLog=(p,k)=>p?.[k+"Scale"]==="log";
function axisMap(p,k){
 const log=isLog(p,k),base=p?.[k+"LogBase"]??10,ln=Math.log(base);
 if(log&&(!Number.isFinite(base)||base<=1))throw Error("Log base must be finite and > 1");
 return {log,base,ln,forward:q=>log?(q>0?Math.log(q)/ln:NaN):q,inverse:z=>log?Math.exp(z*ln):z};
}
function hasMinor(p,k){return isLog(p,k)?p[k+"LogMinorMode"]!=="off":p[k+"MinorStep"]>0;}
// Measure actual bar tick labels rather than reserving a fixed 4.8 em.
function barTickWidth(scale,p,glyph){
 const size=glyph?p.glyphBarSize:p.barSize,font=glyph?p.glyphBarFont:p.barFont,count=glyph?p.glyphBarTicks:p.barTicks,mode=glyph?p.glyphBarFormat:p.barFormat,digits=glyph?p.glyphBarDigits:p.barDigits;
 if(!scale||scale.resolvedMin===null)return Math.ceil(size*4.8);
 let w=0;
 for(let k=0;k<count;k++){const label=numberLabel(scaleValue(1-k/(count-1),scale),mode,digits);
  w=Math.max(w,typeof document==="undefined"?size*mathLabel(label).length*.65:richParts(label,font,size,p.mathScale,p.axisColor).w);}
 return Math.ceil(w);
}
export function layout(bounds,w,h,aspect,view={zoom:1,x:0,y:0},p=null,glyphScale=null,geo=null,mapScale=null){
 if(w<220||h<180)throw Error("Plot area too small");
 const margin={l:64,r:95,t:22,b:52};
 if(p){
  const axes=p.showAxes;
  const outward=(dir,len)=>dir==="in"?0:len;
  const xOut=outward(p.xTickDirection,Math.max(p.xTickLength,hasMinor(p,"x")?p.xMinorLength:0)),yOut=outward(p.yTickDirection,Math.max(p.yTickLength,hasMinor(p,"y")?p.yMinorLength:0));
  const axisL=axes?Math.max(12,(p.yTickShow?Math.ceil(p.tickSize*4.6)+yOut+8:0)+(p.yLabelShow?p.axisSize+12:0)):12;
  const axisB=axes?Math.max(12,(p.xTickShow?p.tickSize+xOut+8:0)+(p.xLabelShow?p.axisSize+10:0)):12;
  const mapSpace=p.showMapBar?p.barWidth+outward(p.barTickDirection,p.barTickLength)+barTickWidth(mapScale,p,false)+19+(p.barLabelShow?p.barLabelSize+12:0)+Math.max(0,(p.barSide==="left"?-1:1)*(p.barDX+p.barLabelDX)):0;
  const glyphSpace=p.showGlyphBar&&glyphScale?p.glyphBarWidth+outward(p.glyphBarTickDirection,p.glyphBarTickLength)+barTickWidth(glyphScale,p,true)+19:0;
  const sideSpace=side=>Math.max(0,p.barSide===side?mapSpace:0,p.glyphBarSide===side?glyphSpace:0);
  margin.l=axisL+sideSpace("left")+p.marginLeft;
  margin.r=Math.max(12,sideSpace("right"))+(axes&&p.yTickShow&&p.rightTicks?yOut:0)+p.marginRight;
  margin.t=Math.max(22,p.titleShow?p.titleSize+10:0,p.showGlyphBar&&glyphScale&&p.glyphLabelShow?p.glyphBarLabelSize+12:0)+(axes&&p.xTickShow&&p.topTicks?xOut:0)+p.marginTop+(p.showMapBar?Math.max(0,-p.barDY):0);
  margin.b=axisB+p.marginBottom+(p.showMapBar?Math.max(0,p.barDY):0);
  if(geo)bounds=resolveAxisBounds(geo,p);else if(p.axisRange==="fixed")bounds=[p.xMin,p.xMax,p.yMin,p.yMax];
 }
 let aw=w-margin.l-margin.r,ah=h-margin.t-margin.b;
 if(p?.plotAspect>0){const oldW=aw,oldH=ah;aw=Math.min(aw,ah*p.plotAspect);ah=Math.min(ah,oldW/p.plotAspect);margin.l+=(oldW-aw)/2;margin.t+=(oldH-ah)/2;}
 if(aw<40||ah<40)throw Error("Plot area too small for presentation margins");
 const maps=[axisMap(p,"x"),axisMap(p,"y")],nonlinear=maps.some(a=>a.log);
 const [xmin,xmax,ymin,ymax]=bounds.map((v,i)=>maps[i>>1].forward(v));
 const cx=(nonlinear?xmin+(xmax-xmin)/2:(xmin+xmax)/2)+view.x,cy=(nonlinear?ymin+(ymax-ymin)/2:(ymin+ymax)/2)+view.y;
 let sx=aw/(xmax-xmin),sy=ah/(ymax-ymin);if(aspect==="physical"&&!nonlinear)sx=sy=Math.min(sx,sy);
 sx*=view.zoom*(view.zoomX??1);sy*=view.zoom*(view.zoomY??1);
 if(![sx,sy,cx,cy].every(Number.isFinite)||!(sx>0&&sy>0))throw Error("Unrepresentable axis transform");
 const rect={x:margin.l,y:margin.t,w:aw,h:ah},mx=rect.x+aw/2,my=rect.y+ah/2;
 const axisInverse=(x,y)=>[cx+(x-mx)/sx,cy-(y-my)/sy],inverse=(x,y)=>axisInverse(x,y).map((v,i)=>maps[i].inverse(v));
 const world=(x,y)=>[mx+(maps[0].forward(x)-cx)*sx,my-(maps[1].forward(y)-cy)*sy];
 const domain=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&(!maps[0].log||x>0)&&(!maps[1].log||y>0);
 const [loX,hiY]=inverse(rect.x,rect.y),[hiX,loY]=inverse(rect.x+aw,rect.y+ah),visibleBounds=[loX,hiX,loY,hiY];
 if(!domain(loX,loY)||!domain(hiX,hiY)||!(hiX>loX&&hiY>loY))throw Error("Visible range exceeds numerical coordinate limits");
 return {rect,presentation:p,margin,world,inverse,axisInverse,domain,nonlinear,maps,visibleBounds,bounds,scales:[sx,sy],
  screenDirection:(x,y,d)=>{const pos=[x,y],logs=d.map((v,i)=>v===0?-Infinity:Math.log(Math.abs(v))+Math.log(i?sy:sx)-(maps[i].log?Math.log(pos[i])+Math.log(maps[i].ln):0)),m=Math.max(...logs);
   if(!Number.isFinite(m))return [0,0];const a=d.map((v,i)=>Math.sign(v)*(i?-1:1)*Math.exp(logs[i]-m)),n=Math.hypot(...a);return n?a.map(v=>v/n):[0,0];}
 };
}
function resizeCanvas(c,w,h){if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;}
// Preserve device-pixel sampling; precompute separable coordinates only.
export function fillRasterPixels(buf,layer,geo,data,scale,ratio,px,py,pw,ph){
 const {inverse}=layer,{values,mask}=data;
 const xs=new Float64Array(pw),ys=new Float64Array(ph);
 for(let x=0;x<pw;x++)xs[x]=inverse((px+x+.5)/ratio,(py+.5)/ratio)[0];
 for(let y=0;y<ph;y++)ys[y]=inverse((px+.5)/ratio,(py+y+.5)/ratio)[1];
 let offset=0;
 if(geo.separable&&xs.every(Number.isFinite)&&ys.every(Number.isFinite)){
  const x0=xs[0],y0=ys[0];
  for(let x=0;x<pw;x++)xs[x]=geo.index(xs[x],y0)[0];
  for(let y=0;y<ph;y++)ys[y]=geo.index(x0,ys[y])[1];
  for(let y=0;y<ph;y++)for(let x=0;x<pw;x++,offset+=4)writeRGBA(buf,offset,sampleGridIndex(geo,values,mask,xs[x],ys[y]),scale);
 }else{
  for(let y=0;y<ph;y++)for(let x=0;x<pw;x++,offset+=4)writeRGBA(buf,offset,sampleGrid(geo,values,mask,xs[x],ys[y]),scale);
 }
}
function raster(c,layer,geo,data,scale,ratio,glyphScale=null,showMap=true){
 const ctx=c.getContext("2d"),{rect,inverse}=layer,px=Math.round(rect.x*ratio),py=Math.round(rect.y*ratio),pw=Math.max(1,Math.round(rect.w*ratio)),ph=Math.max(1,Math.round(rect.h*ratio));
 ctx.clearRect(0,0,c.width,c.height);
 const img=ctx.createImageData(pw,ph),buf=img.data;
 if(showMap){fillRasterPixels(buf,layer,geo,data,scale,ratio,px,py,pw,ph);ctx.putImageData(img,px,py);}
 // Paint underneath masked pixels, preserving their transparency semantics.
 ctx.save();ctx.globalCompositeOperation="destination-over";ctx.fillStyle=layer.presentation?.plotBackground||"#ffffff";ctx.fillRect(px,py,pw,ph);ctx.fillStyle=layer.presentation?.figureBackground||"#ffffff";ctx.fillRect(0,0,c.width,c.height);ctx.restore();
 // Both colorbars use the same normalization as their respective layer.
 const bars=barLayout(rect,scale,glyphScale,layer.presentation,layer.margin);
 for(const bar of bars){const bx=Math.round(bar.x*ratio),by=Math.round(bar.y*ratio),bw=Math.round((bar.width??15)*ratio),bh=Math.round(bar.h*ratio);
  for(let y=0;y<bh;y++){ctx.fillStyle="rgb("+colorAt(1-y/Math.max(1,bh-1),bar.scale.colormapId,bar.scale.reverse,bar.scale.bands).join(",")+")";ctx.fillRect(bx,by+y,bw,1);}
 }
}
function barLayout(r,scale,glyphScale,p=null,margin=null){
 if(!p){const x=r.x+r.w+14,h=glyphScale?(r.h-30)/2:r.h;
 return [{x,y:r.y,h,scale,title:"Map"},...(glyphScale?[{x,y:r.y+h+30,h,scale:glyphScale,title:"Glyph"}]:[])].filter(b=>b.scale.resolvedMin!==null);}
 const entries=[...(p.showMapBar&&scale.resolvedMin!==null?[{scale,title:"Map",glyph:false}]:[]),...(p.showGlyphBar&&glyphScale&&glyphScale.resolvedMin!==null?[{scale:glyphScale,title:"Glyph",glyph:true}]:[])];
 return entries.map(e=>{
  const side=e.glyph?p.glyphBarSide:p.barSide,peers=entries.filter(b=>(b.glyph?p.glyphBarSide:p.barSide)===side),i=peers.indexOf(e);
  const gap=peers.length>1?Math.max(30,p.glyphLabelShow?p.glyphBarLabelSize+18:18)+Math.max(0,p.barDY):0,available=(r.h-gap)/peers.length;
  if(available<20)throw Error("Plot area too small for colorbars");
  const width=e.glyph?p.glyphBarWidth:p.barWidth,h=available*(e.glyph?p.glyphBarLength:p.barLength);
  const rightOut=p.showAxes&&p.yTickShow&&p.rightTicks&&p.yTickDirection!=="in"?Math.max(p.yTickLength,hasMinor(p,"y")?p.yMinorLength:0):0;
  const x=side==="right"?r.x+r.w+14+rightOut:r.x-(p.showAxes?Math.max(12,(p.yTickShow?Math.ceil(p.tickSize*4.6)+(p.yTickDirection==="in"?0:Math.max(p.yTickLength,hasMinor(p,"y")?p.yMinorLength:0))+8:0)+(p.yLabelShow?p.axisSize+12:0)):12)-width-12;
  return {...e,side,x:x+(e.glyph?0:p.barDX),y:r.y+i*(available+gap)+(available-h)/2+(e.glyph?0:p.barDY),h,width};
 });
}

// Physical clipping, followed by a bounded-error projection of each contour segment.
export function projectSegment(L,a,b,tolerance=.5){
 if(!L.nonlinear)return [L.world(...a),L.world(...b)];
 let u=a.slice(),v=b.slice();
 for(let i=0;i<2;i++)for(const lower of [true,false]){
  const q=L.visibleBounds[2*i+(lower?0:1)],inside=p=>lower?p[i]>=q:p[i]<=q;
  const iu=inside(u),iv=inside(v);if(!iu&&!iv)return [];
  if(iu!==iv){const t=(q-u[i])/(v[i]-u[i]),z=u.map((x,k)=>(1-t)*x+t*v[k]);z[i]=q;if(iu)v=z;else u=z;}
 }
 if(!L.domain(...u)||!L.domain(...v))throw Error("Invalid clipped contour domain");
 const p=L.world(...u),q=L.world(...v);
 if(![...p,...q].every(Number.isFinite))throw Error("Nonfinite projected contour");
 if(u[0]===v[0]||u[1]===v[1])return [p,q];
 const out=[p];
 function split(a,b,p,q,depth){
  // For a unit parameter interval, M/8 bounds chord interpolation error.
  const terms=L.maps.map((m,i)=>m.log?Math.log(L.scales[i])-Math.log(m.ln)+2*(Math.log(Math.abs(b[i]-a[i]))-Math.log(Math.min(a[i],b[i]))):-Infinity);
  const bound=Math.hypot(...terms.map(t=>Math.exp(t)))/8;
  if(bound<=tolerance){out.push(q);return;}
  if(depth>=64||out.length>=16384)throw Error("Contour projection exceeds numerical subdivision budget");
  const mid=a.map((x,i)=>x+(b[i]-x)/2);
  if(mid.every((x,i)=>x===a[i])||mid.every((x,i)=>x===b[i]))throw Error("Contour projection resolution exhausted");
  const pm=L.world(...mid);if(!pm.every(Number.isFinite))throw Error("Nonfinite projected contour");
  split(a,mid,p,pm,depth+1);split(mid,b,pm,q,depth+1);
 }
 split(u,v,p,q,0);return out;
}
// Reuse the physical contour chains for both raster and vector rendering.
export function projectContour(L,points){
 const paths=[];let path=[];
 const flush=()=>{if(path.length>1)paths.push(path);path=[];};
 for(let i=1;i<points.length;i++){
  const pts=projectSegment(L,points[i-1],points[i]);
  if(!pts.length){flush();continue;}
  const last=path[path.length-1];
  if(last&&last[0]===pts[0][0]&&last[1]===pts[0][1]){for(let j=1;j<pts.length;j++)path.push(pts[j]);}
  else{flush();path=pts;}
 }
 flush();return paths;
}
function drawLines(c,L,segments,spec,ratio,descriptor={}){
 const ctx=c.getContext("2d");ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,c.width,c.height);
 ctx.setTransform(ratio,0,0,ratio,0,0);ctx.save();const r=L.rect;ctx.beginPath();ctx.rect(r.x,r.y,r.w,r.h);ctx.clip();ctx.lineWidth=spec.contours.width;ctx.strokeStyle="rgba(20,20,20,.75)";ctx.beginPath();
 if(spec.contours.visible&&spec.contours.width>0){
 ctx.strokeStyle=spec.contours.color||"#222222";
 ctx.setLineDash(contourDashPattern(spec.contours.dash,spec.contours.dashLength,spec.contours.gapLength,spec.contours.dotLength));
 const trace=s=>{for(const pts of projectContour(L,s.points)){ctx.moveTo(...pts[0]);for(let i=1;i<pts.length;i++)ctx.lineTo(...pts[i]);}};
 for(const s of segments){if(spec.contours.zero&&s.level===0)continue;trace(s);}ctx.stroke();
 if(spec.contours.zero){ctx.setLineDash([]);ctx.lineWidth=spec.contours.width*2;ctx.beginPath();for(const s of segments)if(s.level===0)trace(s);ctx.stroke();}
 ctx.setLineDash([]);
 }
 drawGlyphsAndAtoms(ctx,L,spec,descriptor);ctx.restore();
}
export function arrowLength(g,style,peakPlane,peakLegacy){
 const m=Math.hypot(g.x,g.y);if(!m)return 0;
 if(style.lengthMode==="uniform")return 18*(style.scale||1);
 const denominator=style.lengthMode==="magnitude"?peakPlane:style.normalize?g.magnitude:peakLegacy;
 return m/Math.max(denominator,1e-300)*18*(style.scale||1);
}
export function drawGlyphsAndAtoms(ctx,L,spec,d){
 const glyphs=d.glyphs||[],style=spec.glyphs||{},scale=style.scale||1;
 const screenDirection=(u,v,dir)=>L.screenDirection(u,v,dir);
 if(style.visible&&glyphs.length){
  let peakPlane=0,peakLegacy=0;for(const g of glyphs)if(g.kind==="vector"){peakPlane=Math.max(peakPlane,Math.hypot(g.x,g.y));peakLegacy=Math.max(peakLegacy,g.magnitude);}
  ctx.lineWidth=style.width||1.4;ctx.lineCap="round";ctx.globalAlpha=style.opacity??.95;
  for(const g of glyphs){
   if(!L.domain(g.u,g.v))continue;const [x,y]=L.world(g.u,g.v);if(!Number.isFinite(x)||!Number.isFinite(y))continue;
   let color=style.color||"#172033";
   if(style.colorMode==="magnitude"&&style.colorScale)color="rgba("+rgba(glyphColorValue(g,style.magnitudeSource),style.colorScale).slice(0,3).join(",")+",1)";
   if(style.colorMode==="direction"&&g.kind==="vector"&&g.magnitude>0)color="rgb("+g.cartesian.map(v=>Math.round(127.5*(1+v/g.magnitude))).join(",")+")";
   ctx.strokeStyle=ctx.fillStyle=color;
   if(g.kind==="vector"){
    const dir=screenDirection(g.u,g.v,g.direction||[g.x,g.y]),m=arrowLength(g,style,peakPlane,peakLegacy);
    if(m<.05)continue;const dx=dir[0]*m,dy=dir[1]*m,a=Math.atan2(dy,dx),f=style.anchor==="tail"?0:style.anchor==="head"?1:.5,hx=x+dx*(1-f),hy=y+dy*(1-f);
    ctx.beginPath();ctx.moveTo(x-dx*f,y-dy*f);ctx.lineTo(hx,hy);
    if(style.heads){ctx.lineTo(hx-4*Math.cos(a-.5),hy-4*Math.sin(a-.5));ctx.moveTo(hx,hy);ctx.lineTo(hx-4*Math.cos(a+.5),hy-4*Math.sin(a+.5));}ctx.stroke();
   }else{
    const m=Math.max(Math.abs(g.l1),Math.abs(g.l2),1e-300),a=14*scale*Math.sqrt(Math.abs(g.l1)/m),b=14*scale*Math.sqrt(Math.abs(g.l2)/m),u=screenDirection(g.u,g.v,g.d1||g.v1),v=screenDirection(g.u,g.v,g.d2||g.v2);
    ctx.beginPath();
    if(style.tensorMode==="ellipse"){for(let i=0;i<=40;i++){const t=i*Math.PI/20,xx=x+a*u[0]*Math.cos(t)+b*v[0]*Math.sin(t),yy=y+a*u[1]*Math.cos(t)+b*v[1]*Math.sin(t);if(i===0)ctx.moveTo(xx,yy);else ctx.lineTo(xx,yy);}}
    else{ctx.moveTo(x-a*u[0],y-a*u[1]);ctx.lineTo(x+a*u[0],y+a*u[1]);ctx.moveTo(x-b*v[0],y-b*v[1]);ctx.lineTo(x+b*v[0],y+b*v[1]);}
    ctx.stroke();
   }
  }ctx.globalAlpha=1;
 }
 if(spec.atoms?.visible){const selected=new Set(spec.linkedSelection||[]);ctx.font=(spec.atoms.font||11)+"px Arial, sans-serif";const rr=spec.atoms.size||4;for(const a of d.atoms||[]){if(!L.domain(a.u,a.v))continue;const [x,y]=L.world(a.u,a.v);if(!Number.isFinite(x)||!Number.isFinite(y))continue;ctx.fillStyle=selected.has(a.id)&&a.image.every(v=>v===0)?"#ffe16b":"#fff";ctx.strokeStyle="#111";ctx.lineWidth=selected.has(a.id)&&a.image.every(v=>v===0)?2:1;ctx.beginPath();ctx.arc(x,y,rr,0,2*Math.PI);ctx.fill();ctx.stroke();ctx.fillStyle="#111";const mode=spec.atoms.label||"symbol",lab=mode==="none"?"":mode==="index"?String(a.index):mode==="both"?a.symbol+a.index:a.symbol;ctx.fillText(lab,x+rr+2,y-rr);}}
}
function axes(svg,L,d,scale,w,h,glyphScale=null){
 if(L.presentation)return detailedAxes(svg,L,d,scale,w,h,glyphScale,L.presentation);
 svg.replaceChildren();svg.setAttribute("xmlns",NS);svg.setAttribute("width",w);svg.setAttribute("height",h);svg.setAttribute("viewBox","0 0 "+w+" "+h);
 const r=L.rect,fg="#172033";const group=el("g",{"font-family":"Arial, sans-serif","font-size":"11",fill:fg});svg.append(group);
 const add=(tag,attrs,txt)=>group.append(el(tag,attrs,txt));
 add("rect",{x:r.x,y:r.y,width:r.w,height:r.h,fill:"none",stroke:fg});
 for(let k=0;k<=4;k++){
  const x=r.x+r.w*k/4,y=r.y+r.h*k/4;
  add("path",{d:"M"+x+" "+(r.y+r.h)+" v5 M"+r.x+" "+y+" h-5",stroke:fg,fill:"none"});
  add("text",{x,y:r.y+r.h+18,"text-anchor":"middle"},fmt(L.inverse(x,r.y)[0]));
  add("text",{x:r.x-8,y:y+4,"text-anchor":"end"},fmt(L.inverse(r.x,y)[1]));
 }
 add("text",{x:r.x+r.w/2,y:h-12,"text-anchor":"middle"},"u ("+d.coordinates.unit+")");
 add("text",{x:13,y:r.y+r.h/2,transform:"rotate(-90 13 "+(r.y+r.h/2)+")","text-anchor":"middle"},"v ("+d.coordinates.unit+")");
 for(const bar of barLayout(r,scale,glyphScale)){
  const {x,y,h,scale:s,title}=bar;add("rect",{x,y,width:15,height:h,stroke:fg,fill:"none"});
  for(let k=0;k<=2;k++)add("text",{x:x+20,y:y+h*k/2+4},fmt(scaleValue(1-k/2,s)));
  add("text",{x:x+7,y:y-8,"text-anchor":"middle"},(glyphScale?title+": ":"")+s.unit);
 }
 if(scale.resolvedMin===null)add("text",{x:r.x+r.w/2,y:r.y+r.h/2,"text-anchor":"middle"},"No valid samples");
}


 // Local text-only math fallback: no HTML, network, MathJax or executable markup.
 export function mathLabel(value){
  const symbols={rho:"ρ",alpha:"α",beta:"β",gamma:"γ",delta:"δ",Delta:"Δ",epsilon:"ε",theta:"θ",lambda:"λ",mu:"μ",nu:"ν",pi:"π",sigma:"σ",tau:"τ",phi:"φ",psi:"ψ",omega:"ω",Omega:"Ω",nabla:"∇",partial:"∂",times:"×",cdot:"·",AA:"Å",angstrom:"Å"};
  const sup="⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺",sub="₀₁₂₃₄₅₆₇₈₉₋₊",base="0123456789-+";
  return String(value).replace(/\\(?:mathrm|text|mathbf|mathit)\{([^{}]*)\}/g,"$1").replace(/\$|\\\(|\\\)/g,"").replace(/\\([A-Za-z]+)/g,(m,k)=>symbols[k]??m).replace(/([\^_])(?:\{([0-9+-]+)\}|([0-9+-]))/g,(m,k,a,b)=>Array.from(a??b,c=>(k==="^"?sup:sub)[base.indexOf(c)]).join(""));
 }
 // Parse the same four math delimiters as PQViewer Line. Preserve plain text.
 export function parseRichText(value){
  const raw=String(value??"").replace(/Å/g,"Å").replace(/\(\s+(?=Å)/g,"("),out=[],delims=[["$$","$$"],["$","$"],["\\(","\\)"],["\\[","\\]"]];
  const plain=v=>v.replace(/\\mathrm\{(?:\\(?:AA|angstrom)|Å)\}/g,"Å").replace(/\\(?:AA|angstrom)(?![A-Za-z])/g,"Å");
  let i=0;
  while(i<raw.length){
   let pos=-1,pair=null;
   for(const d of delims){const at=raw.indexOf(d[0],i);if(at>=0&&(pos<0||at<pos)){pos=at;pair=d;}}
   if(pos<0){out.push({text:plain(raw.slice(i))});break;}
   if(pos>i)out.push({text:plain(raw.slice(i,pos))});
   const end=raw.indexOf(pair[1],pos+pair[0].length);
   if(end<0){out.push({text:raw.slice(pos)});break;}
   const tex=raw.slice(pos+pair[0].length,end);
   // A standalone angstrom uses the same font and spacing as adjacent plain text.
   if(/^(?:\\(?:AA|angstrom)|Å|\\mathrm\{(?:\\(?:AA|angstrom)|Å)\})$/.test(tex.trim()))out.push({text:"Å"});
   else out.push({tex});i=end+pair[1].length;
  }
  return out.reduce((parts,part)=>{const prev=parts[parts.length-1];if(part.text!==undefined&&prev?.text!==undefined)prev.text+=part.text;else parts.push(part);return parts;},[]).map(part=>part.text===undefined?part:{text:part.text.replace(/\(\s+(?=Å)/g,"(")});
 }
 const fontCSS=f=>["system-ui","serif","sans-serif","monospace","cursive","fantasy"].includes(f)?f:'"'+f+'", '+(["Times New Roman","Georgia"].includes(f)?"serif":f==="Courier New"||f==="Consolas"||f==="Cascadia Code"?"monospace":"sans-serif");
 let measureContext;
 const mathCache=new Map();
 function richParts(value,font,size,mathScale,color){
  const ctx=measureContext??=(document.createElement("canvas").getContext("2d"));ctx.font=size+"px "+fontCSS(font);
  let width=0,ascent=0,descent=0;
  const parts=parseRichText(value).map(part=>{
   if(part.tex!==undefined&&part.tex&&globalThis.MathJax?.tex2svg){
    try{
     let model=mathCache.get(part.tex);
     if(!model){model=globalThis.MathJax.tex2svg(part.tex.replace(/\\(?:AA|angstrom)(?![A-Za-z])|[ÅÅ]/g,"\\mathring{\\mathrm{A}}"),{display:false}).querySelector("svg");if(!model||model.querySelector("[data-mjx-error]"))throw Error("Invalid TeX");if(mathCache.size>=512)mathCache.clear();mathCache.set(part.tex,model);}
     const image=model.cloneNode(true),[vx,vy,vw,vh]=image.getAttribute("viewBox").split(/\s+/).map(Number);
     const height=parseFloat(image.getAttribute("height"))*size*mathScale,f=height/vh,w=vw*f,a=-vy*f,d=(vy+vh)*f;
     if(![height,f,w,a,d].every(Number.isFinite)||f<=0)throw Error("Invalid math dimensions");
     image.removeAttribute("style");image.setAttribute("color",color);image.setAttribute("fill",color);image.setAttribute("width",w);image.setAttribute("height",height);
     for(const e of image.querySelectorAll('[fill="currentColor"],[stroke="currentColor"]')){if(e.getAttribute("fill")==="currentColor")e.setAttribute("fill",color);if(e.getAttribute("stroke")==="currentColor")e.setAttribute("stroke",color);}
     const q={image,x:width,w,a,d};width+=w;ascent=Math.max(ascent,a);descent=Math.max(descent,d);return q;
    }catch{}
   }
   const text=part.text??mathLabel(part.tex),m=ctx.measureText(text),w=m.width,a=m.actualBoundingBoxAscent||size*.8,d=m.actualBoundingBoxDescent||size*.2;
   const q={text,x:width,w,a,d};width+=w;ascent=Math.max(ascent,a);descent=Math.max(descent,d);return q;
  });
  return {parts,w:width,a:ascent||size*.8,d:descent||size*.2};
 }
 function mathText(group,x,y,txt,font,size,attrs={},mathScale=.42,color="#172033"){
  const m=richParts(txt,font,size,mathScale,color),anchor=attrs["text-anchor"],dx=anchor==="middle"?-m.w/2:anchor==="end"?-m.w:0;
  const g=el("g",{fill:color,...(attrs.transform?{transform:attrs.transform}:{})});
  for(const part of m.parts){
   const px=x+dx+part.x;
   if(part.image){part.image.setAttribute("x",px);part.image.setAttribute("y",y-part.a);g.append(part.image);}
   else g.append(el("text",{x:px,y,"font-family":fontCSS(font),"font-size":size,"xml:space":"preserve"},part.text));
  }
  group.append(g);return m;
 }
 function decorate(svg,L,spec,selected=-1){
  const r=L.rect,p=spec.presentation||{},fg=p.axisColor||"#222",ms=p.mathScale??.42,g=el("g",{fill:fg});svg.append(g);
  const topOut=p.showAxes&&p.xTickShow&&p.topTicks&&p.xTickDirection!=="in"?Math.max(p.xTickLength,hasMinor(p,"x")?p.xMinorLength:0):0;
  if(spec.title&&p.titleShow!==false)mathText(g,r.x+r.w/2+(p.titleDX||0),r.y-8-topOut+(p.titleDY||0),spec.title,p.titleFont||"Times New Roman",p.titleSize||16,{"text-anchor":"middle"},ms,fg);
  if(spec.panelLabel&&p.panelLabelShow!==false)mathText(g,r.x+8+(p.panelLabelDX||0),r.y+(p.panelLabelSize||16)+2+(p.panelLabelDY||0),spec.panelLabel,p.panelLabelFont||"Times New Roman",p.panelLabelSize||16,{},ms,fg);
  const annotations=spec.annotations||[{text:spec.annotation,x:spec.annotationX,y:spec.annotationY,size:spec.annotationSize}];
  for(const [i,a] of annotations.entries()){
   if(!a.text||a.show===false)continue;
   const color=a.color||fg,font=a.font||"Times New Roman",size=a.size||16,rot=a.rotation||0,sx=a.scaleX||1,sy=a.scaleY||1;
   const x=r.x+r.w*a.x,y=r.y+r.h*a.y,m=richParts(a.text,font,size,ms,color),center=a.anchor==="center";
   const bx=center?-m.w/2:0,by=center?(m.a-m.d)/2:0,pad=Math.max(4,size*.18),rx=bx-pad,ry=by-m.a-pad,rw=m.w+2*pad,rh=m.a+m.d+2*pad;
   const outer=el("g",{transform:"translate("+x+" "+y+") rotate("+rot+")"}),inner=el("g",{transform:"scale("+sx+" "+sy+")"});outer.append(inner);g.append(outer);
   if(a.frame)inner.append(el("rect",{x:rx,y:ry,width:rw,height:rh,fill:"#ffffff","fill-opacity":.72,stroke:color,"stroke-width":1}));
   mathText(inner,bx,by,a.text,font,size,{},ms,color);
   if(selected!==-2){
    inner.append(el("rect",{x:rx,y:ry,width:rw,height:rh,fill:"transparent",class:"annotation-hit","data-annotation":i,"data-annotation-action":"move"}));
    if(selected===i){
     const left=rx*sx,top=ry*sy,right=(rx+rw)*sx,bottom=(ry+rh)*sy,cx=(left+right)/2,handleY=top-18;
     outer.append(el("rect",{x:left,y:top,width:right-left,height:bottom-top,fill:"none",stroke:"#1976d2","stroke-dasharray":"4 2","stroke-width":1}));
     outer.append(el("path",{d:"M"+cx+" "+top+" V"+handleY,stroke:"#1976d2",fill:"none"}));
     outer.append(el("circle",{cx,cy:handleY,r:6,fill:"#fff",stroke:"#1976d2","stroke-width":2,class:"annotation-handle","data-annotation":i,"data-annotation-action":"rotate"}));
     outer.append(el("rect",{x:right-5,y:bottom-5,width:10,height:10,fill:"#fff",stroke:"#1976d2","stroke-width":2,class:"annotation-handle","data-annotation":i,"data-annotation-action":"resize"}));
    }
   }
  }
  for(const m of spec.marks||[]){if(!L.domain(m.u,m.v))continue;const [x,y]=L.world(m.u,m.v);if(!Number.isFinite(x)||!Number.isFinite(y))continue;if(x<r.x||x>r.x+r.w||y<r.y||y>r.y+r.h)continue;g.append(el("path",{d:"M"+(x-5)+" "+y+" h10 M"+x+" "+(y-5)+" v10",stroke:fg,fill:"none"}));mathText(g,x+7,y-5,m.label,"Arial",11,{},ms,fg);}
 }
 export function numberLabel(v,mode,digits){
  if(!Number.isFinite(v))return "";
  if(mode==="auto")return v!==0&&(Math.abs(v)>=1e4||Math.abs(v)<.01)?numberLabel(v,"scientific",digits):Number(v.toFixed(digits)).toString();
  if(mode==="decimal")return (Object.is(v,-0)?0:v).toFixed(digits).replace(/^-0(?=\.?0*$)/,"0");
  if(v===0)return "$0$";
  const [m,e]=v.toExponential(digits).split("e");
  return Number(e)===0?"$"+m+"$":"$"+m+"\\times 10^{"+Number(e)+"}$";
 }
 function ticks(lo,hi,count,step){
  if(step===0){
   const raw=(hi-lo)/Math.max(1,count-1),base=10**Math.floor(Math.log10(raw));
   if(!Number.isFinite(raw)||raw<=0||!Number.isFinite(base)||base<=0)return [];
   const v=raw/base;step=([1,2,2.5,5,10].find(x=>x>=v)||10)*base;
  }
  const first=Math.ceil(lo/step-1e-10),last=Math.floor(hi/step+1e-10),n=last-first+1;
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||n>250)throw Error("Tick interval exceeds 250 visible ticks");
  return Array.from({length:Math.max(0,n)},(_,i)=>(first+i)*step);
 }
 function minorTicks(lo,hi,step,major){
  if(!(step>0))return [];
  return ticks(lo,hi,5,step).filter(v=>!major.some(m=>Math.abs(v-m)<=Math.max(step*1e-8,Math.abs(v)*1e-14)));
 }
 export function axisTicks(lo,hi,p,k){
  if(!isLog(p,k)){
   const major=ticks(lo,hi,p[k+"Ticks"],p[k+"Step"]);return {major,minor:minorTicks(lo,hi,p[k+"MinorStep"],major)};
  }
  const m=axisMap(p,k),a=m.forward(lo),b=m.forward(hi),raw=(b-a)/Math.max(1,p[k+"Ticks"]-1);
  let step=p[k+"LogMajorStep"];
  if(step===0){
   if(raw>=.5)step=Math.max(1,Math.ceil(raw));else{const d=10**Math.floor(Math.log10(raw));step=([1,2,2.5,5,10].find(v=>v>=raw/d)||10)*d;}
  }
  if(!(step>0&&Number.isFinite(step)))throw Error("Unrepresentable log tick interval");
  const eps=1e-10,first=Math.ceil(a/step-eps),last=Math.floor(b/step+eps),n=last-first+1;
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||n>250)throw Error("Log major interval exceeds 250 visible ticks");
  const exps=Array.from({length:Math.max(0,n)},(_,i)=>(first+i)*step);
  const inside=z=>z>=a-Math.abs(step)*eps&&z<=b+Math.abs(step)*eps;
  const convert=zs=>{const values=zs.filter(inside).map(z=>Math.max(lo,Math.min(hi,m.inverse(z))));if(values.some(v=>!Number.isFinite(v)||v<=0)||new Set(values).size!==values.length)throw Error("Unrepresentable log ticks");return values;};
  const mode=p[k+"LogMinorMode"],minor=[];
  if(mode!=="off"){
   const from=Math.floor(a/step),to=Math.floor(b/step),integer=mode==="auto"&&step===1&&Number.isInteger(m.base)&&m.base<=16;
   const fractions=integer?Array.from({length:m.base-2},(_,i)=>Math.log(i+2)/m.ln):Array.from({length:p[k+"LogMinorDiv"]-1},(_,i)=>(i+1)/p[k+"LogMinorDiv"]);
   if(to-from>251)throw Error("Log minor interval too dense");
   for(let i=from;i<=to;i++)for(const v of fractions){const z=(i+v)*step;if(inside(z)){minor.push(z);if(minor.length>250)throw Error("Log minor interval exceeds 250 visible ticks");}}
  }
  const major=convert(exps),mValues=convert(minor).filter(v=>!major.includes(v));return {major,minor:mValues};
 }
 function axisTickLabels(values,p,k){
  const format=p[k+"TickFormat"],digits=p[k+"TickDigits"],labels=values.map(v=>numberLabel(v,format,digits));
  if(isLog(p,k)&&format==="auto"&&(new Set(labels).size!==labels.length||labels.includes("0")))return values.map(v=>numberLabel(v,"scientific",Math.max(6,digits)));
  return labels;
 }
 function detailedAxes(svg,L,d,scale,w,h,glyphScale,p){
  svg.replaceChildren();svg.setAttribute("xmlns",NS);svg.setAttribute("width",w);svg.setAttribute("height",h);svg.setAttribute("viewBox","0 0 "+w+" "+h);
  const r=L.rect,fg=p.axisColor,group=el("g",{fill:fg});svg.append(group);
  const add=(tag,attrs,txt)=>group.append(el(tag,attrs,txt)),text=(x,y,txt,font,size,attrs={})=>mathText(group,x,y,txt,font,size,attrs,p.mathScale,fg);
  const outward=(dir,len)=>dir==="in"?0:len;
  // The normal vector points into the plot/bar; labels stay outside.
  const tick=(x,y,nx,ny,dir,len)=>{
   const inside=dir==="out"?0:len,outside=dir==="in"?0:len;
   add("path",{d:"M"+(x-nx*outside)+" "+(y-ny*outside)+" L"+(x+nx*inside)+" "+(y+ny*inside),stroke:fg,fill:"none"});
  };
  if(p.showAxes||p.xGridShow||p.yGridShow||p.xZeroShow||p.yZeroShow){
   const [gx0,gy1]=L.inverse(r.x,r.y),[gx1,gy0]=L.inverse(r.x+r.w,r.y+r.h);
   for(const k of ["x","y"]){
    const isX=k==="x",lo=isX?gx0:gy0,hi=isX?gx1:gy1;
    const draw=(v,style)=>{if(v<lo||v>hi)return;const q=L.world(isX?v:gx0,isX?gy0:v),d=isX?"M"+q[0]+" "+r.y+" V"+(r.y+r.h):"M"+r.x+" "+q[1]+" H"+(r.x+r.w);
     const dash=p[k+style+"Style"],a=p[k+style+"Dash"],b=p[k+style+"Gap"],c=p[k+style+"Dot"];
     const pattern=dash==="dashed"?[a,b]:dash==="dotted"?[c,b]:dash==="dashdot"?[a,b,c,b]:[];
     add("path",{d,stroke:p[k+style+"Color"],"stroke-width":p[k+style+"Width"],fill:"none",...(pattern.length?{"stroke-dasharray":pattern.join(" ")}:{})});
    };
    if(p[k+"GridShow"])for(const v of axisTicks(lo,hi,p,k).major)draw(v,"Grid");
    if(p[k+"ZeroShow"]&&!isLog(p,k))draw(0,"Zero");
   }
  }
  if(p.showAxes){
   add("rect",{x:r.x,y:r.y,width:r.w,height:r.h,fill:"none",stroke:fg});
   const [loX,hiY]=L.inverse(r.x,r.y),[hiX,loY]=L.inverse(r.x+r.w,r.y+r.h);
   const xT=p.xTickShow?axisTicks(loX,hiX,p,"x"):{major:[],minor:[]},yT=p.yTickShow?axisTicks(loY,hiY,p,"y"):{major:[],minor:[]},xMajor=xT.major,yMajor=yT.major,xLabels=axisTickLabels(xMajor,p,"x"),yLabels=axisTickLabels(yMajor,p,"y");
   const xOut=p.xTickShow?outward(p.xTickDirection,Math.max(p.xTickLength,hasMinor(p,"x")?p.xMinorLength:0)):0,yOut=p.yTickShow?outward(p.yTickDirection,Math.max(p.yTickLength,hasMinor(p,"y")?p.yMinorLength:0)):0;
   const xt=(v,len)=>{const x=L.world(v,loY)[0];tick(x,r.y+r.h,0,-1,p.xTickDirection,len);if(p.topTicks)tick(x,r.y,0,1,p.xTickDirection,len);};
   const yt=(v,len)=>{const y=L.world(loX,v)[1];tick(r.x,y,1,0,p.yTickDirection,len);if(p.rightTicks)tick(r.x+r.w,y,-1,0,p.yTickDirection,len);};
   if(p.xTickShow)for(const v of xT.minor)xt(v,p.xMinorLength);
   if(p.yTickShow)for(const v of yT.minor)yt(v,p.yMinorLength);
   let yw=0;
   for(const [i,v] of xMajor.entries()){xt(v,p.xTickLength);const x=L.world(v,loY)[0];text(x,r.y+r.h+xOut+p.tickSize+4,xLabels[i],p.tickFont,p.tickSize,{"text-anchor":"middle"});}
   for(const [i,v] of yMajor.entries()){yt(v,p.yTickLength);const y=L.world(loX,v)[1],label=yLabels[i];yw=Math.max(yw,richParts(label,p.tickFont,p.tickSize,p.mathScale,fg).w);text(r.x-yOut-5,y+p.tickSize*.35,label,p.tickFont,p.tickSize,{"text-anchor":"end"});}
   if(p.xLabelShow)text(r.x+r.w/2+p.xLabelDX,r.y+r.h+(p.xTickShow?xOut+p.tickSize+8:0)+p.axisSize+p.xLabelDY,p.xLabel||"x"+(d.coordinates.unit==="unknown"?"":" ("+d.coordinates.unit+")"),p.axisFont,p.axisSize,{"text-anchor":"middle"});
   if(p.yLabelShow){const x=r.x-(p.yTickShow?yOut+yw+10:0)-p.axisSize*.4+p.yLabelDX,y=r.y+r.h/2+p.yLabelDY;text(x,y,p.yLabel||"y"+(d.coordinates.unit==="unknown"?"":" ("+d.coordinates.unit+")"),p.axisFont,p.axisSize,{"text-anchor":"middle",transform:"rotate(-90 "+x+" "+y+")"});}
  }
  for(const bar of barLayout(r,scale,glyphScale,p,L.margin)){
   const {x,y,h,width,scale:s,glyph,title}=bar,fs=glyph?p.glyphBarSize:p.barSize,font=glyph?p.glyphBarFont:p.barFont,mode=glyph?p.glyphBarFormat:p.barFormat,digits=glyph?p.glyphBarDigits:p.barDigits;
   const count=glyph?p.glyphBarTicks:p.barTicks,dir=glyph?p.glyphBarTickDirection:p.barTickDirection,len=glyph?p.glyphBarTickLength:p.barTickLength,frame=glyph?p.glyphBarFrameWidth:p.barFrameWidth,left=bar.side==="left",edge=left?x:x+width,normal=left?1:-1;
   if(frame>0)add("rect",{x,y,width,height:h,stroke:fg,"stroke-width":frame,fill:"none"});
   let tickWidth=0;
   for(let k=0;k<count;k++){const py=y+h*k/(count-1),v=scaleValue(1-k/(count-1),s),label=numberLabel(v,mode,digits);tick(edge,py,normal,0,dir,len);tickWidth=Math.max(tickWidth,richParts(label,font,fs,p.mathScale,fg).w);text(edge-normal*(outward(dir,len)+5),py+fs*.35,label,font,fs,{"text-anchor":left?"end":"start"});}
   const label=(glyph?p.glyphLabel:p.mapLabel)||(glyph?(s.quantityLabel||title):d.quantity)+(s.unit==="unknown"?"":" ("+s.unit+")");
   if(glyph&&p.glyphLabelShow)text(x+width/2,y-8,label,p.glyphBarLabelFont,p.glyphBarLabelSize,{"text-anchor":"middle"});
   if(!glyph&&p.barLabelShow){
    const lx=edge-normal*(outward(dir,len)+tickWidth+10)+(left?-0.4:0.4)*p.barLabelSize+p.barLabelDX,ly=y+h/2+p.barLabelDY;
    text(lx,ly,label,p.barLabelFont,p.barLabelSize,{"text-anchor":"middle",transform:"rotate("+(left?-90:90)+" "+lx+" "+ly+")"});
   }
  }
  if(scale.resolvedMin===null)text(r.x+r.w/2,r.y+r.h/2,"No valid samples",p.tickFont,p.tickSize,{"text-anchor":"middle"});
 }

// Reuse the renderer's exact geometry, tick and bar checks before a command commits.
export function validatePlotLayout(descriptor,spec,w,h){
 const L=layout(axisGeometry(descriptor).bounds,w,h,spec.aspect,spec.view,spec.presentation,spec.glyphs?.colorScale,axisGeometry(descriptor),spec.colorScale),r=L.rect,p=spec.presentation;
 const bars=barLayout(r,spec.colorScale,spec.glyphs?.colorScale,p,L.margin);
 if(bars.some(b=>!Number.isFinite(b.h)||b.h<1))throw Error("Plot area too small for colorbars");
 if(p){const [loX,hiX,loY,hiY]=L.visibleBounds;if(p.showAxes&&p.xTickShow||p.xGridShow)axisTicks(loX,hiX,p,"x");if(p.showAxes&&p.yTickShow||p.yGridShow)axisTicks(loY,hiY,p,"y");}
 return L;
}
function svgOverlay(svg,L,segments,spec,d){
 const r=L.rect,clipId="plot-clip-"+Math.random().toString(36).slice(2),defs=el("defs"),clip=el("clipPath",{id:clipId});
 clip.append(el("rect",{x:r.x,y:r.y,width:r.w,height:r.h}));defs.append(clip);svg.prepend(defs);
 const group=el("g",{"clip-path":"url(#"+clipId+")"});
 if(spec.contours.visible&&spec.contours.width>0){
  for(const zero of [false,true]){
   if(zero&&!spec.contours.zero)continue;
   const path=segments.filter(s=>(spec.contours.zero&&s.level===0)===zero).flatMap(s=>projectContour(L,s.points)).map(pts=>"M"+pts.map(p=>p.join(" ")).join(" L")).join(" ");
    const pattern=zero?[]:contourDashPattern(spec.contours.dash,spec.contours.dashLength,spec.contours.gapLength,spec.contours.dotLength);
   if(path)group.append(el("path",{d:path,fill:"none",stroke:spec.contours.color||"#222","stroke-width":spec.contours.width*(zero?2:1),...(pattern.length?{"stroke-dasharray":pattern.join(" ")}:{})}));
  }
 }
 let path="",circle=null;
 const ctx={lineWidth:1,lineCap:"round",globalAlpha:1,strokeStyle:"#111",fillStyle:"#111",font:"11px Arial",
 beginPath(){path="";circle=null;},moveTo(x,y){path+=" M"+x+" "+y;},lineTo(x,y){path+=" L"+x+" "+y;},arc(x,y,r){circle={cx:x,cy:y,r};},
 stroke(){const a={fill:"none",stroke:this.strokeStyle,"stroke-width":this.lineWidth,"stroke-linecap":this.lineCap,opacity:this.globalAlpha};if(circle)group.append(el("circle",{...circle,...a}));else if(path)group.append(el("path",{d:path,...a}));},
 fill(){if(circle)group.append(el("circle",{...circle,fill:this.fillStyle,opacity:this.globalAlpha}));},
 fillText(t,x,y){mathText(group,x,y,t,"Arial",parseFloat(this.font)||11);}
 };
 drawGlyphsAndAtoms(ctx,L,spec,d);svg.insertBefore(group,svg.children[1]||null);
}

export class SpatialPlot2DBackend {
 constructor(target){this.target=target;this.raster=makeCanvas();this.lines=makeCanvas();this.svg=el("svg");
  this.raster.className="plot-layer";this.lines.className="plot-layer";this.svg.setAttribute("class","plot-layer");
  target.replaceChildren(this.raster,this.lines,this.svg);this.counts={raster:0,contour:0,overlay:0,layout:0};this.completedRevision=null;this.selectedAnnotation=-1;
  this.observer=new ResizeObserver(()=>this.schedule());this.observer.observe(target);
  this.onResize=()=>this.schedule();window.addEventListener("resize",this.onResize);
 }
 setSpec(spec,data,revision){if(!this.data||spec.fieldId!==this.spec?.fieldId||spec.fieldRevision!==this.spec?.fieldRevision){this.data=data;this.geo=axisGeometry(data.descriptor);this.cancelContour();this.segmentKey=null;this.rasterKey=null;}
  this.spec=structuredClone(spec);this.spec.linkedSelection=this.linkedSelection||[];this.revision=revision;this.schedule();}
 setSelectedAnnotation(index){if(this.selectedAnnotation!==index){this.selectedAnnotation=index;this.axisKey=null;this.schedule();}}
 setLinkedSelection(ids){this.linkedSelection=ids.slice();if(this.spec)this.spec.linkedSelection=this.linkedSelection;this.schedule();}
 cancelContour(){if(this.contourWorker){this.contourWorker.terminate();this.contourWorker=null;}this.pendingContour=null;this.contourFailure=null;}
 acceptContours(key,packed){const segments=[];for(let i=0;i<packed.length;i+=5)segments.push({a:[packed[i],packed[i+1]],b:[packed[i+2],packed[i+3]],level:packed[i+4]});this.segments=joinContourSegments(segments);this.segmentKey=key;}
 schedule(){if(this.raf)return;this.raf=requestAnimationFrame(()=>{this.raf=0;try{this.render();}catch(e){this.completedRevision=null;this.target.dispatchEvent(new CustomEvent("plot-error",{detail:e.message}));}});}
 render(){
  if(!this.spec)return false;const w=this.target.clientWidth,h=this.target.clientHeight;
  if(w<220||h<180){this.completedRevision=null;return false;}
  const started=performance.now();let rasterMs=0,overlayMs=0,axesMs=0;
  const ratio=Math.min(window.devicePixelRatio||1,2,Math.sqrt(MAX_PIXELS/(w*h)));
  const W=Math.max(1,Math.floor(w*ratio)),H=Math.max(1,Math.floor(h*ratio)),L=layout(this.geo.bounds,w,h,this.spec.aspect,this.spec.view,this.spec.presentation,this.spec.glyphs?.colorScale,this.geo,this.spec.colorScale);
  const sizeKey=JSON.stringify([w,h,W,H,this.spec.aspect,this.spec.view,L.rect,L.maps.map(a=>[a.log,a.base]),L.bounds,this.spec.presentation?.axisRange==="fixed"?[this.spec.presentation.xMin,this.spec.presentation.xMax,this.spec.presentation.yMin,this.spec.presentation.yMax]:null]),resized=this.raster.width!==W||this.raster.height!==H;
  if(resized){resizeCanvas(this.raster,W,H);resizeCanvas(this.lines,W,H);}
  const scale=this.spec.colorScale,levels=contourLevels(scale,this.spec.contours.count,this.spec.contours.manual);
  if(this.spec.contours.zero&&scale.resolvedMin!==null&&scale.resolvedMin<=0&&scale.resolvedMax>=0&&!levels.includes(0))levels.push(0);
  const segmentKey=JSON.stringify([this.spec.fieldId,this.spec.fieldRevision,levels]);
  if(this.spec.contours.visible&&this.segmentKey!==segmentKey){
   if(this.contourFailure?.key===segmentKey)throw Error(this.contourFailure.error);
   if(this.pendingContour!==segmentKey){
    this.cancelContour();
    const a=this.data.arrays.contours;
    if(a&&this.data.descriptor.packedContourStride===5&&JSON.stringify(this.data.descriptor.precomputedLevels)===JSON.stringify(levels)){this.acceptContours(segmentKey,a);}
    else{
     const worker=new Worker(new URL("../../compute/slice/contour-worker.js",import.meta.url),{type:"module"});
     this.contourWorker=worker;this.pendingContour=segmentKey;this.counts.contour++;
     worker.onmessage=({data:m})=>{if(this.contourWorker!==worker||this.pendingContour!==m.key)return;this.cancelContour();if(m.error)this.contourFailure={key:m.key,error:m.error};else this.acceptContours(m.key,m.packed);this.schedule();};
     worker.onerror=e=>{if(this.contourWorker!==worker)return;this.cancelContour();this.contourFailure={key:segmentKey,error:e.message||"Contour worker error"};this.schedule();};
     // Copy only the 2D values; preserve display-owned arrays.
     worker.postMessage({key:segmentKey,descriptor:this.data.descriptor,values:this.data.arrays.values,mask:this.data.arrays.mask,levels});
    }
   }
  }else if(this.pendingContour)this.cancelContour();
  const contourReady=!this.spec.contours.visible||this.segmentKey===segmentKey;
  const rkey=JSON.stringify([sizeKey,this.spec.fieldId,this.spec.fieldRevision,scale,this.spec.showMap,this.spec.glyphs?.colorScale,L.presentation?.figureBackground,L.presentation?.plotBackground,barLayout(L.rect,scale,this.spec.glyphs?.colorScale,L.presentation,L.margin).map(b=>[b.x,b.y,b.h,b.width])]);
  if(resized||rkey!==this.rasterKey){const t=performance.now();raster(this.raster,L,this.geo,this.data.arrays,scale,ratio,this.spec.glyphs?.colorScale,this.spec.showMap!==false);this.rasterKey=rkey;this.counts.raster++;rasterMs=performance.now()-t;}
  const okey=JSON.stringify([sizeKey,segmentKey,this.spec.contours,contourReady,this.spec.atoms,this.spec.glyphs,this.spec.linkedSelection]);
  if(resized||okey!==this.overlayKey){const t=performance.now();drawLines(this.lines,L,contourReady?(this.segments||[]):[],this.spec,ratio,this.data.descriptor);this.overlayKey=okey;this.counts.overlay++;overlayMs=performance.now()-t;}
  const akey=JSON.stringify([sizeKey,scale,this.data.descriptor.coordinates.unit,this.data.descriptor.unit,this.spec.glyphs?.colorScale,this.spec.presentation,this.spec.title,this.spec.panelLabel,this.spec.annotation,this.spec.annotationX,this.spec.annotationY,this.spec.annotationSize,this.spec.annotations,this.spec.marks]);
  if(akey!==this.axisKey){const t=performance.now();axes(this.svg,L,this.data.descriptor,scale,w,h,this.spec.glyphs?.colorScale);decorate(this.svg,L,this.spec,this.selectedAnnotation);this.axisKey=akey;this.counts.layout++;axesMs=performance.now()-t;}
  this.lastTiming={revision:this.revision,rasterMs,overlayMs,axesMs,totalMs:performance.now()-started};this.L=L;this.completedRevision=contourReady?this.revision:null;return contourReady;
 }
 flush(revision=this.revision){if(this.raf){cancelAnimationFrame(this.raf);this.raf=0;}if(!this.render()||this.completedRevision!==revision)throw Error("Current revision not rendered");}
 pick(x,y){if(!this.L||this.completedRevision!==this.revision)return null;const r=this.L.rect;if(x<r.x||x>r.x+r.w||y<r.y||y>r.y+r.h)return null;const [u,v]=this.L.inverse(x,y);return {u,v,value:sampleGrid(this.geo,this.data.arrays.values,this.data.arrays.mask,u,v)};}
 exportLayers(options={}){
  const revision=options.revision??this.revision;this.flush(revision);
  const w=options.width??this.target.clientWidth,h=options.height??this.target.clientHeight;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<220||h<180||w*h>MAX_EXPORT_PIXELS)throw Error("Invalid export dimensions");
  const spec=structuredClone(this.spec),data=this.data,g=this.geo,L=layout(g.bounds,w,h,spec.aspect,spec.view,spec.presentation,spec.glyphs?.colorScale,g,spec.colorScale),layer=makeCanvas(),svg=el("svg");
  resizeCanvas(layer,w,h);raster(layer,L,g,data.arrays,spec.colorScale,1,spec.glyphs?.colorScale,spec.showMap!==false);
  axes(svg,L,data.descriptor,spec.colorScale,w,h,spec.glyphs?.colorScale);decorate(svg,L,spec,-2);svgOverlay(svg,L,this.segments||[],spec,data.descriptor);
  return {raster:layer,svg,width:w,height:h};
 }
 async export(format="png",options={}){
  if(format!=="png")throw Error("Only PNG is implemented");if(this.data?.descriptor.source?.quality==="preview")throw Error("Wait for full slice before export");const revision=options.revision??this.revision;this.flush(revision);
  const w=options.width??this.target.clientWidth,h=options.height??this.target.clientHeight;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<220||h<180||w*h>MAX_EXPORT_PIXELS)throw Error("Export dimensions outside 8,000,000 pixel budget");
  const spec=structuredClone(this.spec),data=this.data,g=this.geo,L=layout(g.bounds,w,h,spec.aspect,spec.view,spec.presentation,spec.glyphs?.colorScale,g,spec.colorScale),out=makeCanvas(),layer=makeCanvas(),overlay=makeCanvas(),svg=el("svg");
  for(const c of [out,layer,overlay])resizeCanvas(c,w,h);
  raster(layer,L,g,data.arrays,spec.colorScale,1,spec.glyphs?.colorScale,spec.showMap!==false);drawLines(overlay,L,this.segments||[],spec,1,data.descriptor);axes(svg,L,data.descriptor,spec.colorScale,w,h,spec.glyphs?.colorScale);decorate(svg,L,spec,-2);
  const ctx=out.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);ctx.drawImage(layer,0,0);ctx.drawImage(overlay,0,0);
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:"image/svg+xml;charset=utf-8"}));
  try{const img=new Image();img.src=url;await img.decode();ctx.drawImage(img,0,0);}finally{URL.revokeObjectURL(url);}
  if(this.revision!==revision)throw Error("Plot changed during export");
  const blob=await new Promise((resolve,reject)=>out.toBlob(b=>b?resolve(b):reject(Error("PNG encoding failed")),"image/png"));if(this.revision!==revision)throw Error("Plot changed during PNG encoding");return blob;
 }
 dispose(){this.cancelContour();if(this.raf)cancelAnimationFrame(this.raf);this.observer.disconnect();window.removeEventListener("resize",this.onResize);this.target.replaceChildren();this.data=null;this.segments=null;}
}
