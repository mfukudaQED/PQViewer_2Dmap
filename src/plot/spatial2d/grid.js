// Scientific grid is node-sampled, x-fastest: values[j*width+i], j increasing along basisV.
export const MAX_NODES=1048576;
const finitePair=(a)=>Array.isArray(a)&&a.length===2&&a.every(Number.isFinite);
export function gridGeometry({dimensions,coordinates:c}){
 const [w,h]=dimensions||[];if(!Number.isInteger(w)||!Number.isInteger(h)||w<2||h<2||w*h>MAX_NODES)throw Error("Grid dimensions outside budget");
 if(!c||![c.origin,c.stepU,c.stepV].every(finitePair)||typeof c.unit!=="string"||!c.unit.trim()||c.sampling!=="nodes")throw Error("Explicit node coordinates and units required");
 const [ux,uy]=c.stepU,[vx,vy]=c.stepV,[ox,oy]=c.origin,det=ux*vy-uy*vx,scale=Math.hypot(ux,uy)*Math.hypot(vx,vy);
 if(!Number.isFinite(det)||!scale||Math.abs(det)<=scale*1e-12)throw Error("Degenerate grid basis");
 const world=(i,j)=>[ox+i*ux+j*vx,oy+i*uy+j*vy];
 const index=(x,y)=>[((x-ox)*vy-(y-oy)*vx)/det,(ux*(y-oy)-uy*(x-ox))/det];
 const corners=[world(0,0),world(w-1,0),world(w-1,h-1),world(0,h-1)];
 const xs=corners.map(p=>p[0]),ys=corners.map(p=>p[1]),bounds=[Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)];
 if(!bounds.every(Number.isFinite)||!Number.isFinite(bounds[1]-bounds[0])||!Number.isFinite(bounds[3]-bounds[2])||bounds[1]<=bounds[0]||bounds[3]<=bounds[2])throw Error("Invalid physical extent");
 return {w,h,world,index,corners,bounds,separable:uy===0&&vx===0};
}
export function prepareGrid(input){
 const {dimensions,coordinates,quantity,unit,values,mask}=input;
 const g=gridGeometry(input),n=g.w*g.h;
 if(typeof quantity!=="string"||!quantity.trim()||typeof unit!=="string"||!unit.trim())throw Error("Explicit quantity and unit required (use unknown when unknown)");
 if(!Array.isArray(values)||values.length!==n||mask!==undefined&&(!Array.isArray(mask)||mask.length!==n))throw Error("Grid length mismatch");
 const v=new Float64Array(n),m=new Uint8Array(n);let min=Infinity,max=-Infinity,validCount=0;
 for(let i=0;i<n;i++){
  if(values[i]!==null&&!Number.isFinite(values[i]))throw Error("Invalid grid value");
  if(mask!==undefined&&mask[i]!==0&&mask[i]!==1)throw Error("Mask must be 0 or 1");
  v[i]=values[i]===null?NaN:values[i];m[i]=Number.isFinite(v[i])&&(mask===undefined||mask[i]===1)?1:0;
  if(m[i]){min=Math.min(min,v[i]);max=Math.max(max,v[i]);validCount++;}
 }
 return {descriptor:{kind:"Field2D",dimensions:[g.w,g.h],coordinates:structuredClone(coordinates),quantity,unit,components:[{kind:"scalar"}],layout:"x-fastest",statistics:{min:validCount?min:null,max:validCount?max:null,validCount,invalidCount:n-validCount},provenance:{kind:"local-grid-json",schemaVersion:1}},arrays:{values:v,mask:m}};
}
// Bilinear display interpolation; invalid corners with nonzero weight invalidate the sample.
export function sampleGrid(g,values,mask,x,y){
 return sampleGridIndex(g,values,mask,...g.index(x,y));
}
// Same interpolation for precomputed device-pixel grid coordinates.
export function sampleGridIndex(g,values,mask,i,j){
 const eps=1e-9;
 if(i< -eps||j< -eps||i>g.w-1+eps||j>g.h-1+eps)return NaN;
 i=Math.max(0,Math.min(g.w-1,i));j=Math.max(0,Math.min(g.h-1,j));
 const a=Math.min(g.w-2,Math.floor(i)),b=Math.min(g.h-2,Math.floor(j)),u=i-a,v=j-b;
 // Preserve corner order, weights, mask semantics and floating-point addition.
 // Avoid allocating four pairs for every device pixel.
 let sum=0,k=b*g.w+a,z=(1-u)*(1-v);
 if(!(z<=0)){if(!mask[k]||!Number.isFinite(values[k]))return NaN;sum+=z*values[k];}
 k=b*g.w+a+1;z=u*(1-v);
 if(!(z<=0)){if(!mask[k]||!Number.isFinite(values[k]))return NaN;sum+=z*values[k];}
 k=(b+1)*g.w+a;z=(1-u)*v;
 if(!(z<=0)){if(!mask[k]||!Number.isFinite(values[k]))return NaN;sum+=z*values[k];}
 k=(b+1)*g.w+a+1;z=u*v;
 if(!(z<=0)){if(!mask[k]||!Number.isFinite(values[k]))return NaN;sum+=z*values[k];}
 return sum;
}
export function demoGrid(){
 const w=81,h=65,values=[],mask=[];
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){const x=(i-40)/14,y=(j-32)/14;values.push(Math.exp(-((x+1)**2+y*y))-0.8*Math.exp(-((x-1)**2+(y-.5)**2)));mask.push(i<7&&j>52?0:1);}
 return {dimensions:[w,h],coordinates:{origin:[-4,-3],stepU:[.1,0],stepV:[.025,.1],unit:"Å",sampling:"nodes"},quantity:"Synthetic scalar field",unit:"a.u.",values,mask};
}
