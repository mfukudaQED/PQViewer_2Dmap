// Legacy logical raster coordinates are independent of Canvas backing sizes.
// These limits apply only to the internal tile candidate, never to old UI inputs.
export const LEGACY_TILE_BUDGET=32*1024*1024;
export const LEGACY_TILE_PATH_LIMIT=16384;
export const LEGACY_TILE_HALO=2;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm=a=>{const n=Math.hypot(...a)||1;return a.map(x=>x/n);};
export function validateLegacyTileStyle(style){
 if(!style||Object.keys(style).sort().join(",")!=="anchor,arrowHead,contourWidth,heads,lineWidth,normalize,scale,tensorMode"||
 !["scale","lineWidth","arrowHead","contourWidth"].every(k=>finite(style[k]))||
 !["center","tail","head"].includes(style.anchor)||!["ellipse","principal"].includes(style.tensorMode)||
 typeof style.normalize!=="boolean"||typeof style.heads!=="boolean")throw Error("Invalid tile glyph style");
 return {...style};
}
// Bounds include both the legacy shaft and the filled triangular head.
// The two-pixel pad protects antialiasing; no geometry is truncated at a tile.
export function legacyGlyphBounds(g,plane,style){
 const {pixelX:x,pixelY:y}=g,pad=Math.max(.2,style.lineWidth)/2+2;
 let box;
 if(g.kind==="tensor"){
  const lmax=Math.max(Math.abs(g.l1),Math.abs(g.l2),1e-12),r1=Math.sqrt(Math.abs(g.l1)/lmax)*style.scale*16,r2=Math.sqrt(Math.abs(g.l2)/lmax)*style.scale*16;
  if(style.tensorMode==="ellipse"&&r1<0)throw Error("Invalid legacy ellipse radius");
  const r=Math.max(Math.abs(r1),Math.abs(r2),style.tensorMode==="ellipse"?2:0)+pad;
  box=[x-r,y-r,x+r,y+r];
 }else if(g.kind==="vector"){
  const v=style.normalize?norm(g.cartesian):g.cartesian,vx=dot(v,plane.u)*style.scale*12,vy=dot(v,plane.v)*style.scale*12;
  const t=style.anchor==="center"?-.5:style.anchor==="head"?-1:0;
  const x0=x+t*vx,y0=y+t*vy,x1=x+(t+1)*vx,y1=y+(t+1)*vy,px=[x0,x1],py=[y0,y1];
  if(style.heads&&style.arrowHead>0){
   const a=Math.atan2(y1-y0,x1-x0),head=style.arrowHead,hw=head*.45;
   px.push(x1-head*Math.cos(a)+hw*Math.sin(a),x1-head*Math.cos(a)-hw*Math.sin(a));
   py.push(y1-head*Math.sin(a)-hw*Math.cos(a),y1-head*Math.sin(a)+hw*Math.cos(a));
  }
  box=[Math.min(...px)-pad,Math.min(...py)-pad,Math.max(...px)+pad,Math.max(...py)+pad];
 }else throw Error("Invalid tile glyph");
 if(!box.every(finite))throw Error("Non-finite legacy glyph bounds");
 return box;
}
export function intersectsLegacyTile(box,r){
 return box[2]>=r.x&&box[0]<=r.x+r.w&&box[3]>=r.y&&box[1]<=r.y+r.h;
}
export function expandLegacyTile(r,pad,w,h){
 const x=clamp(Math.floor(r.x-pad),0,w),y=clamp(Math.floor(r.y-pad),0,h),right=clamp(Math.ceil(r.x+r.w+pad),0,w),bottom=clamp(Math.ceil(r.y+r.h+pad),0,h);
 return {x,y,w:right-x,h:bottom-y};
}
export function validateLegacyTileRegion(r,w,h){
 if(!r||Object.keys(r).sort().join(",")!=="h,w,x,y"||!["x","y","w","h"].every(k=>Number.isSafeInteger(r[k]))||r.x<0||r.y<0||r.w<1||r.h<1||r.x+r.w>w||r.y+r.h>h)throw Error("Invalid legacy tile region");
 return r;
}
export function legacyTilePlan(w,h,{region={x:0,y:0,w,h},style,levels=0,glyphStride=1,glyphReach=0,glyphs=false,coreLimit=128}){
 if(![w,h].every(n=>Number.isSafeInteger(n)&&n>=2&&n<=8192)||!Number.isSafeInteger(levels)||levels<0||levels>120||!Number.isSafeInteger(glyphStride)||glyphStride<1||!finite(glyphReach)||glyphReach<0||![16,32,64,128].includes(coreLimit))throw Error("Invalid legacy tile plan");
 validateLegacyTileRegion(region,w,h);style=validateLegacyTileStyle(style);
 const step=Math.max(1,Math.floor(Math.max(w,h)/900)),contourPad=Math.max(.5,style.contourWidth)/2+2;
 let chosen=null;
 for(const side of [128,64,32,16]){
  if(side>coreLimit)continue;
  const span=side+2*LEGACY_TILE_HALO,cellSpan=Math.ceil((span+2*contourPad)/step)+2;
  const pathSegments=levels?2*Math.min(Math.floor((w-1)/step),cellSpan)*Math.min(Math.floor((h-1)/step),cellSpan):0;
  const gspan=Math.ceil((span+2*glyphReach)/glyphStride)+2;
  const anchors=glyphs?Math.min(Math.floor((w-1)/glyphStride),gspan)*Math.min(Math.floor((h-1)/glyphStride),gspan):0;
  const packets=Math.ceil(pathSegments/1024)*levels+levels+Math.ceil(anchors/128);
  const geometryBytes=pathSegments*levels*32+anchors*80+packets*128;
  if(pathSegments<=LEGACY_TILE_PATH_LIMIT&&geometryBytes<=LEGACY_TILE_BUDGET){chosen={side,pathSegments,anchors,geometryBytes};break;}
 }
 if(!chosen)throw Error("Legacy local geometry budget cannot cover requested paint reach");
 const {side}=chosen,columns=Math.ceil(region.w/side),rows=Math.ceil(region.h/side);
 return {...chosen,w,h,region:{...region},columns,rows,count:columns*rows,step,contourPad,halo:LEGACY_TILE_HALO,style};
}
export function legacyTileAt(plan,index){
 if(!Number.isSafeInteger(index)||index<0||index>=plan.count)throw Error("Invalid tile index");
 const {region,side,columns,w,h,halo}=plan,x=region.x+(index%columns)*side,y=region.y+Math.floor(index/columns)*side;
 const core={x,y,w:Math.min(side,region.x+region.w-x),h:Math.min(side,region.y+region.h-y)};
 return {index,core,paint:expandLegacyTile(core,halo,w,h)};
}
// A bounded viewport target receives one painted halo tile at a time. Logical
// geometry and source sample resolution never depend on the viewport size.
export function createLegacyViewportBacking(canvas,{width,height,logicalWidth,logicalHeight,dest}){
 if(![width,height,logicalWidth,logicalHeight].every(n=>Number.isSafeInteger(n)&&n>0)||width*height*4>LEGACY_TILE_BUDGET||![dest.x,dest.y,dest.w,dest.h].every(finite)||dest.w<=0||dest.h<=0)throw Error("Invalid viewport backing");
 canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext("2d");if(!ctx){canvas.width=canvas.height=0;throw Error("Missing viewport Canvas");}
 ctx.fillStyle="#fff";ctx.fillRect(0,0,width,height);
 const sx=dest.w/logicalWidth,sy=dest.h/logicalHeight;
 let closed=false;
 return {
  draw(tile,paint,core){
   if(closed||tile.width!==paint.w||tile.height!==paint.h)throw Error("Invalid viewport tile");
   validateLegacyTileRegion(paint,logicalWidth,logicalHeight);validateLegacyTileRegion(core,logicalWidth,logicalHeight);
   if(core.x<paint.x||core.y<paint.y||core.x+core.w>paint.x+paint.w||core.y+core.h>paint.y+paint.h)throw Error("Invalid viewport tile core");
   // Clip in destination coordinates but draw the full halo so filtering can
   // sample neighboring pixels. Fractional transforms require exact testing.
   ctx.save();ctx.beginPath();ctx.rect(dest.x+core.x*sx,dest.y+core.y*sy,core.w*sx,core.h*sy);ctx.clip();
   ctx.drawImage(tile,dest.x+paint.x*sx,dest.y+paint.y*sy,paint.w*sx,paint.h*sy);ctx.restore();
  },
  close(){if(!closed){closed=true;canvas.width=canvas.height=0;}},
  diagnostics:()=>({closed,bytes:canvas.width*canvas.height*4})
 };
}
