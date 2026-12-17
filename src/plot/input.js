// SPDX-License-Identifier: MPL-2.0
import {prepareGrid,MAX_NODES,gridGeometry} from "./spatial2d/grid.js";
const numeric=s=>{const t=String(s??"").trim();if(!t||/^nan$/i.test(t))return null;const n=Number(t.replace(/[dD]([+-]?\d+)$/,"e$1"));if(!Number.isFinite(n))throw Error("Invalid numeric value: "+t.slice(0,40));return n;};
const finitePair=a=>Array.isArray(a)&&a.length===2&&a.every(Number.isFinite);
function overlay(d,source){
 const glyphs=source.glyphs??[],atoms=source.atoms??[];
 if(!Array.isArray(glyphs)||glyphs.length>20000||!Array.isArray(atoms)||atoms.length>2000)throw Error("Overlay exceeds capacity");
 d.descriptor.glyphs=glyphs.map(g=>{
  if(!Number.isFinite(g.u)||!Number.isFinite(g.v)||!Number.isFinite(g.colorValue))throw Error("Invalid glyph coordinates");
  if(g.kind==="vector"){
   if(![g.x,g.y,g.magnitude].every(Number.isFinite)||g.magnitude<0||!Array.isArray(g.cartesian)||g.cartesian.length!==3||!g.cartesian.every(Number.isFinite)||g.direction!==undefined&&!finitePair(g.direction))throw Error("Invalid vector glyph");
   return {kind:"vector",u:g.u,v:g.v,x:g.x,y:g.y,magnitude:g.magnitude,colorValue:g.colorValue,cartesian:g.cartesian.slice(),direction:g.direction?.slice()};
  }
  if(g.kind==="tensor"&&[g.l1,g.l2].every(Number.isFinite)&&finitePair(g.v1)&&finitePair(g.v2)&&(!g.d1||finitePair(g.d1))&&(!g.d2||finitePair(g.d2)))return {kind:"tensor",u:g.u,v:g.v,l1:g.l1,l2:g.l2,v1:g.v1.slice(),v2:g.v2.slice(),d1:g.d1?.slice(),d2:g.d2?.slice(),colorValue:g.colorValue};
  throw Error("Invalid tensor glyph");
 });
 d.descriptor.atoms=atoms.map((a,i)=>{
  if(![a.u,a.v].every(Number.isFinite)||typeof a.symbol!=="string"||!a.symbol.trim()||a.symbol.length>3)throw Error("Invalid atom overlay");
  const image=a.image??[0,0,0];if(!Array.isArray(image)||image.length!==3||!image.every(Number.isSafeInteger))throw Error("Invalid atom image");
  return {id:String(a.id??i+1),index:Number.isSafeInteger(a.index)?a.index:i+1,symbol:a.symbol,u:a.u,v:a.v,image:image.slice()};
 });
 d.descriptor.glyphUnit=typeof source.glyphUnit==="string"?source.glyphUnit:d.descriptor.unit;return d;
}
const fieldChannels={
 vector:[["x","X component"],["y","Y component"]],
 tensor:[["largest","Largest eigenvalue"],["smallest","Smallest eigenvalue"],["trace","Trace"],["determinant","Determinant"],["xx","XX component"],["xy","XY component"],["yy","YY component"]]
};
export function mapChannels(data){return fieldChannels[data?.field?.type]||[];}
const channelCache=new WeakMap();
export function selectMapChannel(data,key){
 if(key==="original")return data;
 const name=mapChannels(data).find(([id])=>id===key)?.[1];if(!name)return null;
 const cached=channelCache.get(data);if(cached?.key===key)return cached.result;
 const {descriptor,arrays}=data,{columns,type}=data.field,n=arrays.values.length;
 const values=new Float64Array(n),mask=arrays.mask.slice();let min=Infinity,max=-Infinity,count=0;
 for(let i=0;i<n;i++){
  let v=NaN;
  if(mask[i]){
   const a=columns[0][i],b=columns[1][i];
   if(type==="vector")v=key==="x"?a:b;
   else{
    const c=columns[2][i];
    switch(key){
     case "xx":v=a;break;case "xy":v=b;break;case "yy":v=c;break;
     case "trace":v=a+c;break;case "determinant":v=a*c-b*b;break;
     default:{const mid=a/2+c/2,r=Math.hypot(a/2-c/2,b);v=key==="largest"?mid+r:mid-r;}
    }
   }
  }
  if(Number.isFinite(v)){min=Math.min(min,v);max=Math.max(max,v);count++;}else mask[i]=0;
  values[i]=v;
 }
 const unit=key==="determinant"&&descriptor.unit!=="unknown"?"("+descriptor.unit+")²":descriptor.unit;
 const result={descriptor:{...descriptor,quantity:data.field.quantity+" · "+name,unit,statistics:{min:count?min:null,max:count?max:null,validCount:count,invalidCount:n-count}},arrays:{values,mask}};
 channelCache.set(data,{key,result});return result;
}
export function sameNodeGrid(a,b){
 const x=a.descriptor,y=b.descriptor,c=x.coordinates,d=y.coordinates;
 return x.dimensions.every((n,i)=>n===y.dimensions[i])&&c.unit===d.unit&&c.sampling===d.sampling&&
  ["origin","stepU","stepV"].every(k=>c[k].every((n,i)=>n===d[k][i]))&&
  (c.plane===undefined&&d.plane===undefined||JSON.stringify(c.plane)===JSON.stringify(d.plane));
}
const coord=s=>{const n=numeric(s);if(n===null)throw Error("Missing coordinate");return n;};
function axis(values){const a=[...new Set(values)].sort((x,y)=>x-y);if(a.length<2)throw Error("Each axis requires at least two nodes");const d=(a.at(-1)-a[0])/(a.length-1);if(!Number.isFinite(d)||d<=0||a.some((v,i)=>Math.abs(v-(a[0]+i*d))>Math.max(Math.abs(d)*1e-7,Number.EPSILON*Math.max(1,Math.abs(v))*16)))throw Error("Nonuniform or scattered grid: explicit resampling is not implemented");return [a,d];}
export function parseGrid(text,name,options){
 if(text.length>64*1024*1024)throw Error("Input exceeds 64 MiB text budget");
 if(/\.json$/i.test(name)||text.trimStart().startsWith("{")){
  const j=JSON.parse(text),d=j.descriptor??j,a=j.arrays??j;
  if(d.layout&&d.layout!=="x-fastest")throw Error("Unsupported array layout");
  if(d.source?.quality==="preview")throw Error("A full Field2D is required");
  const out=prepareGrid({dimensions:d.dimensions,coordinates:d.coordinates,quantity:d.quantity,unit:d.unit,values:a.values,mask:a.mask});
  if(d.source?.rowOrder==="top-down")throw Error("Top-down SliceData requires the transfer adapter");
  return overlay(out,d);
 }
 const rows=text.split(/\r?\n/).filter(l=>l.trim()&&!l.trimStart().startsWith("#")&&!l.trimStart().startsWith("!")).map(l=>l.includes(",")?l.split(",").map(s=>s.trim()):l.includes("\t")?l.split("\t").map(s=>s.trim()):l.trim().split(/\s+/));
 const {quantity,unit,coordUnit}=options;
 if(options.format==="matrix"){
  if(rows.length<2||rows[0].length<2||rows.some(r=>r.length!==rows[0].length)||rows.length*rows[0].length>MAX_NODES)throw Error("Invalid rectangular matrix");
  return prepareGrid({dimensions:[rows[0].length,rows.length],coordinates:{origin:[options.x0,options.y0],stepU:[options.dx,0],stepV:[0,options.dy],unit:coordUnit,sampling:"nodes"},quantity,unit,values:rows.flatMap(r=>r.map(numeric))});
 }
 const col=options.column-1;if(!Number.isInteger(col)||col<2)throw Error("Value column must be >=3");
 // Optional conventional header; do not silently skip malformed numeric rows.
 if(rows.length&&/^(x|u)$/i.test(rows[0][0])&&/^(y|v)$/i.test(rows[0][1]))rows.shift();
 if(rows.length<4||rows.length>MAX_NODES)throw Error("Invalid table row count");
 const type=options.format,components=type==="vector"?2:type==="tensor"?3:1;
 const data=rows.map(r=>{if(r.length<col+components)throw Error("Missing value column");const a=Array.from({length:components},(_,i)=>numeric(r[col+i]));
  const v=a.some(x=>x===null)?null:components===1?a[0]:components===2?Math.hypot(...a):Math.hypot(a[0],Math.SQRT2*a[1],a[2]);
  return [coord(r[0]),coord(r[1]),v,a];
 });
 const [xs,dx]=axis(data.map(r=>r[0])),[ys,dy]=axis(data.map(r=>r[1])),w=xs.length,h=ys.length;
 if(w*h>MAX_NODES)throw Error("Grid exceeds node budget");
 const xm=new Map(xs.map((v,i)=>[v,i])),ym=new Map(ys.map((v,i)=>[v,i])),values=Array(w*h).fill(null),seen=new Uint8Array(w*h);
 for(const [x,y,v] of data){const i=ym.get(y)*w+xm.get(x);if(seen[i])throw Error("Duplicate grid coordinate");seen[i]=1;values[i]=v;}
 const out=prepareGrid({dimensions:[w,h],coordinates:{origin:[xs[0],ys[0]],stepU:[dx,0],stepV:[0,dy],unit:coordUnit,sampling:"nodes"},quantity,unit,values});
 out.descriptor.missingNodes=seen.length-data.length;
 if(components>1){
  const columns=Array.from({length:components},()=>new Float64Array(w*h));
  for(const [x,y,v,a] of data){if(v===null)continue;const i=ym.get(y)*w+xm.get(x);for(let k=0;k<components;k++)columns[k][i]=a[k];}
  out.field={type,quantity,columns};
  const stride=options.stride??1;if(!Number.isInteger(stride)||stride<1||stride>128)throw Error("Invalid glyph stride");
  const glyphs=[];for(const [x,y,v,a] of data){
   if(v===null||xm.get(x)%stride||ym.get(y)%stride)continue;
   if(glyphs.length>=20000)throw Error("Too many glyphs; increase glyph stride");
   if(type==="vector")glyphs.push({kind:"vector",u:x,v:y,x:a[0],y:a[1],magnitude:v,colorValue:v,cartesian:[...a,0],direction:a});
   else{const [xx,xy,yy]=a,m=(xx+yy)/2,r=Math.hypot((xx-yy)/2,xy),angle=.5*Math.atan2(2*xy,xx-yy),c=Math.cos(angle),s=Math.sin(angle);glyphs.push({kind:"tensor",u:x,v:y,l1:m+r,l2:m-r,v1:[c,s],v2:[-s,c],colorValue:v});}
  }
  out.descriptor.quantity=quantity+" magnitude";out.descriptor.glyphs=glyphs;out.descriptor.glyphUnit=unit;
 }
 return out;
}
export function gridCSV(data){const g=gridGeometry(data.descriptor),{values,mask}=data.arrays,rows=["x,y,value"];for(let j=0;j<g.h;j++)for(let i=0;i<g.w;i++){const k=j*g.w+i;rows.push([...g.world(i,j),mask[k]?values[k]:"NaN"].join(","));}return rows.join("\n")+"\n";}

// Restricted mathematical expression grammar; no JavaScript execution or property access.
const functions=Object.freeze({sin:Math.sin,cos:Math.cos,tan:Math.tan,asin:Math.asin,acos:Math.acos,atan:Math.atan,atan2:Math.atan2,sinh:Math.sinh,cosh:Math.cosh,tanh:Math.tanh,exp:Math.exp,log:Math.log,log10:Math.log10,sqrt:Math.sqrt,abs:Math.abs,floor:Math.floor,ceil:Math.ceil,sign:Math.sign,min:Math.min,max:Math.max,pow:Math.pow,hypot:Math.hypot});
export function compileExpression(source){
 const raw=String(source).trim();if(!raw||raw.length>512)throw Error("Expression length must be 1–512 characters");
 const tokens=[];let i=0;
 while(i<raw.length){if(/\s/.test(raw[i])){i++;continue;}const m=raw.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|^[A-Za-z][A-Za-z0-9]*|^\*\*|^[+\-*/%^(),]/);
  if(!m)throw Error("Invalid expression token: "+raw.slice(i,i+12));tokens.push(m[0]==="**"?"^":m[0]);i+=m[0].length;if(tokens.length>256)throw Error("Expression too complex");}
 let p=0;
 const take=t=>tokens[p]===t?(p++,true):false,need=t=>{if(!take(t))throw Error("Expected "+t);};
 function atom(){const t=tokens[p++];if(t==="("){const a=sum();need(")");return a;}
  if(t!==undefined&&/^[\d.]/.test(t)){const n=Number(t);if(!Number.isFinite(n))throw Error("Invalid constant");return ()=>n;}
  if(["x","y","v"].includes(t)){const k=["x","y","v"].indexOf(t);return a=>a[k];}
  if(t==="pi"||t==="e")return ()=>t==="pi"?Math.PI:Math.E;
  if(Object.hasOwn(functions,t)){need("(");const args=[sum()];while(take(","))args.push(sum());need(")");const fn=functions[t];if(!["min","max","hypot"].includes(t)&&args.length!==fn.length)throw Error("Wrong number of arguments to "+t);return a=>fn(...args.map(f=>f(a)));}
  throw Error("Unknown expression token "+(t??"(end)"));
 }
 function power(){const a=atom();if(take("^")){const b=unary();return v=>a(v)**b(v);}return a;}
 function unary(){if(take("+"))return unary();if(take("-")){const a=unary();return v=>-a(v);}return power();}
 function product(){let a=unary();while(["*","/","%"].includes(tokens[p])){const op=tokens[p++],l=a,b=unary();a=v=>op==="*"?l(v)*b(v):op==="/"?l(v)/b(v):l(v)%b(v);}return a;}
 function sum(){let a=product();while(["+","-"].includes(tokens[p])){const op=tokens[p++],l=a,b=product();a=v=>op==="+"?l(v)+b(v):l(v)-b(v);}return a;}
 const run=sum();if(p!==tokens.length)throw Error("Unexpected token "+tokens[p]);return (x,y,v=0)=>run([x,y,v]);
}
export function expressionGrid(expression,bounds,dimensions,quantity="Expression",unit="unknown",coordUnit="unknown"){
 const [xmin,xmax,ymin,ymax]=bounds,[w,h]=dimensions;
 if(!bounds.every(Number.isFinite)||xmax<=xmin||ymax<=ymin||![w,h].every(n=>Number.isInteger(n)&&n>=2&&n<=512))throw Error("Invalid expression grid");
 const dx=(xmax-xmin)/(w-1),dy=(ymax-ymin)/(h-1),fn=compileExpression(expression),values=[];
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){const v=fn(xmin+i*dx,ymin+j*dy);values.push(Number.isFinite(v)?v:null);}
 return prepareGrid({dimensions:[w,h],coordinates:{origin:[xmin,ymin],stepU:[dx,0],stepV:[0,dy],unit:coordUnit,sampling:"nodes"},quantity,unit,values});
}
export function transformScalarGrid(source,expression,quantity,unit){
 const {descriptor:d,arrays:a}=source,g=gridGeometry(d),fn=compileExpression(expression),values=[];
 for(let j=0;j<g.h;j++)for(let i=0;i<g.w;i++){const k=j*g.w+i,v=a.mask[k]?fn(...g.world(i,j),a.values[k]):NaN;values.push(Number.isFinite(v)?v:null);}
 return prepareGrid({dimensions:d.dimensions,coordinates:d.coordinates,quantity,unit,values});
}
// Binary linked Slice input: accept exactly one owned raster, not JSON or a volume.
// The worker's node arrays are bottom-up, independent of its legacy Canvas orientation.
export function prepareLinkedSlice(result){
 const d=result?.descriptor,a=result?.arrays,src=d?.source;
 if(!d||d.kind!=="Field2D"||d.layout!=="x-fastest"||!src?.linked||!["preview","full"].includes(src.quality)||src.rowOrder!=="bottom-up")throw Error("Invalid linked Field2D descriptor");
 const g=gridGeometry(d),n=g.w*g.h;
 if(typeof d.quantity!=="string"||!d.quantity.trim()||d.quantity.length>4200||typeof d.unit!=="string"||!d.unit.trim()||d.unit.length>256||d.coordinates.unit!=="Å")throw Error("Invalid linked quantity or units");
 if(!(a?.values instanceof Float64Array)||!(a.mask instanceof Uint8Array)||a.values.length!==n||a.mask.length!==n||a.values.buffer===a.mask.buffer)throw Error("Invalid linked raster");
 const plane=d.coordinates.plane,vec=x=>Array.isArray(x)&&x.length===3&&x.every(Number.isFinite);
 if(!plane||![plane.origin,plane.normal,plane.basisU,plane.basisV,plane.displayU,plane.displayV].every(vec)||!Array.isArray(plane.extent)||plane.extent.length!==4||!plane.extent.every(Number.isFinite))throw Error("Invalid plane metadata");
 if(!Number.isSafeInteger(src.requestId)||src.requestId<1||!Number.isSafeInteger(src.sourceRevision)||src.sourceRevision<0||!Number.isSafeInteger(src.selectionRevision)||src.selectionRevision<0)throw Error("Invalid linked revision");
 let min=Infinity,max=-Infinity,validCount=0;
 for(let i=0;i<n;i++){
  const mask=a.mask[i],v=a.values[i];
  if(mask>1||mask&&!Number.isFinite(v))throw Error("Invalid linked mask or sample");
  if(mask){min=Math.min(min,v);max=Math.max(max,v);validCount++;}
 }
 const desc={kind:"Field2D",dimensions:d.dimensions.slice(),coordinates:structuredClone(d.coordinates),quantity:d.quantity,unit:d.unit,components:[{kind:"scalar"}],layout:"x-fastest",statistics:{min:validCount?min:null,max:validCount?max:null,validCount,invalidCount:n-validCount},source:structuredClone(src),provenance:structuredClone(d.provenance??{}),glyphSource:structuredClone(d.glyphSource??null)};
 return overlay({descriptor:desc,arrays:{values:a.values,mask:a.mask}},d);
}
