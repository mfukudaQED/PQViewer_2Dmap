import {gridGeometry,sampleGrid,sampleGridIndex} from "./grid.js";
import {rgba,colorAt,writeRGBA,scaleValue} from "./color.js";
import {contourLevels} from "./contours.js";
const NS="http://www.w3.org/2000/svg";
function el(tag,attrs={},text){const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;return e;}
const fmt=x=>Math.abs(x)>1e4||x!==0&&Math.abs(x)<.001?x.toExponential(2):Number(x.toPrecision(5)).toString();
const makeCanvas=()=>document.createElement("canvas");
const MAX_PIXELS=2000000;
const MAX_EXPORT_PIXELS=8000000;
export function layout(bounds,w,h,aspect,view={zoom:1,x:0,y:0},p=null,glyphScale=null){
 if(w<220||h<180)throw Error("Plot area too small");
 const margin={l:64,r:95,t:22,b:52};
 if(p){
  const axes=p.showAxes,bar=p.showMapBar||p.showGlyphBar&&glyphScale;
  const axisL=axes?Math.max(64,Math.ceil(p.tickSize*5.8+p.axisSize-11)):12,axisB=axes?Math.max(52,p.tickSize+2*p.axisSize+18):12;
  const barSpace=bar?Math.max(95,p.barWidth+20+Math.ceil(Math.max(p.barSize,p.glyphBarSize)*6)):12;
  margin.l=axisL+(p.barSide==="left"&&bar?barSpace:0)+p.marginLeft;
  margin.r=(p.barSide==="right"?barSpace:12)+p.marginRight;
  margin.t=Math.max(22,bar?Math.max(p.barSize,p.glyphBarSize)+12:12)+p.marginTop;
  margin.b=axisB+p.marginBottom;
  if(p.axisRange==="fixed")bounds=[p.xMin,p.xMax,p.yMin,p.yMax];
 }
 const aw=w-margin.l-margin.r,ah=h-margin.t-margin.b;
 if(aw<40||ah<40)throw Error("Plot area too small for presentation margins");
 const [xmin,xmax,ymin,ymax]=bounds,cx=(xmin+xmax)/2+view.x,cy=(ymin+ymax)/2+view.y;
 let sx=aw/(xmax-xmin),sy=ah/(ymax-ymin);if(aspect==="physical")sx=sy=Math.min(sx,sy);
 sx*=view.zoom;sy*=view.zoom;
 const rect={x:margin.l,y:margin.t,w:aw,h:ah},mx=rect.x+aw/2,my=rect.y+ah/2;
 return {rect,presentation:p,margin,world:(x,y)=>[mx+(x-cx)*sx,my-(y-cy)*sy],inverse:(x,y)=>[cx+(x-mx)/sx,cy-(y-my)/sy]};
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
 const gap=entries.length>1?Math.max(30,Math.max(p.barSize,p.glyphBarSize)+18):0,available=(r.h-gap)/Math.max(1,entries.length);
 if(entries.length&&available<20)throw Error("Plot area too small for colorbars");
 const h=available*p.barLength,x=p.barSide==="right"?r.x+r.w+14:p.marginLeft+10;
 return entries.map((e,i)=>({...e,x,y:r.y+i*(available+gap)+(available-h)/2,h,width:p.barWidth}));
}

function drawLines(c,L,segments,spec,ratio,descriptor={}){
 const ctx=c.getContext("2d");ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,c.width,c.height);
 ctx.setTransform(ratio,0,0,ratio,0,0);ctx.save();const r=L.rect;ctx.beginPath();ctx.rect(r.x,r.y,r.w,r.h);ctx.clip();ctx.lineWidth=spec.contours.width;ctx.strokeStyle="rgba(20,20,20,.75)";ctx.beginPath();
 if(spec.contours.visible){
 ctx.strokeStyle=spec.contours.color||"#222222";
 ctx.setLineDash(spec.contours.dash==="dashed"?[6,4]:spec.contours.dash==="dotted"?[1,3]:[]);
 for(const s of segments){if(spec.contours.zero&&s.level===0)continue;ctx.moveTo(...L.world(...s.a));ctx.lineTo(...L.world(...s.b));}ctx.stroke();
 if(spec.contours.zero){ctx.setLineDash([]);ctx.lineWidth=spec.contours.width*2;ctx.beginPath();for(const s of segments)if(s.level===0){ctx.moveTo(...L.world(...s.a));ctx.lineTo(...L.world(...s.b));}ctx.stroke();}
 ctx.setLineDash([]);
 }
 drawGlyphsAndAtoms(ctx,L,spec,descriptor);ctx.restore();
}
export function drawGlyphsAndAtoms(ctx,L,spec,d){
 const glyphs=d.glyphs||[],style=spec.glyphs||{},scale=style.scale||1;
 const screenDirection=(u,v,dir)=>{const a=L.world(u,v),b=L.world(u+dir[0],v+dir[1]),x=b[0]-a[0],y=b[1]-a[1],n=Math.hypot(x,y);return n?[x/n,y/n]:[0,0];};
 if(style.visible&&glyphs.length){
  const max=Math.max(1e-300,...glyphs.filter(g=>g.kind==="vector").map(g=>g.magnitude));
  ctx.lineWidth=style.width||1.4;ctx.lineCap="round";ctx.globalAlpha=style.opacity??.95;
  for(const g of glyphs){
   const [x,y]=L.world(g.u,g.v);
   let color=style.color||"#172033";
   if(style.colorMode==="magnitude"&&style.colorScale)color="rgba("+rgba(g.colorValue,style.colorScale).slice(0,3).join(",")+",1)";
   if(style.colorMode==="direction"&&g.kind==="vector"&&g.magnitude>0)color="rgb("+g.cartesian.map(v=>Math.round(127.5*(1+v/g.magnitude))).join(",")+")";
   ctx.strokeStyle=ctx.fillStyle=color;
   if(g.kind==="vector"){
    const dir=screenDirection(g.u,g.v,g.direction||[g.x,g.y]),m=Math.hypot(g.x,g.y)/(style.normalize?Math.max(g.magnitude,1e-300):max)*18*scale;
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
 if(spec.atoms?.visible){const selected=new Set(spec.linkedSelection||[]);ctx.font=(spec.atoms.font||11)+"px Arial, sans-serif";const rr=spec.atoms.size||4;for(const a of d.atoms||[]){const [x,y]=L.world(a.u,a.v);ctx.fillStyle=selected.has(a.id)&&a.image.every(v=>v===0)?"#ffe16b":"#fff";ctx.strokeStyle="#111";ctx.lineWidth=selected.has(a.id)&&a.image.every(v=>v===0)?2:1;ctx.beginPath();ctx.arc(x,y,rr,0,2*Math.PI);ctx.fill();ctx.stroke();ctx.fillStyle="#111";const mode=spec.atoms.label||"symbol",lab=mode==="none"?"":mode==="index"?String(a.index):mode==="both"?a.symbol+a.index:a.symbol;ctx.fillText(lab,x+rr+2,y-rr);}}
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
  return String(value).replace(/\$|\\\(|\\\)/g,"").replace(/\\([A-Za-z]+)/g,(m,k)=>symbols[k]??m).replace(/([\^_])(?:\{([0-9+-]+)\}|([0-9+-]))/g,(m,k,a,b)=>Array.from(a??b,c=>(k==="^"?sup:sub)[base.indexOf(c)]).join(""));
 }
 function mathText(group,x,y,txt,font,size,attrs={}){
 const raw=String(txt),tex=raw.startsWith("$")&&raw.endsWith("$")?raw.slice(1,-1):null;
 if(tex&&globalThis.MathJax?.tex2svg){
  try{
   const image=globalThis.MathJax.tex2svg(tex,{display:false}).querySelector("svg");
   const [vx,vy,vw,vh]=image.getAttribute("viewBox").split(/\s+/).map(Number),f=size/1000,anchor=attrs["text-anchor"];
   const g=el("g",attrs.transform?{transform:attrs.transform}:{});image.removeAttribute("style");
   image.setAttribute("x",x-(anchor==="middle"?vw*f/2:anchor==="end"?vw*f:0));image.setAttribute("y",y+vy*f);
   image.setAttribute("width",vw*f);image.setAttribute("height",vh*f);g.append(image);group.append(g);return;
  }catch{}
 }
 group.append(el("text",{x,y,"font-family":fontCSS(font),"font-size":size,...attrs},mathLabel(txt)));
}
function decorate(svg,L,spec){
 const r=L.rect,fg=spec.presentation?.axisColor||"#222",g=el("g",{fill:fg});svg.append(g);
 if(spec.title)mathText(g,r.x+r.w/2,r.y-6,spec.title,"Times New Roman",16,{"text-anchor":"middle"});
 if(spec.panelLabel)mathText(g,r.x+8,r.y+18,spec.panelLabel,"Times New Roman",16);
 const annotations=spec.annotations||[{text:spec.annotation,x:spec.annotationX,y:spec.annotationY,size:spec.annotationSize}];
 for(const a of annotations)if(a.text)mathText(g,r.x+r.w*a.x,r.y+r.h*a.y,a.text,"Times New Roman",a.size);
 for(const m of spec.marks||[]){const [x,y]=L.world(m.u,m.v);if(x<r.x||x>r.x+r.w||y<r.y||y>r.y+r.h)continue;g.append(el("path",{d:"M"+(x-5)+" "+y+" h10 M"+x+" "+(y-5)+" v10",stroke:fg,fill:"none"}));mathText(g,x+7,y-5,m.label,"Arial",11);}

}
 const fontCSS=f=>f==="system-ui"?"system-ui, sans-serif":f+", "+(["Times New Roman","Georgia"].includes(f)?"serif":f==="Courier New"?"monospace":"sans-serif");
 function numberLabel(v,mode,digits){return mode==="decimal"?v.toFixed(digits):mode==="scientific"?v.toExponential(digits):fmt(v);}
 function ticks(lo,hi,count,step){
  if(step===0){
   const raw=(hi-lo)/Math.max(1,count-1),base=10**Math.floor(Math.log10(raw));
   if(!Number.isFinite(raw)||raw<=0||!Number.isFinite(base)||base<=0)return [];
   const v=raw/base;step=([1,2,2.5,5,10].find(x=>x>=v)||10)*base;
  }
  const first=Math.ceil(lo/step-1e-10),last=Math.floor(hi/step+1e-10),n=last-first+1;
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||n>50)throw Error("Tick interval exceeds 50 visible ticks");
  return Array.from({length:Math.max(0,n)},(_,i)=>(first+i)*step);
 }
 function detailedAxes(svg,L,d,scale,w,h,glyphScale,p){
  svg.replaceChildren();svg.setAttribute("xmlns",NS);svg.setAttribute("width",w);svg.setAttribute("height",h);svg.setAttribute("viewBox","0 0 "+w+" "+h);
  const r=L.rect,fg=p.axisColor,group=el("g",{fill:fg});svg.append(group);
  const add=(tag,attrs,txt)=>group.append(el(tag,attrs,txt)),text=(x,y,txt,font,size,attrs={})=>mathText(group,x,y,txt,font,size,attrs);
  if(p.showAxes){
   add("rect",{x:r.x,y:r.y,width:r.w,height:r.h,fill:"none",stroke:fg});
   const [loX,hiY]=L.inverse(r.x,r.y),[hiX,loY]=L.inverse(r.x+r.w,r.y+r.h);
   for(const v of ticks(loX,hiX,p.xTicks,p.xStep)){const x=L.world(v,loY)[0];add("path",{d:"M"+x+" "+(r.y+r.h)+" v5",stroke:fg,fill:"none"});text(x,r.y+r.h+p.tickSize+7,numberLabel(v,p.tickFormat,p.tickDigits),p.tickFont,p.tickSize,{"text-anchor":"middle"});}
   for(const v of ticks(loY,hiY,p.yTicks,p.yStep)){const y=L.world(loX,v)[1];add("path",{d:"M"+r.x+" "+y+" h-5",stroke:fg,fill:"none"});text(r.x-8,y+p.tickSize*.35,numberLabel(v,p.tickFormat,p.tickDigits),p.tickFont,p.tickSize,{"text-anchor":"end"});}
   text(r.x+r.w/2,r.y+r.h+p.tickSize+p.axisSize+14,p.xLabel||"x"+(d.coordinates.unit==="unknown"?"":" ("+d.coordinates.unit+")"),p.axisFont,p.axisSize,{"text-anchor":"middle"});
   const x=r.x-Math.max(51,p.tickSize*4.8),y=r.y+r.h/2;text(x,y,p.yLabel||"y"+(d.coordinates.unit==="unknown"?"":" ("+d.coordinates.unit+")"),p.axisFont,p.axisSize,{"text-anchor":"middle",transform:"rotate(-90 "+x+" "+y+")"});
  }
  for(const bar of barLayout(r,scale,glyphScale,p,L.margin)){
   const {x,y,h,width,scale:s,glyph,title}=bar,fs=glyph?p.glyphBarSize:p.barSize,font=glyph?p.glyphBarFont:p.barFont,mode=glyph?p.glyphBarFormat:p.barFormat,digits=glyph?p.glyphBarDigits:p.barDigits;
   add("rect",{x,y,width,height:h,stroke:fg,fill:"none"});
   for(let k=0;k<p.barTicks;k++){const py=y+h*k/(p.barTicks-1),v=scaleValue(1-k/(p.barTicks-1),s);add("path",{d:"M"+(x+width)+" "+py+" h4",stroke:fg});text(x+width+7,py+fs*.35,numberLabel(v,mode,digits),font,fs);}
   text(x+width/2,y-8,(glyph?p.glyphLabel:p.mapLabel)||(glyph?title:d.quantity)+(s.unit==="unknown"?"":" ("+s.unit+")"),font,fs,{"text-anchor":"middle"});
  }
  if(scale.resolvedMin===null)text(r.x+r.w/2,r.y+r.h/2,"No valid samples",p.tickFont,p.tickSize,{"text-anchor":"middle"});
 }

// Reuse the renderer's exact geometry, tick and bar checks before a command commits.
export function validatePlotLayout(descriptor,spec,w,h){
 const L=layout(gridGeometry(descriptor).bounds,w,h,spec.aspect,spec.view,spec.presentation,spec.glyphs?.colorScale),r=L.rect,p=spec.presentation;
 const bars=barLayout(r,spec.colorScale,spec.glyphs?.colorScale,p,L.margin);
 if(bars.some(b=>!Number.isFinite(b.h)||b.h<1))throw Error("Plot area too small for colorbars");
 if(p?.showAxes){const [loX,hiY]=L.inverse(r.x,r.y),[hiX,loY]=L.inverse(r.x+r.w,r.y+r.h);if(![loX,hiX,loY,hiY].every(Number.isFinite))throw Error("Nonfinite visible axis range");ticks(loX,hiX,p.xTicks,p.xStep);ticks(loY,hiY,p.yTicks,p.yStep);}
 return L;
}
function svgOverlay(svg,L,segments,spec,d){
 const r=L.rect,clipId="plot-clip-"+Math.random().toString(36).slice(2),defs=el("defs"),clip=el("clipPath",{id:clipId});
 clip.append(el("rect",{x:r.x,y:r.y,width:r.w,height:r.h}));defs.append(clip);svg.prepend(defs);
 const group=el("g",{"clip-path":"url(#"+clipId+")"});
 if(spec.contours.visible){
  for(const zero of [false,true]){
   if(zero&&!spec.contours.zero)continue;
   const path=segments.filter(s=>(spec.contours.zero&&s.level===0)===zero).map(s=>"M"+L.world(...s.a).join(" ")+" L"+L.world(...s.b).join(" ")).join(" ");
   if(path)group.append(el("path",{d:path,fill:"none",stroke:spec.contours.color||"#222","stroke-width":spec.contours.width*(zero?2:1),...(zero?{}:spec.contours.dash==="dashed"?{"stroke-dasharray":"6 4"}:spec.contours.dash==="dotted"?{"stroke-dasharray":"1 3"}:{})}));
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
  target.replaceChildren(this.raster,this.lines,this.svg);this.counts={raster:0,contour:0,overlay:0,layout:0};this.completedRevision=null;
  this.observer=new ResizeObserver(()=>this.schedule());this.observer.observe(target);
  this.onResize=()=>this.schedule();window.addEventListener("resize",this.onResize);
 }
 setSpec(spec,data,revision){if(!this.data||spec.fieldId!==this.spec?.fieldId||spec.fieldRevision!==this.spec?.fieldRevision){this.data=data;this.geo=gridGeometry(data.descriptor);this.cancelContour();this.segmentKey=null;this.rasterKey=null;}
  this.spec=structuredClone(spec);this.spec.linkedSelection=this.linkedSelection||[];this.revision=revision;this.schedule();}
 setLinkedSelection(ids){this.linkedSelection=ids.slice();if(this.spec)this.spec.linkedSelection=this.linkedSelection;this.schedule();}
 cancelContour(){if(this.contourWorker){this.contourWorker.terminate();this.contourWorker=null;}this.pendingContour=null;this.contourFailure=null;}
 acceptContours(key,packed){this.segments=[];for(let i=0;i<packed.length;i+=5)this.segments.push({a:[packed[i],packed[i+1]],b:[packed[i+2],packed[i+3]],level:packed[i+4]});this.segmentKey=key;}
 schedule(){if(this.raf)return;this.raf=requestAnimationFrame(()=>{this.raf=0;try{this.render();}catch(e){this.completedRevision=null;this.target.dispatchEvent(new CustomEvent("plot-error",{detail:e.message}));}});}
 render(){
  if(!this.spec)return false;const w=this.target.clientWidth,h=this.target.clientHeight;
  if(w<220||h<180){this.completedRevision=null;return false;}
  const started=performance.now();let rasterMs=0,overlayMs=0,axesMs=0;
  const ratio=Math.min(window.devicePixelRatio||1,2,Math.sqrt(MAX_PIXELS/(w*h)));
  const W=Math.max(1,Math.floor(w*ratio)),H=Math.max(1,Math.floor(h*ratio)),L=layout(this.geo.bounds,w,h,this.spec.aspect,this.spec.view,this.spec.presentation,this.spec.glyphs?.colorScale);
  const sizeKey=JSON.stringify([w,h,W,H,this.spec.aspect,this.spec.view,L.rect,this.spec.presentation?.axisRange==="fixed"?[this.spec.presentation.xMin,this.spec.presentation.xMax,this.spec.presentation.yMin,this.spec.presentation.yMax]:null]),resized=this.raster.width!==W||this.raster.height!==H;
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
  const rkey=JSON.stringify([sizeKey,this.spec.fieldId,this.spec.fieldRevision,scale,this.spec.showMap,this.spec.glyphs?.colorScale,this.spec.presentation?[this.spec.presentation.showMapBar,this.spec.presentation.showGlyphBar,this.spec.presentation.barSide,this.spec.presentation.barWidth,this.spec.presentation.barLength,this.spec.presentation.barSize,this.spec.presentation.glyphBarSize,this.spec.presentation.marginLeft]:null]);
  if(resized||rkey!==this.rasterKey){const t=performance.now();raster(this.raster,L,this.geo,this.data.arrays,scale,ratio,this.spec.glyphs?.colorScale,this.spec.showMap!==false);this.rasterKey=rkey;this.counts.raster++;rasterMs=performance.now()-t;}
  const okey=JSON.stringify([sizeKey,segmentKey,this.spec.contours,contourReady,this.spec.atoms,this.spec.glyphs,this.spec.linkedSelection]);
  if(resized||okey!==this.overlayKey){const t=performance.now();drawLines(this.lines,L,contourReady?(this.segments||[]):[],this.spec,ratio,this.data.descriptor);this.overlayKey=okey;this.counts.overlay++;overlayMs=performance.now()-t;}
  const akey=JSON.stringify([sizeKey,scale,this.data.descriptor.coordinates.unit,this.data.descriptor.unit,this.spec.glyphs?.colorScale,this.spec.presentation,this.spec.title,this.spec.panelLabel,this.spec.annotation,this.spec.annotationX,this.spec.annotationY,this.spec.annotationSize,this.spec.annotations,this.spec.marks]);
  if(akey!==this.axisKey){const t=performance.now();axes(this.svg,L,this.data.descriptor,scale,w,h,this.spec.glyphs?.colorScale);decorate(this.svg,L,this.spec);this.axisKey=akey;this.counts.layout++;axesMs=performance.now()-t;}
  this.lastTiming={revision:this.revision,rasterMs,overlayMs,axesMs,totalMs:performance.now()-started};this.L=L;this.completedRevision=contourReady?this.revision:null;return contourReady;
 }
 flush(revision=this.revision){if(this.raf){cancelAnimationFrame(this.raf);this.raf=0;}if(!this.render()||this.completedRevision!==revision)throw Error("Current revision not rendered");}
 pick(x,y){if(!this.L||this.completedRevision!==this.revision)return null;const r=this.L.rect;if(x<r.x||x>r.x+r.w||y<r.y||y>r.y+r.h)return null;const [u,v]=this.L.inverse(x,y);return {u,v,value:sampleGrid(this.geo,this.data.arrays.values,this.data.arrays.mask,u,v)};}
 exportLayers(options={}){
  const revision=options.revision??this.revision;this.flush(revision);
  const w=options.width??this.target.clientWidth,h=options.height??this.target.clientHeight;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<220||h<180||w*h>MAX_EXPORT_PIXELS)throw Error("Invalid export dimensions");
  const spec=structuredClone(this.spec),data=this.data,g=this.geo,L=layout(g.bounds,w,h,spec.aspect,spec.view,spec.presentation,spec.glyphs?.colorScale),layer=makeCanvas(),svg=el("svg");
  resizeCanvas(layer,w,h);raster(layer,L,g,data.arrays,spec.colorScale,1,spec.glyphs?.colorScale,spec.showMap!==false);
  axes(svg,L,data.descriptor,spec.colorScale,w,h,spec.glyphs?.colorScale);decorate(svg,L,spec);svgOverlay(svg,L,this.segments||[],spec,data.descriptor);
  return {raster:layer,svg,width:w,height:h};
 }
 async export(format="png",options={}){
  if(format!=="png")throw Error("Only PNG is implemented");if(this.data?.descriptor.source?.quality==="preview")throw Error("Wait for full slice before export");const revision=options.revision??this.revision;this.flush(revision);
  const w=options.width??this.target.clientWidth,h=options.height??this.target.clientHeight;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<220||h<180||w*h>MAX_EXPORT_PIXELS)throw Error("Export dimensions outside 8,000,000 pixel budget");
  const spec=structuredClone(this.spec),data=this.data,g=this.geo,L=layout(g.bounds,w,h,spec.aspect,spec.view,spec.presentation,spec.glyphs?.colorScale),out=makeCanvas(),layer=makeCanvas(),overlay=makeCanvas(),svg=el("svg");
  for(const c of [out,layer,overlay])resizeCanvas(c,w,h);
  raster(layer,L,g,data.arrays,spec.colorScale,1,spec.glyphs?.colorScale,spec.showMap!==false);drawLines(overlay,L,this.segments||[],spec,1,data.descriptor);axes(svg,L,data.descriptor,spec.colorScale,w,h,spec.glyphs?.colorScale);decorate(svg,L,spec);
  const ctx=out.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);ctx.drawImage(layer,0,0);ctx.drawImage(overlay,0,0);
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:"image/svg+xml;charset=utf-8"}));
  try{const img=new Image();img.src=url;await img.decode();ctx.drawImage(img,0,0);}finally{URL.revokeObjectURL(url);}
  if(this.revision!==revision)throw Error("Plot changed during export");
  const blob=await new Promise((resolve,reject)=>out.toBlob(b=>b?resolve(b):reject(Error("PNG encoding failed")),"image/png"));if(this.revision!==revision)throw Error("Plot changed during PNG encoding");return blob;
 }
 dispose(){this.cancelContour();if(this.raf)cancelAnimationFrame(this.raf);this.observer.disconnect();window.removeEventListener("resize",this.onResize);this.target.replaceChildren();this.data=null;this.segments=null;}
}
