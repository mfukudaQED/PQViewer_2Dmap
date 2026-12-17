// SPDX-License-Identifier: MPL-2.0
import {SpatialPlot2DBackend,validatePlotLayout,axisGeometry,resolveAxisBounds,axisTicks,numberLabel} from "./src/plot/spatial2d/renderer.js";
import {defaultPlotSettings,spec} from "./src/plot/spatial2d/settings.js";
import {prepareGrid,demoGrid,gridGeometry} from "./src/plot/spatial2d/grid.js";
import {palettes,colorAt} from "./src/plot/spatial2d/color.js";
import {contourDashPattern} from "./src/plot/spatial2d/contours.js";
import {parseGrid,gridCSV,expressionGrid,transformScalarGrid,mapChannels,selectMapChannel,sameNodeGrid} from "./src/plot/input.js";
import {hybridPDF} from "./src/plot/pdf.js";
import {connectLiveSlice,liveToken} from "./src/plot/live-slice-link.js";

const $=id=>document.getElementById(id),main=$("main"),panel=$("controlPanel"),plotGrid=$("plotGrid"),status=$("status"),file=$("file");
const refs=Object.fromEntries([...panel.querySelectorAll("[id]")].map(e=>[e.id,e]));
const controls=[...panel.querySelectorAll("[data-setting]")],base=defaultPlotSettings();
let renderer=null,plot=null,plots=[],active=null,nextPlotId=0;
let settings={...base},data=null,sourceId=0,revision=0,raw=null,sourceName="Synthetic demo",loadGeneration=0,exporting=false,popup=null,popupTimer=null;
const linkedMode=!!liveToken(location.hash);let liveState={quality:"waiting",generation:0},liveStyleSink=null;
const say=s=>{status.textContent=s;};
const fail=e=>say("Error: "+(e.message||String(e)));
const option=(v,label=v)=>new Option(label,v);
refs.palette.replaceChildren(...palettes.map(v=>option(v,v==="blueWhiteRed"?"Blue – White – Red":v)));
refs.glyphPalette.replaceChildren(...palettes.map(v=>option(v)));
const paletteMenu=document.createElement("div");paletteMenu.className="stylePickerMenu paletteMenu";paletteMenu.hidden=true;
const paletteButton=document.createElement("button");paletteButton.className="stylePickerBtn";paletteButton.type="button";paletteButton.textContent="Palettes ▾";
const picker=document.createElement("span");picker.className="stylePicker";picker.append(paletteButton,paletteMenu);refs.palette.after(picker);
for(const v of palettes){const b=document.createElement("button");b.type="button";b.className="stylePickerItem";b.textContent=v;const sw=document.createElement("span");sw.className="swatch";sw.style.background="linear-gradient(90deg,"+Array.from({length:17},(_,i)=>"rgb("+colorAt(i/16,v).join(",")+")").join(",")+")";b.append(sw);b.onclick=()=>{change({colormapId:v});paletteMenu.hidden=true;};paletteMenu.append(b);}
paletteButton.onclick=()=>{paletteMenu.hidden=!paletteMenu.hidden;};
const panelSummary=panel.querySelector("summary");
function measurePanelHeader(){panel.style.setProperty("--panelSummaryHeight",panelSummary.getBoundingClientRect().height+"px");}
const panelHeaderObserver=new ResizeObserver(measurePanelHeader);panelHeaderObserver.observe(panelSummary);

// Keep the native select as the Config/setting owner and present a line preview menu.
const lineSelect=refs.contourLineStyle,linePicker=document.createElement("span"),lineButton=document.createElement("button"),lineMenu=document.createElement("div");
linePicker.className="stylePicker";lineButton.type="button";lineButton.className="stylePickerBtn";lineButton.id="contourLinePicker";lineButton.setAttribute("aria-label","Contour line style");lineButton.setAttribute("aria-expanded","false");lineMenu.className="stylePickerMenu contourLineMenu";lineMenu.hidden=true;
lineSelect.classList.add("nativeHiddenSelect");lineSelect.after(linePicker);linePicker.append(lineButton,lineMenu);
function linePreview(kind){
 const svg=document.createElementNS("http://www.w3.org/2000/svg","svg"),path=document.createElementNS(svg.namespaceURI,"path");
 svg.setAttribute("class","contourLinePreview");svg.setAttribute("viewBox","0 0 54 16");svg.setAttribute("aria-hidden","true");
 path.setAttribute("d","M2 8 H52");path.setAttribute("stroke",settings.contourColor);path.setAttribute("stroke-width",Math.min(8,settings.width));path.setAttribute("fill","none");
 const a=contourDashPattern(kind,settings.contourDashLength,settings.contourGapLength,settings.contourDotLength);if(a.length)path.setAttribute("stroke-dasharray",a.join(" "));svg.append(path);return svg;
}
function closeLineMenu(){lineMenu.hidden=true;lineButton.setAttribute("aria-expanded","false");}
function refreshLinePicker(){
 lineButton.replaceChildren(linePreview(settings.contourDash),document.createTextNode("▾"));lineButton.title=settings.contourDash;
 for(const b of lineMenu.children){b.replaceChildren(document.createTextNode(b.dataset.lineStyle),linePreview(b.dataset.lineStyle));b.classList.toggle("active",b.dataset.lineStyle===settings.contourDash);b.setAttribute("aria-pressed",String(b.dataset.lineStyle===settings.contourDash));}
}
for(const o of lineSelect.options){const b=document.createElement("button");b.type="button";b.className="stylePickerItem";b.dataset.lineStyle=o.value;b.onclick=e=>{e.preventDefault();e.stopPropagation();change({contourDash:o.value});closeLineMenu();lineButton.focus();};lineMenu.append(b);}
lineButton.onclick=e=>{e.preventDefault();e.stopPropagation();lineMenu.hidden=!lineMenu.hidden;lineButton.setAttribute("aria-expanded",String(!lineMenu.hidden));};
const closeOutside=e=>{if(!linePicker.contains(e.target))closeLineMenu();};
panel.addEventListener("click",closeOutside);document.addEventListener("click",closeOutside);
linePicker.addEventListener("keydown",e=>{if(e.key==="Escape"){closeLineMenu();lineButton.focus();e.stopPropagation();}});

function refreshPalette(){refs.paletteSample.style.background="linear-gradient(90deg,"+Array.from({length:33},(_,i)=>"rgb("+colorAt(i/32,settings.colormapId,settings.reverse,settings.bands).join(",")+")").join(",")+")";}
// Keep auto labels visible in the controls while preserving custom labels.
function labelsFor(d){
 const u=d.descriptor.coordinates.unit,unit=u==="unknown"||!u?"":(u==="Å"||u==="Å")?" (Å)":" ("+u+")";
 const [x,y]=d.descriptor.source?.linked?["$u$","$v$"]:["$x$","$y$"];return {xLabel:x+unit,yLabel:y+unit};
}
function withLabels(p,d,oldData=null){const q={...p},auto=labelsFor(d),old=oldData?labelsFor(oldData):{};
 for(const k of ["xLabel","yLabel"])if(!q[k]||q[k]===old[k])q[k]=auto[k];
 return q;
}
const annotationKeys={annotation:"text",annotationX:"x",annotationY:"y",annotationSize:"size",annotationShow:"show",annotationFont:"font",annotationColor:"color",annotationRotation:"rotation",annotationScaleX:"scaleX",annotationScaleY:"scaleY",annotationFrame:"frame"};
function newAnnotation(text=""){return {text,x:.1,y:.15,size:16,show:true,font:"Times New Roman",color:"#172033",rotation:0,scaleX:1,scaleY:1,frame:false,anchor:"center"};}
function annotationValues(a){return Object.fromEntries(Object.entries(annotationKeys).map(([k,v])=>[k,a[v]??base[k]]));}
function annotationFromSettings(p,prev){return {...prev,...Object.fromEntries(Object.entries(annotationKeys).map(([k,v])=>[v,p[k]]))};}
function migrateContourStyle(p){
 const q={...p};
 if(q.glyphLengthMode===undefined&&q.glyphNormalize!==undefined)q.glyphLengthMode="legacy";
 if(q.contourDash==="dashed")q.contourDashLength??=6;
 if(q.contourDash==="dotted"){q.contourDotLength??=1;q.contourGapLength??=3;}
 return q;
}
function migrateSettings(p){
 const q=migrateContourStyle(p);
 if(q.glyphBarSide===undefined)q.glyphBarSide=q.barSide??base.glyphBarSide;
 for(const k of ["x","y"]){
  if(q[k+"TickFormat"]===undefined)q[k+"TickFormat"]=q.tickFormat??base.tickFormat;
  if(q[k+"TickDigits"]===undefined)q[k+"TickDigits"]=q.tickDigits??base.tickDigits;
  if(q[k+"TickDirection"]===undefined)q[k+"TickDirection"]="out";
 }
 for(const [k,v] of Object.entries({topTicks:false,rightTicks:false,titleSize:16,panelLabelSize:16,barLabelSize:q.barSize??11,glyphBarLabelSize:q.glyphBarSize??11,glyphBarWidth:q.barWidth??15,glyphBarLength:q.barLength??1,glyphBarTicks:q.barTicks??3}))if(q[k]===undefined)q[k]=v;
 return q;
}
function restoreAnnotation(a){
 const b={...newAnnotation(),...a,anchor:a.anchor??"baseline"};
 checkedSettings({...annotationValues(b)});
 if(!["center","baseline"].includes(b.anchor))throw Error("Invalid text anchor");
 return b;
}
function applyUIStyle(){
 for(const doc of new Set([document,panel.ownerDocument])){
  doc.body.dataset.theme=settings.theme;doc.documentElement.style.setProperty("--uiFont",settings.uiFont);
  doc.documentElement.style.setProperty("--uiFontSize",settings.uiFontSize+"px");doc.documentElement.style.setProperty("--pqv-accent",settings.accentColor);
 }
 plotGrid.style.setProperty("--pqv-accent",settings.accentColor);
}
function updateLogInfo(){
 const message=[],log=["x","y"].filter(k=>settings[k+"Scale"]==="log");
 if(log.length&&data){
  const geo=axisGeometry(data.descriptor);
  try{
   const b=resolveAxisBounds(geo,settings);
   for(const k of log){
    const i=k==="x"?0:2,u=data.descriptor.coordinates.unit;
    message.push(k.toUpperCase()+" log (base "+settings[k+"LogBase"]+"), "+(settings.axisRange==="auto"?"auto":"fixed")+" range "+Number(b[i].toPrecision(8))+" – "+Number(b[i+1].toPrecision(8))+" "+u);
    if(geo.bounds[i]<=0)message.push(k.toUpperCase()+": nonpositive coordinates excluded");
    const t=axisTicks(b[i],b[i+1],settings,k).major,labels=t.map(v=>numberLabel(v,settings[k+"TickFormat"],settings[k+"TickDigits"]));
    if(settings[k+"TickFormat"]!=="auto"&&(new Set(labels).size!==labels.length||labels.includes("0")))message.push(k.toUpperCase()+": rounded tick labels; use auto/scientific or more digits");
   }
  }catch(e){message.push(e.message);}
  if(settings.aspect==="physical")message.push("Physical Equal unavailable for log axes (Free used)");
 }
 refs.logAxisInfo.textContent=message.join(" · ");
 for(const e of controls)if(e.dataset.setting==="aspect")e.title=log.length?"Physical Equal is retained but Free is used for log axes":"";
}
function writeControls(){refreshMapChoices();for(const e of controls){const v=settings[e.dataset.setting];if(e.type==="checkbox")e.checked=v;else e.value=v;}refs.glyphMagnitudeSource.disabled=settings.glyphColorMode!=="magnitude"||!data?.descriptor.glyphs?.some(g=>g.kind==="vector");
 refs.glyphLengthMode.disabled=!data?.descriptor.glyphs?.some(g=>g.kind==="vector");
 refreshPalette();refreshLinePicker();applyUIStyle();updateLogInfo();info();}
function checkedSettings(candidate){
 const next={...base};
 for(const [k,v] of Object.entries(candidate)){
  if(!Object.hasOwn(base,k))throw Error("Unknown config setting: "+k);
  if(typeof v!==typeof base[k]||typeof v==="number"&&!Number.isFinite(v)||typeof v==="string"&&v.length>2000)throw Error("Invalid config setting: "+k);
  next[k]=v;
 }
 for(const e of controls){const v=next[e.dataset.setting];
  if(e.tagName==="SELECT"&&e.dataset.setting!=="mapSource"&&![...e.options].some(o=>o.value===v))throw Error("Invalid "+e.dataset.setting);
  if((e.type==="number"||e.type==="range")&&(!Number.isFinite(v)||e.min!==""&&v<Number(e.min)||e.max!==""&&v>Number(e.max)||e.step!=="any"&&e.step!==""&&Number(e.step)===1&&!Number.isInteger(v)))throw Error("Invalid "+e.dataset.setting);
  if(e.type==="color"&&!/^#[0-9a-fA-F]{6}$/.test(v))throw Error("Invalid color");
 }
 if(!Number.isInteger(next.exportWidth)||!Number.isInteger(next.exportHeight)||next.exportWidth*next.exportHeight>8000000)throw Error("Export limit: 8,000,000 pixels");
 if(next.mapSource!=="original"&&next.mapSource!=="none"&&!next.mapSource.startsWith("dataset:")&&!["x","y","largest","smallest","trace","determinant","xx","xy","yy"].includes(next.mapSource))throw Error("Invalid Map Data");
 if([next.zoom,next.zoomX,next.zoomY].some(v=>!Number.isFinite(v)||v<.2||v>20))throw Error("Zoom outside range");
 return next;
}
const fieldKeys=new WeakMap();let nextFieldKey=0;
function fieldKey(d){if(!fieldKeys.has(d))fieldKeys.set(d,++nextFieldKey);return fieldKeys.get(d);}
function compatibleScalars(d){
 if(!d)return [];
 const matches=datasets.filter(q=>q.data!==d&&!q.data.field&&!q.data.descriptor.glyphs?.length&&sameNodeGrid(d,q.data));
 return matches.filter(q=>matches.filter(other=>other.name===q.name).length===1);
}
function getMap(d,key){
 if(key==="none")return null;
 if(key.startsWith("dataset:")){
  const q=compatibleScalars(d).find(q=>q.name===key.slice(8));if(!q)return null;
  const {quantity,unit,statistics}=q.data.descriptor;
  return {descriptor:{...d.descriptor,quantity,unit,statistics},arrays:q.data.arrays};
 }
 return selectMapChannel(d,key);
}
function refreshMapChoices(){
 const original=data?.field?.type==="tensor"?"Frobenius norm":data?.field?.type==="vector"?"Magnitude":"Original";
 const choices=[option("original",original),...mapChannels(data).map(([id,label])=>option(id,label)),...compatibleScalars(data).map(q=>option("dataset:"+q.name,q.name)),option("none","None")];
 if(!choices.some(o=>o.value===settings.mapSource))choices.push(option(settings.mapSource,"Unavailable (map hidden)"));
 refs.mapSource.replaceChildren(...choices);
}
function makeSpec(d,p,id,record=active,map=getMap(d,p.mapSource)){
 const desc=(map||d).descriptor,hidden=!map;
 const q=spec({id:"grid-"+id+":"+JSON.stringify([p.mapSource,fieldKey(map?.arrays||d.arrays)]),revision:1},desc,{...p,mapUnavailable:hidden,showMap:!hidden&&p.showMap,contours:!hidden&&p.contours,showMapBar:!hidden&&p.showMapBar,annotations:record?.annotations,marks:record?.marks});
 return [q,map||d];
}
function saveActive(){if(active)Object.assign(active,{settings:{...settings},data,sourceId,raw,sourceName});}
function info(){if(!active?.data)return;const d=active.data.descriptor,m=getMap(active.data,active.settings.mapSource)?.descriptor,s=m?.statistics;refs.sourceInfo.textContent=active.sourceName+" · "+d.dimensions.join(" × ")+" · "+(m?m.quantity+" ("+m.unit+") · "+s.validCount+" valid / "+s.invalidCount+" masked":active.settings.mapSource==="none"?"No map":"Map data unavailable");}
function refreshList(){refs.activePlot.replaceChildren(...plots.map((p,i)=>option(String(p.id),String(i+1)+": "+p.sourceName)));refs.activePlot.value=String(active?.id);refs.plotList.replaceChildren(...plots.map((p,i)=>{const row=document.createElement("div");row.className="plotRow";const b=document.createElement("button");b.textContent=(p===active?"● ":"○ ")+(i+1)+": "+p.sourceName;b.onclick=()=>selectPlot(p);row.append(b);return row;}));info();}
function annotationControls(){active.renderer.setSelectedAnnotation(active.annotationIndex);refs.annotationTarget.replaceChildren(...active.annotations.map((a,i)=>option(String(i),String(i+1)+": "+(a.text||"(empty)"))));refs.annotationTarget.value=String(active.annotationIndex);refs.markList.textContent=active.marks.length?active.marks.map((m,i)=>(i+1)+": "+m.label).join(" · "):"No marks.";}
function selectPlot(p){if(!p||p===active)return;saveActive();active?.renderer.setSelectedAnnotation(-1);active=p;renderer=p.renderer;plot=p.node;settings={...p.settings,...annotationValues(p.annotations[p.annotationIndex])};data=p.data;sourceId=p.sourceId;raw=p.raw;sourceName=p.sourceName;for(const q of plots)q.node.classList.toggle("active",q===p);writeControls();refreshList();annotationControls();writePlacement();syncDataset();}
// Place explicit cells first, then fill vacant cells in plot order.
function computeLayout(records=plots){
 const explicit=records.some(p=>p.row||p.col),cols=Math.max(1,explicit||Number(refs.multiRows.value)?Number(refs.multiCols.value):Math.min(records.length,Number(refs.multiCols.value)));
 const requested=Number(refs.multiRows.value),gapX=Number(refs.multiGap.value),gapY=Number(refs.multiVGap.value);
 if(!Number.isInteger(cols)||cols>4||!Number.isInteger(requested)||requested<0||requested>8||![gapX,gapY].every(v=>Number.isInteger(v)&&v>=0&&v<=48))throw Error("Invalid figure layout");
 const positions=new Map(),occupied=new Set();
 for(const p of records){if(!p.row||!p.col)continue;if(!Number.isInteger(p.row)||!Number.isInteger(p.col)||p.row<1||p.row>8||p.col<1||p.col>cols||requested&&p.row>requested)throw Error("Specify valid row and column together");
  const k=(p.row-1)*cols+p.col-1;if(occupied.has(k))throw Error("Plot positions overlap");occupied.add(k);positions.set(p,{row:p.row-1,col:p.col-1});}
 for(const p of records){if(positions.has(p))continue;if(!Number.isInteger(p.row)||p.row<0||p.row>(requested||8)||!Number.isInteger(p.col)||p.col<0||p.col>cols)throw Error("Invalid row or column");
  let i=0;while(i<cols*(requested||8)&&(occupied.has(i)||p.row&&Math.floor(i/cols)!==p.row-1||p.col&&i%cols!==p.col-1))i++;
  if(i>=cols*(requested||8))throw Error("Not enough cells");occupied.add(i);positions.set(p,{row:Math.floor(i/cols),col:i%cols});}
 return {cols,rows:requested||Math.max(1,...[...positions.values()].map(p=>p.row+1)),gapX,gapY,positions};
}
function writePlacement(){if(active){refs.plotRow.value=active.row||0;refs.plotCol.value=active.col||0;}}
function layoutGrid(){
 const {cols,rows,gapX,gapY,positions}=computeLayout(),width=Number(refs.figureWidth.value),height=Number(refs.figureHeight.value);
 if(!Number.isInteger(width)||width<0||width>4000||width>0&&width<320||!Number.isInteger(height)||height<350||height>4000)throw Error("Invalid figure size");
 plotGrid.classList.toggle("figureExplicit",width>0);plotGrid.style.setProperty("--figure-width",width+"px");
 plotGrid.style.gridTemplateColumns="repeat("+cols+", minmax(320px,1fr))";plotGrid.style.columnGap=gapX+"px";plotGrid.style.rowGap=gapY+"px";
 plotGrid.style.gridTemplateRows="repeat("+rows+", minmax(350px,1fr))";plotGrid.style.height=Math.max(height,rows*350+gapY*(rows-1))+"px";
 for(const [p,q] of positions){p.node.style.gridColumn=String(q.col+1);p.node.style.gridRow=String(q.row+1);p.renderer?.schedule();}
 resizeHandle.hidden=!refs.figureResize.checked;if(resizeHandle.parentNode!==plotGrid)plotGrid.append(resizeHandle);
}
function layoutState(){return {cols:Number(refs.multiCols.value),rows:Number(refs.multiRows.value),gap:Number(refs.multiGap.value),gapY:Number(refs.multiVGap.value),figureWidth:Number(refs.figureWidth.value),figureHeight:Number(refs.figureHeight.value),figureLock:refs.figureLock.checked,figureResize:refs.figureResize.checked,shareX:refs.multiShareX.checked,shareY:refs.multiShareY.checked,shareColor:refs.multiShareColor.checked};}
function applyLayout(q){
 for(const [id,v] of Object.entries({multiCols:q.cols,multiRows:q.rows,multiGap:q.gap,multiVGap:q.gapY,figureWidth:q.figureWidth,figureHeight:q.figureHeight}))refs[id].value=v;
 for(const [id,v] of Object.entries({multiShareX:q.shareX,multiShareY:q.shareY,multiShareColor:q.shareColor,figureLock:q.figureLock,figureResize:q.figureResize}))refs[id].checked=!!v;
}
let lastLayout;
function updateLayout(){try{layoutGrid();renderAll();lastLayout=layoutState();}catch(e){if(lastLayout)applyLayout(lastLayout);layoutGrid();fail(e);}}
const resizeHandle=document.createElement("div");resizeHandle.className="figure-resize-handle";resizeHandle.title="Drag to resize figure";resizeHandle.hidden=true;
let figureDrag=null;
resizeHandle.addEventListener("pointerdown",e=>{e.stopPropagation();resizeHandle.setPointerCapture(e.pointerId);figureDrag={x:e.clientX,y:e.clientY,w:plotGrid.clientWidth,h:plotGrid.clientHeight};});
resizeHandle.addEventListener("pointermove",e=>{if(!figureDrag)return;const f=figureDrag,w=Math.round(Math.max(320,Math.min(4000,f.w+e.clientX-f.x))),h=refs.figureLock.checked?Math.round(w*f.h/f.w):Math.round(f.h+e.clientY-f.y);refs.figureWidth.value=w;refs.figureHeight.value=Math.max(350,Math.min(4000,h));updateLayout();});
for(const event of ["pointerup","pointercancel","lostpointercapture"])resizeHandle.addEventListener(event,()=>{figureDrag=null;});

function addPlot(copy=false){
 if(linkedMode&&plots.length)throw Error("Linked mode owns one live plot; open a standalone 2Dmap for additional files");
 if(plots.length>=8){say("Maximum eight plots");return;}
 saveActive();const from=active,node=document.createElement("div");node.className="plotCell";node.tabIndex=0;plotGrid.append(node);
 const p={id:++nextPlotId,row:0,col:0,node,renderer:new SpatialPlot2DBackend(node),settings:copy&&from?{...from.settings}:withLabels({...base,plotAspect:1,exportHeight:base.exportWidth},prepareGrid(demoGrid())),data:copy&&from?from.data:prepareGrid(demoGrid()),sourceId:++globalSourceId,raw:copy&&from?from.raw:null,sourceName:copy&&from?from.sourceName:"Synthetic demo",annotations:copy&&from?structuredClone(from.annotations):[newAnnotation()],annotationIndex:0,marks:copy&&from?structuredClone(from.marks):[]};
 try{computeLayout([...plots,p]);}catch(e){p.renderer.dispose();node.remove();throw e;}plots.push(p);bindPlot(p);selectPlot(p);layoutGrid();lastLayout=layoutState();
 try{renderAll();}catch(e){refs.multiShareX.checked=refs.multiShareY.checked=refs.multiShareColor.checked=false;renderAll();say("Shared settings disabled: "+e.message);return;}say("Loaded "+p.sourceName);
}
function deletePlot(){if(plots.length===1){say("Keep at least one plot");return;}const gone=active,index=plots.indexOf(gone);gone.renderer.dispose();gone.node.remove();plots.splice(index,1);active=null;selectPlot(plots[Math.min(index,plots.length-1)]);layoutGrid();renderAll();}
function sharedSpecs(){
 const sx=refs.multiShareX.checked,sy=refs.multiShareY.checked,sc=refs.multiShareColor.checked,all=plots.filter(p=>p.data);
 const first=all[0]?.data.descriptor,maps=all.map(p=>getMap(p.data,p.settings.mapSource));
 const colored=all.map((p,i)=>({p,d:maps[i]?.descriptor})).filter(x=>x.d),firstColor=colored[0];
 if(!first)return [];
 if((sx||sy)&&all.some(p=>p.data.descriptor.coordinates.unit!==first.coordinates.unit))throw Error("Shared axes require matching coordinate units");
 if(sc&&firstColor&&colored.some(({p,d})=>d.unit!==firstColor.d.unit||d.quantity!==firstColor.d.quantity||p.settings.normalization!==firstColor.p.settings.normalization))throw Error("Shared color range requires matching quantity, unit and normalization");
 const geos=all.map(p=>axisGeometry(p.data.descriptor)),bounds=all.map((p,i)=>resolveAxisBounds(geos[i],p.settings));
 const union=[0,1,2,3].map(j=>{
  const k=j<2?"x":"y",share=j<2?sx:sy;if(!share)return 0;
  const f=all[0].settings;
  if(all.some(p=>p.settings[k+"Scale"]!==f[k+"Scale"]||f[k+"Scale"]==="log"&&p.settings[k+"LogBase"]!==f[k+"LogBase"]))throw Error("Shared "+k.toUpperCase()+" axis requires matching scale and log base");
  const values=all.map((p,i)=>resolveAxisBounds(geos[i],p.settings,k)[j]);
  return j%2?Math.max(...values):Math.min(...values);
 });
 const valid=colored.filter(({d})=>d.statistics.validCount),lo=valid.length?Math.min(...valid.map(({d})=>d.statistics.min)):0,hi=valid.length?Math.max(...valid.map(({d})=>d.statistics.max)):1;
 return all.map((p,i)=>{let q={...p.settings};
  if(sx||sy){const b=bounds[i];Object.assign(q,{axisRange:"fixed",xMin:sx?union[0]:b[0],xMax:sx?union[1]:b[1],yMin:sy?union[2]:b[2],yMax:sy?union[3]:b[3],aspect:"free",zoom:1,zoomX:1,zoomY:1,x:0,y:0});}
  if(sc&&maps[i]&&firstColor){const f=firstColor.p.settings,delta=lo===hi?Math.max(1e-12,Math.abs(lo)*1e-6):0;Object.assign(q,{rangeMode:"fixed",min:f.normalization==="log"&&lo===hi?lo/1.000001:lo-delta,max:f.normalization==="log"&&lo===hi?hi*1.000001:hi+delta,colormapId:f.colormapId,reverse:f.reverse,bands:f.bands});}
  return [p,...makeSpec(p.data,q,p.sourceId,p,maps[i])];
 });
}
function renderAll(){saveActive();const pairs=sharedSpecs();for(const [p,q,d] of pairs){const w=p.node.clientWidth,h=p.node.clientHeight;if(w>=320&&h>=240)validatePlotLayout(d.descriptor,q,w,h);else if(q.presentation?.xScale==="log"||q.presentation?.yScale==="log")validatePlotLayout(d.descriptor,q,Math.max(640,w),Math.max(480,h));}for(const [p,q,d] of pairs)p.renderer.setSpec(q,d,++revision);return pairs;}
let globalSourceId=0;

function commit(d,p,{newSource=false}={}){
 const checked=checkedSettings(withLabels(p,d)),before={data,settings,sourceId},oldA=active?structuredClone(active.annotations):null;
 const id=newSource?++globalSourceId:sourceId;makeSpec(d,checked,id);
 data=d;settings=checked;sourceId=id;
 if(active){active.annotations[active.annotationIndex]=annotationFromSettings(checked,active.annotations[active.annotationIndex]);}
 try{renderAll();writeControls();annotationControls();}catch(e){({data,settings,sourceId}=before);if(active)active.annotations=oldA;saveActive();throw e;}
 liveStyleSink?.();
}
function resetScaleView(candidate){
 const q={...candidate},changed=["x","y"].filter(k=>q[k+"Scale"]!==settings[k+"Scale"]||q[k+"LogBase"]!==settings[k+"LogBase"]);
 if(changed.length){q.zoom=1;for(const k of ["x","y"]){const z="zoom"+k.toUpperCase();q[z]=changed.includes(k)?1:Math.max(.2,Math.min(20,settings.zoom*settings[z]));if(changed.includes(k))q[k]=0;}}
 return {q,changed};
}
function change(p){try{if(p.theme==="dark")p={...p,figureBackground:"#222222",plotBackground:"#333333",axisColor:"#eeeeee"};else if(p.theme==="light")p={...p,figureBackground:"#ffffff",plotBackground:"#ffffff",axisColor:"#172033"};const {q,changed}=resetScaleView({...settings,...p});const m=p.mapSource===undefined?null:getMap(data,q.mapSource);if(m&&q.normalization==="log"&&!(m.descriptor.statistics.min>0)){q.normalization="linear";if(q.rangeMode==="fixed")q.rangeMode="auto";}commit(data,q);if(m&&settings.normalization==="linear"&&p.mapSource!==undefined)say("Map: "+m.descriptor.quantity);if(changed.length){delete active.rectangleRestore;say("Axis scale updated"+(q.xScale==="log"||q.yScale==="log"?" · Positive coordinate domain":""));}return true;}catch(e){writeControls();fail(e);return false;}}
function install(d,name){
 const wasLog=settings.normalization==="log",chosen=settings.mapSource,preferred=getMap(d,chosen);
 const mapSource=preferred||chosen==="none"?chosen:"original",next=preferred||d;
 const resetLog=wasLog&&mapSource!=="none"&&!(next.descriptor.statistics.min>0);
 commit(d,{...withLabels(settings,d,data),mapSource,zoom:1,zoomX:1,zoomY:1,x:0,y:0,...(resetLog?{normalization:"linear"}:{})},{newSource:true});
 delete active.rectangleRestore;sourceName=name;saveActive();refreshList();
 say("Loaded "+name+(chosen!==mapSource?" · Map reset to Original":"")+(resetLog?" · Log color reset to linear for nonpositive data":""));
}
function opts(){return {format:refs.inputFormat.value,stride:Number(refs.glyphStride.value),column:Number(refs.valueColumn.value),quantity:refs.quantity.value.trim()||"Value",unit:refs.unit.value.trim()||"unknown",coordUnit:refs.coordUnit.value.trim()||"unknown",x0:Number(refs.x0.value),y0:Number(refs.y0.value),dx:Number(refs.dx.value),dy:Number(refs.dy.value)};}
// Dataset records own immutable prepared grids. Plot settings remain independent.
const datasets=[];let datasetId=0,playTimer=null,playOwner=null,frameExport=false;
function syncDataset(){
 const selected=datasets.findIndex(d=>d.data===data);
 refs.dataset.replaceChildren(option("","(current plot / no dataset)"),...datasets.map((d,i)=>option(String(d.id),(i+1)+": "+d.name)));
 refs.dataset.value=selected>=0?String(datasets[selected].id):"";
 refs.animFrame.max=Math.max(0,datasets.length-1);refs.animFrame.value=Math.max(0,selected);
 refs.animStatus.textContent=(selected<0?0:selected+1)+" / "+datasets.length;
 refs.datasetInfo.textContent=datasets.length+" loaded datasets";
}
function addDataset(d,name,source=null){
 if(datasets.length>=64||datasets.reduce((n,q)=>n+q.data.arrays.values.length,0)+d.arrays.values.length>4194304||datasets.reduce((n,q)=>n+(q.raw?.text.length||0),0)+(source?.text.length||0)>134217728)throw Error("Dataset limit: 64 fields / 4,194,304 nodes / 128 Mi characters");
 const q={id:++datasetId,data:d,name,raw:source};datasets.push(q);syncDataset();return q;
}
function activateDataset(q,keepView=false){
 if(!q)return;
 if(keepView){
  const a=data.descriptor,b=q.data.descriptor;
  if(a.coordinates.unit!==b.coordinates.unit)throw Error("Animation requires matching coordinate units");
  commit(q.data,withLabels(settings,q.data,data),{newSource:true});sourceName=q.name;saveActive();refreshList();
 }else install(q.data,q.name);
 raw=q.raw;saveActive();syncDataset();say("Loaded "+q.name);
}
async function openFiles(files){
 if(linkedMode){say("Open standalone 2Dmap to load independent files");return;}
 if(!files.length||frameExport)return;stopPlayback();const g=++loadGeneration,target=active,options=opts(),added=[],errors=[];
 for(const f of files){
  try{if(f.size>64*1024*1024)throw Error("Input exceeds 64 MiB");const text=await f.text();if(g!==loadGeneration||target!==active)return;
   const d=parseGrid(text,f.name,options);added.push(addDataset(d,f.name,{text,name:f.name}));
  }catch(e){errors.push(f.name+": "+e.message);}
 }
 if(g!==loadGeneration||target!==active)return;
 try{if(added.length)activateDataset(added[0]);if(errors.length)say("Loaded "+added.length+" dataset(s); "+errors.join("; "));}catch(e){fail(e);}
}
function newField(){
 if(linkedMode)throw Error("Open standalone 2Dmap to generate a field");
 const q=opts(),bounds=["exprXMin","exprXMax","exprYMin","exprYMax"].map(k=>Number(refs[k].value)),dims=["exprNX","exprNY"].map(k=>Number(refs[k].value));
 const d=expressionGrid(refs.fieldExpression.value,bounds,dims,q.quantity==="Value"?"Expression":q.quantity,q.unit,q.coordUnit);
 activateDataset(addDataset(d,"Expression: "+refs.fieldExpression.value));
}
function transformField(){
 if(linkedMode)throw Error("Open standalone 2Dmap to transform a field");
 if(!data)throw Error("Load a scalar field first");
 const quantity=refs.transformQuantity.value.trim(),unit=refs.transformUnit.value.trim();
 if(!quantity||!unit)throw Error("Specify derived quantity and unit (unknown if unknown)");
 const d=transformScalarGrid(data,refs.transformExpression.value,quantity,unit);
 activateDataset(addDataset(d,"Derived: "+sourceName));
}
function frame(index,keepView=true){
 if(!datasets.length)return;const i=Math.max(0,Math.min(datasets.length-1,index));activateDataset(datasets[i],keepView);
}
function stopPlayback(){if(playTimer!==null)clearInterval(playTimer);playTimer=null;playOwner=null;refs.animPlay.textContent="Play";}
function nextFrame(delta=1){
 if(!datasets.length)return;const i=datasets.findIndex(q=>q.data===data),n=i+delta;
 if(n<0||n>=datasets.length){if(!refs.animLoop.checked){stopPlayback();return;}frame((n+datasets.length)%datasets.length);}else frame(n);
}
function safeAction(fn){return ()=>{try{fn();}catch(e){stopPlayback();fail(e);}};}
refs.dataset.onchange=safeAction(()=>{stopPlayback();activateDataset(datasets.find(q=>q.id===Number(refs.dataset.value)));});
refs.removeDataset.onclick=safeAction(()=>{stopPlayback();const i=datasets.findIndex(q=>q.id===Number(refs.dataset.value));if(i>=0)datasets.splice(i,1);syncDataset();});
refs.generateField.onclick=safeAction(()=>{stopPlayback();newField();});
refs.transformField.onclick=safeAction(()=>{stopPlayback();transformField();});
refs.animPrev.onclick=safeAction(()=>{stopPlayback();nextFrame(-1);});
refs.animNext.onclick=safeAction(()=>{stopPlayback();nextFrame();});
refs.animFrame.oninput=safeAction(()=>{stopPlayback();frame(Number(refs.animFrame.value),false);});
refs.animPlay.onclick=safeAction(()=>{
 if(playTimer!==null){stopPlayback();return;}if(datasets.length<2)throw Error("Load at least two datasets");
 if(!datasets.some(q=>q.data===data))frame(0,false);
 const fps=Number(refs.animFps.value);if(!Number.isInteger(fps)||fps<1||fps>30)throw Error("FPS must be 1–30");
 playOwner=active;refs.animPlay.textContent="Pause";playTimer=setInterval(()=>{try{if(active!==playOwner||exporting||frameExport){stopPlayback();return;}nextFrame();}catch(e){stopPlayback();fail(e);}},1000/fps);
});
refs.animExport.onclick=async()=>{
 if(frameExport||exporting||!datasets.length)return;stopPlayback();frameExport=true;
 const record=active,original={data,settings:{...settings},sourceName,raw};
 try{for(let i=0;i<datasets.length;i++){if(active!==record)throw Error("Active plot changed");frame(i);if(!await output("png","frame-"+String(i+1).padStart(4,"0")+".png"))throw Error("Frame export interrupted");}say("Exported "+datasets.length+" PNG frames");}
 catch(e){fail(e);}finally{frameExport=false;if(active===record){try{commit(original.data,original.settings,{newSource:true});sourceName=original.sourceName;raw=original.raw;saveActive();refreshList();syncDataset();}catch(e){fail(e);}}}
};
// Deliberately limited gnuplot-like syntax, using the same settings and expression path.
refs.runCommand.onclick=safeAction(()=>{
 stopPlayback();for(const line of refs.commandText.value.split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!s.startsWith("#"))){
  let m=line.match(/^set\s+(xlabel|ylabel|title|cblabel)\s+"([^"]*)"$/i);
  if(m){const k={xlabel:"xLabel",ylabel:"yLabel",title:"title",cblabel:"mapLabel"}[m[1].toLowerCase()];commit(data,{...settings,[k]:m[2]});continue;}
  m=line.match(/^set\s+(xrange|yrange|cbrange)\s+\[\s*([-+.\deE]+)\s*:\s*([-+.\deE]+)\s*\]$/i);
  if(m){const lo=Number(m[2]),hi=Number(m[3]);if(!Number.isFinite(lo)||!Number.isFinite(hi)||hi<=lo)throw Error("Invalid command range");
   const k=m[1].toLowerCase();if(k==="cbrange")commit(data,{...settings,rangeMode:"fixed",min:lo,max:hi});
   else{const b=settings.axisRange==="fixed"?[settings.xMin,settings.xMax,settings.yMin,settings.yMax]:gridGeometry(data.descriptor).bounds;commit(data,{...settings,axisRange:"fixed",xMin:k==="xrange"?lo:b[0],xMax:k==="xrange"?hi:b[1],yMin:k==="yrange"?lo:b[2],yMax:k==="yrange"?hi:b[3],zoom:1,zoomX:1,zoomY:1,x:0,y:0});}continue;}
  m=line.match(/^plot\s+(.+)$/i);if(m){refs.fieldExpression.value=m[1];newField();continue;}
  if(/^reset\s+view$/i.test(line)){fit();continue;}
  throw Error("Unsupported command: "+line);
 }
});
const styleExcluded=new Set("mapSource xMin xMax yMin yMax axisRange min max rangeMode normalization glyphRange glyphMin glyphMax x y zoom zoomX zoomY title panelLabel annotation annotationX annotationY annotationSize annotationShow annotationFont annotationColor annotationRotation annotationScaleX annotationScaleY annotationFrame exportWidth exportHeight pdfWidthMM".split(" "));
function styleOnly(s){return Object.fromEntries(Object.entries(s).filter(([k])=>Object.hasOwn(base,k)&&!styleExcluded.has(k)));}
refs.saveStyle.onclick=()=>download(new Blob([JSON.stringify({schema:"PQViewer_2Dmap-style",version:1,style:styleOnly(settings)},null,2)],{type:"application/json"}),"2dmap-style.json");
refs.loadStyle.onclick=()=>refs.styleFile.click();
refs.styleFile.onchange=async()=>{try{const f=refs.styleFile.files[0];if(!f)return;if(f.size>262144)throw Error("Style too large");const j=JSON.parse(await f.text());if(j.schema!=="PQViewer_2Dmap-style"||j.version!==1||!j.style||Array.isArray(j.style)||typeof j.style!=="object")throw Error("Invalid style");const {q,changed}=resetScaleView({...settings,...styleOnly(checkedSettings(migrateContourStyle({...j.style,glyphBarSide:j.style.glyphBarSide??j.style.barSide??base.glyphBarSide})))});commit(data,q);if(changed.length)delete active.rectangleRestore;say("Style restored");}catch(e){fail(e);}finally{refs.styleFile.value="";}};

function demoData(kind){
 if(kind===0)return prepareGrid(demoGrid());
 const rows=[];for(let j=0;j<41;j++)for(let i=0;i<41;i++){const x=(i-20)/5,y=(j-20)/5,r=x*x+y*y;
 const v=kind===1?[Math.cos(x)*Math.sin(y)*Math.exp(-r/20)]:kind===2?[-y*Math.exp(-r/16),x*Math.exp(-r/16)]:[Math.cos(x),.5*Math.sin(x+y),Math.sin(y)];
 rows.push([x,y,...v].join(" "));}
 return parseGrid(rows.join("\n"),"demo.dat",{format:kind===2?"vector":kind===3?"tensor":"auto",stride:5,column:3,quantity:kind===2?"Synthetic vector":kind===3?"Synthetic tensor":"Synthetic contour",unit:"a.u.",coordUnit:"Å"});
}
function demo(kind){
 if(linkedMode)return;
 stopPlayback();++loadGeneration;
 try{
  const kinds=kind===4?[0,1,2,3]:[kind],names=["Scalar field","Contour","Vector field","Tensor field"],prepared=kinds.map(k=>({data:demoData(k),settings:{...base,plotAspect:1,exportHeight:base.exportWidth,showMap:k!==1,contours:k<2,zeroContour:k===1,showGlyphs:k>=2,title:names[k]}}));
  // Replace the active plot only, except the explicit multiplot demonstration.
  if(kind===4){refs.multiRows.value="0";if(plots.length>5)throw Error("Multiplot demo requires room for three additional plots (maximum eight)");refs.multiShareX.checked=refs.multiShareY.checked=refs.multiShareColor.checked=false;refs.multiCols.value="2";}
  for(let i=0;i<prepared.length;i++){
   if(i)addPlot();
   const k=kinds[i],p=prepared[i];commit(p.data,withLabels(p.settings,p.data),{newSource:true});sourceName="Demo: "+names[k];raw=null;saveActive();refreshList();
  }
  layoutGrid();syncDataset();lastLayout=layoutState();say("Loaded "+(kind===4?"Demo: Multiplot":sourceName));
 }catch(e){fail(e);}
}
file.addEventListener("change",()=>{openFiles([...file.files]);file.value="";});
$("openFile").onclick=()=>file.click();
const demoMenu=$("demoMenu"),demoButton=$("demo");
function showDemoMenu(open){demoMenu.hidden=!open;demoButton.setAttribute("aria-expanded",String(open));}
demoButton.onclick=()=>showDemoMenu(demoMenu.hidden);
demoMenu.addEventListener("click",e=>{const b=e.target.closest("[data-demo]");if(b){showDemoMenu(false);demo(Number(b.dataset.demo));}});
document.addEventListener("click",e=>{if(!e.target.closest(".demoPicker"))showDemoMenu(false);});
const drop=$("drop");for(const type of ["dragover","dragenter"])drop.addEventListener(type,e=>{e.preventDefault();drop.classList.add("drag");});
drop.addEventListener("dragleave",()=>drop.classList.remove("drag"));
drop.addEventListener("drop",e=>{e.preventDefault();drop.classList.remove("drag");openFiles([...e.dataTransfer.files]);});
refs.reloadData.onclick=()=>{try{stopPlayback();if(!raw)throw Error("Load a data file first");activateDataset(addDataset(parseGrid(raw.text,raw.name,opts()),raw.name+" (reparsed)",raw));}catch(e){fail(e);}};
for(const e of controls){const apply=()=>change({[e.dataset.setting]:e.type==="checkbox"?e.checked:(e.type==="number"||e.type==="range")?Number(e.value):e.value});e.addEventListener("change",apply);if(e.type==="range"||e.type==="color")e.addEventListener("input",apply);}
function fold(node,head,cls,toggleCls){const b=document.createElement("button");b.type="button";b.className=toggleCls;head.prepend(b);const set=closed=>{node.classList.toggle(cls,closed);b.textContent=closed?"+":"−";b.setAttribute("aria-expanded",String(!closed));};b.setAttribute("aria-label","Toggle "+head.textContent);set(false);head.addEventListener("click",e=>{if(e.target.closest(".helpBtn"))return;set(!node.classList.contains(cls));});return set;}
const folds=[...panel.querySelectorAll(".grp")].map(g=>fold(g,g.querySelector(":scope > h4"),"grpCollapsed","grpToggle"));
const subfolds=[...panel.querySelectorAll(".subgrp")].map(g=>fold(g,g.querySelector(":scope > .subTitle"),"subCollapsed","subToggle"));
refs.collapseAll.onclick=e=>{e.preventDefault();e.stopPropagation();folds.forEach(f=>f(true));subfolds.forEach(f=>f(true));};
refs.panelPos.onclick=e=>e.stopPropagation();
refs.panelPos.onchange=()=>{main.classList.toggle("mainBottom",refs.panelPos.value==="bottom");renderer?.schedule();};
function updatePanel(){measurePanelHeader();main.classList.toggle("panelCollapsed",!panel.open);const b=$("controlToggle");b.classList.toggle("active",panel.open||!!popup);b.setAttribute("aria-expanded",String(panel.open||!!popup));for(const p of plots)p.renderer.schedule();}
panel.addEventListener("toggle",updatePanel);
const groups=[...panel.querySelectorAll(".grp")],subs=[...panel.querySelectorAll(".subgrp")];
const expert=new Set("multiShareX multiShareY multiShareColor x0 y0 dx dy normalization manualLevels marginLeft marginRight marginTop marginBottom glyphRange glyphMin glyphMax pdfWidthMM".split(" "));
const basic=new Set("xScale yScale logAxisInfo dataset animPlay animPrev animNext animFrame animStatus zoomMode dragMode crosshair plotList sourceInfo addPlot dupPlot delPlot activePlot title titleShow panelLabel panelLabelShow inputFormat showMap mapSource glyphLengthMode glyphColorMode glyphMagnitudeSource colormapId paletteSample reverse rangeMode min max contours count contourColor contourDash width showAxes xLabel yLabel xLabelShow yLabelShow xTickShow yTickShow aspect showMapBar mapLabel barSide barDX barDY glyphBarSide barWidth barFormat barDigits barLabelShow xTickDirection yTickDirection axisFont axisSize tickSize mathScale showGlyphs showAtoms zoomIn zoomOut fit cursor annotationTarget addAnnotation removeAnnotation annotation annotationShow annotationX annotationY annotationRotation annotationSize".split(" "));
const detailItems=[];
for(const g of groups)for(const item of g.querySelectorAll(".grid > *, .subgrp > *")){
 if(item.matches(".subgrp,.subTitle"))continue;
 const control=item.matches("input,select,button")?item:item.querySelector("input,select,button");
 const key=control?.dataset.setting||control?.id||item.id;
 const level=expert.has(key)?2:basic.has(key)||item.classList.contains("stylePicker")?0:1;
 detailItems.push({item,level,key:key||""});
}
let detail=0;
function search(){
 const q=refs.controlSearchInput.value.trim().toLowerCase();
 for(const {item,level,key} of detailItems){const match=!q||(item.textContent+" "+key+" "+item.closest(".grp").querySelector("h4").textContent).toLowerCase().includes(q);item.classList.toggle("detailHidden",!q&&level>detail);item.classList.toggle("searchHidden",!match);}
 for(const sub of subs){const visible=detailItems.some(x=>sub.contains(x.item)&&!x.item.matches(".detailHidden,.searchHidden"));sub.classList.toggle("detailHidden",!visible);if(q&&visible)subfolds[subs.indexOf(sub)](false);}
 groups.forEach((g,i)=>{const visible=detailItems.some(x=>g.contains(x.item)&&!x.item.matches(".detailHidden,.searchHidden"));g.classList.toggle("detailHidden",!visible);if(q&&visible)folds[i](false);});
 refs.controlSearchStatus.textContent=q?groups.filter(g=>!g.classList.contains("detailHidden")).length+" matching panels (all detail levels)":"Type to filter controls. Ctrl+/ focuses this box.";
}
for(const b of panel.querySelectorAll("[data-pqv-detail]"))b.onclick=()=>{detail=["basic","advanced","expert"].indexOf(b.dataset.pqvDetail);for(const q of panel.querySelectorAll("[data-pqv-detail]"))q.setAttribute("aria-pressed",String(q===b));search();};
function setSearchOpen(open){refs.controlSearchBox.hidden=!open;refs.controlSearchToggle.setAttribute("aria-expanded",String(open));if(open)refs.controlSearchInput.focus();else{refs.controlSearchInput.value="";search();}}
refs.controlSearchToggle.onclick=e=>{e.preventDefault();e.stopPropagation();setSearchOpen(refs.controlSearchBox.hidden);};
refs.controlSearchInput.oninput=search;refs.controlSearchClear.onclick=()=>{refs.controlSearchInput.value="";search();refs.controlSearchInput.focus();};
function searchShortcut(e){if((e.ctrlKey||e.metaKey)&&e.key==="/"){e.preventDefault();panel.open=true;setSearchOpen(true);}}
document.addEventListener("keydown",searchShortcut);panel.addEventListener("keydown",e=>{if(panel.ownerDocument!==document)searchShortcut(e);});
search();
function shortcuts(){alert("Wheel: zoom • Shift+wheel: pan\nDrag: pan or rectangle (Drag mode)\nRight drag: pan • double-click / R: fit\nZ: xy zoom, X/Y: axis zoom, O: off\nC: crosshair, M: clear marks, P: PNG\nCtrl+/: search controls\n?: shortcuts\nText boxes: drag / rotate / resize handles");}
$("shortcuts").onclick=shortcuts;
const guideSteps=[
 ["Data","Open or drop regular XYZ/Matrix/Field2D data. Multiple files appear in Datasets. Check the physical quantity and units."],
 ["Color Map","Choose the palette, normalization and range. For a series comparison use fixed ranges or shared colors."],
 ["Graph Details","Adjust figure geometry, label text, TeX, ticks and independent colorbars. Use Expert or the search box for detailed controls."],
 ["Text box","Add annotations and drag the text or its rotation/resize handles. Selection handles are not exported."],
 ["Plot Manager","Arrange up to eight panels; zero row/column means automatic placement. Set independent horizontal/vertical gaps."],
 ["Animation / Playback","Switch or play loaded datasets in order; use matching coordinate units and fixed color range when comparing frames."],
 ["Export","Export PNG or hybrid PDF. Save config to reuse plot settings, and Save style for style-only reuse."]
];
let guideIndex=0;
function showGuide(index){
 guideIndex=Math.max(0,Math.min(guideSteps.length-1,index));const [heading,body]=guideSteps[guideIndex];
 $("guideTitle").textContent=(guideIndex+1)+"/"+guideSteps.length+" — "+heading;$("guideBody").textContent=body;
 $("guidePrev").disabled=guideIndex===0;$("guideNext").textContent=guideIndex===guideSteps.length-1?"Done":"Next";
}
$("guide").onclick=()=>{showGuide(0);$("guideDialog").showModal();};
$("guidePrev").onclick=()=>showGuide(guideIndex-1);
$("guideNext").onclick=()=>{if(guideIndex===guideSteps.length-1)$("guideDialog").close();else showGuide(guideIndex+1);};
$("guideClose").onclick=()=>$("guideDialog").close();

function viewerShortcut(e){if(e.ctrlKey||e.metaKey||e.altKey||e.target?.closest?.("input,select,textarea,button,[contenteditable]"))return;
 const key=e.key.toLowerCase();if(!active)return;
 if(key==="r")fit();else if(["x","y","z","o"].includes(key))change({zoomMode:{x:"x",y:"y",z:"xy",o:"off"}[key]});
 else if(key==="c")change({crosshair:!settings.crosshair});else if(key==="m")refs.clearMarks.click();else if(key==="p")$("png").click();else if(key==="?")shortcuts();else return;e.preventDefault();
}
document.addEventListener("keydown",viewerShortcut);panel.addEventListener("keydown",e=>{if(panel.ownerDocument!==document)viewerShortcut(e);});
for(const g of groups){const h=g.querySelector("h4"),b=document.createElement("button");b.type="button";b.className="helpBtn";b.textContent="?";b.title="Help: "+h.textContent;b.onclick=e=>{e.stopPropagation();alert(h.textContent.replace(/[+−?]/g,"").trim()+"\n"+[...g.querySelectorAll(".small")].map(t=>t.textContent).join("\n")+"\nUse the magnifier to find settings at any detail level.");};h.append(b);}
function restorePanel(){if(!popup)return;const peer=popup;popup=null;clearInterval(popupTimer);popupTimer=null;main.append(panel);applyUIStyle();main.classList.remove("detached");panel.open=true;renderer?.schedule();try{if(!peer.closed)peer.close();}catch{}updatePanel();}
function openPanel(){
 if(popup){try{if(!popup.closed){popup.focus();return;}}catch{}restorePanel();}
 const url=new URL("./panel-control.html",location.href);url.hash=Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16).padStart(8,"0")).join("");
 const peer=window.open(url.href,"_blank","popup,width=520,height=800");if(!peer){say("Popup blocked; use the embedded Control Panel.");return;}
 popup=peer;updatePanel();
 const attach=()=>{if(popup!==peer)return;try{if(peer.closed){restorePanel();return;}if(peer.location.origin!==url.origin||peer.location.pathname!==url.pathname||peer.location.hash!==url.hash){if(peer.location.href!=="about:blank")restorePanel();return;}const target=peer.document.getElementById("main");if(!target)return;if(panel.ownerDocument!==peer.document){target.append(panel);applyUIStyle();panel.open=true;main.classList.add("detached");updatePanel();peer.addEventListener("pagehide",restorePanel,{once:true});renderer?.schedule();}}catch{restorePanel();}};
 popupTimer=setInterval(attach,180);attach();
}
$("controlToggle").onclick=e=>{if(e.ctrlKey||e.metaKey){openPanel();return;}if(popup){restorePanel();return;}panel.open=!panel.open;updatePanel();};
panel.querySelector("summary").addEventListener("click",e=>{if(e.ctrlKey||e.metaKey){e.preventDefault();openPanel();}});
window.addEventListener("pagehide",restorePanel);
function fit(){if(!active)return;const old=active.rectangleRestore;delete active.rectangleRestore;change(old??{zoom:1,zoomX:1,zoomY:1,x:0,y:0});}
$("resetView").onclick=refs.fit.onclick=fit;
function zoom(f){if(refs.multiShareX.checked||refs.multiShareY.checked){say("Disable shared axes to pan or zoom.");return;}const mode=settings.zoomMode,clamp=v=>Math.max(.2,Math.min(20,v));if(mode==="off")return;
 change({zoom:1,zoomX:clamp(settings.zoom*settings.zoomX*(mode==="y"?1:f)),zoomY:clamp(settings.zoom*settings.zoomY*(mode==="x"?1:f))});
}
refs.zoomIn.onclick=()=>zoom(1.25);refs.zoomOut.onclick=()=>zoom(.8);
function bindPlot(record){
 const node=record.node,pointers=new Map();let gesture=null,dragged=false;
 const cross=document.createElement("div"),selection=document.createElement("div");cross.className="plot-crosshair";selection.className="zoom-rectangle";node.append(cross,selection);
 node.addEventListener("contextmenu",e=>e.preventDefault());node.addEventListener("dblclick",e=>{if(!e.target.closest?.("[data-annotation]")){selectPlot(record);fit();}});
 node.addEventListener("pointerleave",()=>{cross.style.display="none";});
 node.addEventListener("wheel",e=>{e.preventDefault();selectPlot(record);if(e.shiftKey&&renderer.L&&!refs.multiShareX.checked&&!refs.multiShareY.checked){const r=renderer.L.rect,a=renderer.L.axisInverse(r.x,r.y),b=renderer.L.axisInverse(r.x+e.deltaY*.5,r.y+e.deltaX*.5);change({x:settings.x+b[0]-a[0],y:settings.y+b[1]-a[1]});}else zoom(Math.exp(-e.deltaY*.001));},{passive:false});
 function begin(){const pts=[...pointers.values()];gesture=pts.length===1?{kind:1,point:pts[0],x:settings.x,y:settings.y,L:renderer.L}:pts.length===2?{kind:2,d:Math.hypot(pts[0][0]-pts[1][0],pts[0][1]-pts[1][1]),zoom:Math.sqrt(settings.zoomX*settings.zoomY)*settings.zoom}:null;}
 node.addEventListener("pointerdown",e=>{
  if(gesture?.kind==="annotation")return;
  selectPlot(record);node.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);dragged=false;
  const hit=e.target.closest?.("[data-annotation]");
  if(hit&&renderer.L&&pointers.size===1){
   const i=Number(hit.dataset.annotation);chooseAnnotation(i);
   const a=active.annotations[i],r=node.getBoundingClientRect(),box=renderer.L.rect,x=r.left+box.x+a.x*box.w,y=r.top+box.y+a.y*box.h;
   gesture={kind:"annotation",action:hit.dataset.annotationAction,a:{...a},box,x,y,start:[e.clientX,e.clientY],angle:Math.atan2(e.clientY-y,e.clientX-x)};
   e.preventDefault();return;
  }
  begin();
  if(gesture?.kind===1&&settings.dragMode==="rectangle"&&settings.zoomMode!=="off"&&e.button!==2&&renderer.L&&!refs.multiShareX.checked&&!refs.multiShareY.checked){gesture.kind="rectangle";gesture.start=[e.clientX,e.clientY];}
 });
 node.addEventListener("pointermove",e=>{
  if(active!==record)return;const r=node.getBoundingClientRect(),p=renderer.pick(e.clientX-r.left,e.clientY-r.top);refs.cursor.textContent=p?"x = "+p.u.toPrecision(5)+" · y = "+p.v.toPrecision(5)+(getMap(data,settings.mapSource)?" · value = "+(Number.isFinite(p.value)?p.value.toPrecision(6):"masked"):""):"Cursor: outside plot";
  if(settings.crosshair&&p&&renderer.L){const b=renderer.L.rect,cx=e.clientX-r.left,cy=e.clientY-r.top;Object.assign(cross.style,{display:"block",left:b.x+"px",top:b.y+"px",width:b.w+"px",height:b.h+"px",border:0,background:"linear-gradient(90deg,transparent "+(cx-b.x-0.5)+"px,var(--pqv-accent) "+(cx-b.x-0.5)+"px,var(--pqv-accent) "+(cx-b.x+0.5)+"px,transparent "+(cx-b.x+0.5)+"px),linear-gradient(transparent "+(cy-b.y-0.5)+"px,var(--pqv-accent) "+(cy-b.y-0.5)+"px,var(--pqv-accent) "+(cy-b.y+0.5)+"px,transparent "+(cy-b.y+0.5)+"px)"});}else cross.style.display="none";
  if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,[e.clientX,e.clientY]);if(!gesture)return;
  if(gesture.kind==="rectangle"){const b=gesture.L.rect,clamp=(v,a,z)=>Math.max(a,Math.min(z,v)),x0=clamp(gesture.start[0]-r.left,b.x,b.x+b.w),y0=clamp(gesture.start[1]-r.top,b.y,b.y+b.h),x1=clamp(e.clientX-r.left,b.x,b.x+b.w),y1=clamp(e.clientY-r.top,b.y,b.y+b.h),mode=settings.zoomMode;
   dragged=Math.hypot(x1-x0,y1-y0)>3;const x=mode==="y"?b.x:Math.min(x0,x1),y=mode==="x"?b.y:Math.min(y0,y1),w=mode==="y"?b.w:Math.abs(x1-x0),h=mode==="x"?b.h:Math.abs(y1-y0);
   gesture.box={x,y,w,h};Object.assign(selection.style,{display:dragged?"block":"none",left:x+"px",top:y+"px",width:w+"px",height:h+"px"});return;
  }
  if(gesture.kind==="annotation"){
   const {a,box,start,x,y,action}=gesture,dx=e.clientX-start[0],dy=e.clientY-start[1],clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
   if(!dragged&&Math.hypot(dx,dy)<2)return;dragged=true;
   if(action==="move")change({annotationX:clamp(a.x+dx/box.w,0,1),annotationY:clamp(a.y+dy/box.h,0,1)});
   else if(action==="rotate"){const deg=a.rotation+(Math.atan2(e.clientY-y,e.clientX-x)-gesture.angle)*180/Math.PI;change({annotationRotation:((deg+540)%360)-180});}
   else{const ang=-a.rotation*Math.PI/180,local=(px,py)=>[(px-x)*Math.cos(ang)-(py-y)*Math.sin(ang),(px-x)*Math.sin(ang)+(py-y)*Math.cos(ang)],p0=local(...start),p1=local(e.clientX,e.clientY);
    change({annotationScaleX:clamp(a.scaleX*Math.abs(p1[0]/(Math.abs(p0[0])<1?1:p0[0])),.1,10),annotationScaleY:clamp(a.scaleY*Math.abs(p1[1]/(Math.abs(p0[1])<1?1:p0[1])),.1,10)});
   }return;
  }
  if(gesture.kind===1&&pointers.size===1&&gesture.L){if(Math.hypot(e.clientX-gesture.point[0],e.clientY-gesture.point[1])<3&&!dragged)return;dragged=true;if(refs.multiShareX.checked||refs.multiShareY.checked)return;const [a,b]=gesture.L.axisInverse(...gesture.point),[c,d]=gesture.L.axisInverse(e.clientX,e.clientY);change({x:gesture.x+a-c,y:gesture.y+b-d});}
  if(gesture.kind===2&&pointers.size===2&&gesture.d>0){dragged=true;const [a,b]=[...pointers.values()];zoom(Math.max(.2,Math.min(20,gesture.zoom*Math.hypot(a[0]-b[0],a[1]-b[1])/gesture.d))/(Math.sqrt(settings.zoomX*settings.zoomY)*settings.zoom));}
 });
 for(const t of ["pointerup","pointercancel","lostpointercapture"])node.addEventListener(t,e=>{if(gesture?.kind==="rectangle"){
  const box=gesture.box;selection.style.display="none";if(t==="pointerup"&&dragged&&box?.w>5&&box?.h>5){const [xmin,ymax]=gesture.L.inverse(box.x,box.y),[xmax,ymin]=gesture.L.inverse(box.x+box.w,box.y+box.h);const old=record.rectangleRestore??Object.fromEntries(["axisRange","xMin","xMax","yMin","yMax","zoom","zoomX","zoomY","x","y"].map(k=>[k,settings[k]]));if(change({axisRange:"fixed",xMin:xmin,xMax:xmax,yMin:ymin,yMax:ymax,zoom:1,zoomX:1,zoomY:1,x:0,y:0}))record.rectangleRestore=old;}}
  if(t==="pointerup"&&gesture?.kind!=="annotation"&&refs.markMode.checked&&!dragged&&pointers.size===1&&active===record){const r=node.getBoundingClientRect(),v=renderer.pick(e.clientX-r.left,e.clientY-r.top);if(v&&Number.isFinite(v.value)&&record.marks.length<100){record.marks.push({u:v.u,v:v.v,label:v.value.toPrecision(5)});renderAll();annotationControls();}}pointers.delete(e.pointerId);begin();});
 node.addEventListener("plot-error",e=>fail(e.detail));
}
refs.addPlot.onclick=()=>{try{addPlot();}catch(e){fail(e);}};
refs.dupPlot.onclick=()=>{try{addPlot(true);}catch(e){fail(e);}};
refs.delPlot.onclick=()=>{try{deletePlot();}catch(e){fail(e);}};
refs.activePlot.onchange=()=>selectPlot(plots.find(p=>p.id===Number(refs.activePlot.value)));
for(const k of ["multiCols","multiRows","multiGap","multiVGap","figureWidth","figureHeight","figureLock","figureResize"])refs[k].onchange=updateLayout;
for(const k of ["plotRow","plotCol"])refs[k].onchange=()=>{const old=[active.row,active.col];active.row=Number(refs.plotRow.value);active.col=Number(refs.plotCol.value);try{layoutGrid();renderAll();}catch(e){[active.row,active.col]=old;writePlacement();layoutGrid();fail(e);}};
refs.resetFigureSize.onclick=()=>{refs.figureWidth.value=0;refs.figureHeight.value=640;updateLayout();};
for(const k of ["multiShareX","multiShareY","multiShareColor"])refs[k].onchange=()=>{try{renderAll();lastLayout=layoutState();}catch(e){refs[k].checked=false;fail(e);renderAll();}};
refs.clearMarks.onclick=()=>{active.marks=[];renderAll();annotationControls();};
function chooseAnnotation(i){active.annotationIndex=i;const a=active.annotations[i];Object.assign(settings,annotationValues(a));writeControls();annotationControls();saveActive();}
refs.annotationTarget.onchange=()=>chooseAnnotation(Number(refs.annotationTarget.value));
refs.addAnnotation.onclick=()=>{if(active.annotations.length>=32)return;active.annotations.push({...newAnnotation("$A$"),x:.5,y:.5});chooseAnnotation(active.annotations.length-1);renderAll();};
refs.removeAnnotation.onclick=()=>{active.annotations.splice(active.annotationIndex,1);if(!active.annotations.length)active.annotations.push(newAnnotation());chooseAnnotation(Math.min(active.annotationIndex,active.annotations.length-1));renderAll();};
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);}
const stem=()=>sourceName.replace(/\.[^.]+$/,"").replace(/[^a-zA-Z0-9_-]/g,"-")||"plot";
async function output(type,filename=null){
 if(exporting||!data)return;if(linkedMode&&liveState.quality!=="full"){say("Wait for the current Full linked Slice");return;}exporting=true;saveActive();const expected=revision,expectedLive=liveState.generation;
 try{
  say("Preparing "+type.toUpperCase()+"…");
  const widthMM=settings.pdfWidthMM,w=settings.exportWidth,h=settings.exportHeight,{cols,rows,gapX,gapY,positions}=computeLayout(),cw=Math.floor((w-(cols-1)*gapX)/cols),ch=Math.floor((h-(rows-1)*gapY)/rows);
  if(cw<220||ch<180)throw Error("Increase output dimensions for multiplot");
  const layers=[],canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;const ctx=canvas.getContext("2d");ctx.fillStyle=settings.figureBackground;ctx.fillRect(0,0,w,h);
  for(let i=0;i<plots.length;i++){const p=plots[i],deadline=performance.now()+15000,x=positions.get(p).col*(cw+gapX),y=positions.get(p).row*(ch+gapY);
   while(!p.renderer.render()){if(revision!==expected||performance.now()>deadline)throw Error("Plot changed or contour rendering timed out");await new Promise(r=>setTimeout(r,20));}
   if(type==="pdf"){layers.push({...p.renderer.exportLayers({width:cw,height:ch}),x,y});}
   else{const png=await p.renderer.export("png",{width:cw,height:ch}),img=await createImageBitmap(png);ctx.drawImage(img,x,y);img.close();}
  }
  const blob=type==="pdf"?await hybridPDF(layers,w,h,widthMM,settings.figureBackground):await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error("PNG encoding failed")),"image/png"));
  if(expected!==revision||linkedMode&&(liveState.quality!=="full"||liveState.generation!==expectedLive))throw Error("Plot changed during export");download(blob,filename||stem()+"."+type);say("Exported "+type.toUpperCase());return true;
 }catch(e){fail(e);}finally{exporting=false;}
}
$("png").onclick=()=>{stopPlayback();output("png");};$("pdf").onclick=()=>{stopPlayback();output("pdf");};
refs.csv.onclick=()=>{if(linkedMode&&liveState.quality!=="full"){say("Wait for the current Full linked Slice");return;}const m=data&&getMap(data,settings.mapSource);if(m)download(new Blob([gridCSV(m)],{type:"text/csv"}),stem()+".csv");else say("No map data to export");};
$("saveConfig").onclick=()=>{saveActive();download(new Blob([JSON.stringify({schemaVersion:2,settings,plots:plots.map(p=>({settings:p.settings,annotations:p.annotations,marks:p.marks,row:p.row||0,col:p.col||0})),layout:layoutState()},null,2)],{type:"application/json"}),"2dmap-config.json");};
$("loadConfig").onclick=()=>$("configFile").click();
$("configFile").onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>1024*1024)throw Error("Config too large");const c=JSON.parse(await f.text());if(![1,2].includes(c.schemaVersion)||!c.settings||typeof c.settings!=="object"||Array.isArray(c.settings))throw Error("Unknown config version");if(c.schemaVersion===2&&Array.isArray(c.plots)&&c.plots.length===plots.length){
 const prepared=c.plots.map((p,i)=>checkedSettings(withLabels(migrateSettings(p.settings),plots[i].data)));
 const anns=c.plots.map(p=>{const a=p.annotations;if(!Array.isArray(a)||a.length<1||a.length>32||a.some(x=>typeof x.text!=="string"||x.text.length>2000||![x.x,x.y,x.size].every(Number.isFinite)||x.x<0||x.x>1||x.y<0||x.y>1||x.size<6||x.size>96))throw Error("Invalid text boxes");return a.map(restoreAnnotation);});
 const marks=c.plots.map(p=>{const a=p.marks;if(!Array.isArray(a)||a.length>100||a.some(x=>![x.u,x.v].every(Number.isFinite)||typeof x.label!=="string"||x.label.length>100))throw Error("Invalid marks");return a;});
 const layout=c.layout??{},cols=layout.cols??2,gap=layout.gap??8;
 if(!Number.isInteger(cols)||cols<1||cols>4||!Number.isInteger(gap)||gap<0||gap>48||["shareX","shareY","shareColor"].some(k=>layout[k]!==undefined&&typeof layout[k]!=="boolean"))throw Error("Invalid layout");
 const prev=plots.map(p=>({settings:p.settings,annotations:p.annotations,marks:p.marks,annotationIndex:p.annotationIndex,row:p.row,col:p.col})),old=settings,oldLayout=layoutState();
 try{plots.forEach((p,i)=>{p.settings=prepared[i];p.annotations=anns[i];p.marks=marks[i];p.annotationIndex=0;p.row=c.plots[i].row??0;p.col=c.plots[i].col??0;});settings={...active.settings};chooseAnnotation(0);applyLayout({cols,rows:layout.rows??0,gap,gapY:layout.gapY??gap,figureWidth:layout.figureWidth??0,figureHeight:layout.figureHeight??640,figureLock:layout.figureLock??false,figureResize:layout.figureResize??false,shareX:layout.shareX,shareY:layout.shareY,shareColor:layout.shareColor});layoutGrid();renderAll();lastLayout=layoutState();writePlacement();writeControls();}catch(e){plots.forEach((p,i)=>Object.assign(p,prev[i]));settings=old;applyLayout(oldLayout);layoutGrid();writePlacement();writeControls();annotationControls();throw e;}
 }else{const old=active.annotations[active.annotationIndex],legacy=c.settings.annotationRotation===undefined;try{if(legacy)active.annotations[active.annotationIndex]={...old,anchor:"baseline"};commit(data,checkedSettings(withLabels(migrateSettings(c.settings),data)));}catch(e){active.annotations[active.annotationIndex]=old;throw e;}}for(const p of plots)delete p.rectangleRestore;say("Config restored"+(c.schemaVersion===2&&c.plots?.length!==plots.length?" (active plot only; plot count differs)":""));}catch(e){fail(e);}finally{e.target.value="";}};
addPlot();
if(linkedMode)startLinkedPlot();
if(globalThis.MathJax?.startup?.promise)globalThis.MathJax.startup.promise.then(()=>{for(const p of plots){p.renderer.axisKey=null;p.renderer.schedule();}}).catch(()=>say("MathJax unavailable; plain-text labels remain supported."));
function startLinkedPlot(){
 const bar=document.createElement("div");bar.className="bar";bar.id="liveSliceBar";
 const label=document.createElement("label");label.textContent="Linked map data ";const select=document.createElement("select");select.disabled=true;select.setAttribute("aria-label","Linked map data");label.append(select);
 const stateLabel=document.createElement("span");stateLabel.setAttribute("role","status");stateLabel.textContent="Waiting for 3DXR…";
 const standalone=document.createElement("a");standalone.href=new URL("index.html",location.href).href;standalone.target="_blank";standalone.rel="noopener";standalone.textContent="Open standalone 2Dmap";
 const dock=document.createElement("button");dock.type="button";dock.textContent="Dock in 3DXR";dock.hidden=window.parent!==window;dock.disabled=true;
 bar.append(label,stateLabel,dock,standalone);$("drop").before(bar);
 if(window.parent!==window){refs.panelPos.value="bottom";refs.panelPos.onchange();panel.open=false;updatePanel();}
 $("drop").hidden=true;$("openFile").disabled=true;$("demo").disabled=true;file.disabled=true;
 for(const id of ["addPlot","dupPlot","delPlot","dataset","removeDataset","generateField","transformField","reloadData","animPlay","animPrev","animNext","animFrame","animExport"])if(refs[id])refs[id].disabled=true;
 plotGrid.style.visibility="hidden";
 function setState(quality,generation,message){
  liveState={quality,generation};stateLabel.textContent=message;
  for(const b of [$("png"),$("pdf"),refs.csv])b.disabled=quality!=="full";
 }
 setState("waiting",0,"Waiting for 3DXR…");
 let pendingStyle=null,lastStyle=null;
 const link=connectLiveSlice({
  onStyle(value){try{pendingStyle=styleOnly(checkedSettings({...settings,...value}));}catch(e){say("Linked style not restored: "+e.message);}},
  onCatalog(channels,selected){select.replaceChildren(...channels.map(c=>option(c.id,c.label)));select.value=selected;select.disabled=false;dock.disabled=false;},
  onPending(quality,generation){setState("pending",generation,quality==="preview"?"Updating preview…":"Updating full Slice…");},
  onResult(d,quality,generation,thinning){
   // Preserve the plot's settings and viewport; never add frames to the dataset list.
   const next=withLabels(pendingStyle?{...settings,...pendingStyle}:settings,d,data);pendingStyle=null;next.mapSource=next.mapSource==="none"?"none":"original";
   if(next.normalization==="log"&&d.descriptor.statistics.validCount&&!(d.descriptor.statistics.min>0)){next.normalization="linear";if(next.rangeMode==="fixed")next.rangeMode="auto";}
   const marks=active.marks;active.marks=[];
   try{commit(d,next,{newSource:true});}catch(e){active.marks=marks;throw e;}
   sourceName="Linked Slice: "+d.descriptor.quantity;raw=null;saveActive();refreshList();syncDataset();
   plotGrid.style.visibility="visible";const note=thinning?" · Source grid thinned: "+thinning:"";
   setState(quality,generation,(quality==="full"?"Live · Full":"Live · Preview")+" · "+d.descriptor.dimensions.join(" × ")+note);
   say("Linked Slice updated"+(marks.length?" · old value markers cleared":"")+note);
  },
  onError(message){setState("error",liveState.generation,"Linked Slice unavailable: "+message);},
  onClose(){select.disabled=true;dock.disabled=true;liveStyleSink=null;setState("closed",liveState.generation,"Disconnected · last image is not current");}
 });
 select.onchange=()=>link?.select(select.value);dock.onclick=()=>link?.dock();
 if(link)liveStyleSink=()=>{const value=styleOnly(settings),key=JSON.stringify(value);if(key!==lastStyle){lastStyle=key;link.style(value);}};
}
