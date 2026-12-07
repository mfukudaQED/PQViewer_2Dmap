// SPDX-License-Identifier: MPL-2.0
import {SpatialPlot2DBackend,validatePlotLayout} from "./src/plot/spatial2d/renderer.js";
import {defaultPlotSettings,spec} from "./src/plot/spatial2d/settings.js";
import {prepareGrid,demoGrid,gridGeometry} from "./src/plot/spatial2d/grid.js";
import {palettes,colorAt} from "./src/plot/spatial2d/color.js";
import {parseGrid,gridCSV} from "./src/plot/input.js";
import {hybridPDF} from "./src/plot/pdf.js";

const $=id=>document.getElementById(id),main=$("main"),panel=$("controlPanel"),plotGrid=$("plotGrid"),status=$("status"),file=$("file");
const refs=Object.fromEntries([...panel.querySelectorAll("[id]")].map(e=>[e.id,e]));
const controls=[...panel.querySelectorAll("[data-setting]")],base=defaultPlotSettings();
let renderer=null,plot=null,plots=[],active=null,nextPlotId=0;
let settings={...base},data=null,sourceId=0,revision=0,raw=null,sourceName="Synthetic demo",loadGeneration=0,exporting=false,popup=null,popupTimer=null;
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

function refreshPalette(){refs.paletteSample.style.background="linear-gradient(90deg,"+Array.from({length:33},(_,i)=>"rgb("+colorAt(i/32,settings.colormapId,settings.reverse,settings.bands).join(",")+")").join(",")+")";}
// Keep auto labels visible in the controls while preserving custom labels.
function labelsFor(d){
 const u=d.descriptor.coordinates.unit,unit=u==="unknown"||!u?"":u==="Å"?" ($\\mathrm{\\AA}$)":" ("+u+")";
 return {xLabel:"$x$"+unit,yLabel:"$y$"+unit};
}
function withLabels(p,d,oldData=null){const q={...p},auto=labelsFor(d),old=oldData?labelsFor(oldData):{};
 for(const k of ["xLabel","yLabel"])if(!q[k]||q[k]===old[k])q[k]=auto[k];
 return q;
}
const annotationKeys={annotation:"text",annotationX:"x",annotationY:"y",annotationSize:"size",annotationShow:"show",annotationFont:"font",annotationColor:"color",annotationRotation:"rotation",annotationScaleX:"scaleX",annotationScaleY:"scaleY",annotationFrame:"frame"};
function newAnnotation(text=""){return {text,x:.1,y:.15,size:16,show:true,font:"Times New Roman",color:"#172033",rotation:0,scaleX:1,scaleY:1,frame:false,anchor:"center"};}
function annotationValues(a){return Object.fromEntries(Object.entries(annotationKeys).map(([k,v])=>[k,a[v]??base[k]]));}
function annotationFromSettings(p,prev){return {...prev,...Object.fromEntries(Object.entries(annotationKeys).map(([k,v])=>[v,p[k]]))};}
function migrateSettings(p){
 const q={...p};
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
function writeControls(){for(const e of controls){const v=settings[e.dataset.setting];if(e.type==="checkbox")e.checked=v;else e.value=v;}refreshPalette();}
function checkedSettings(candidate){
 const next={...base};
 for(const [k,v] of Object.entries(candidate)){
  if(!Object.hasOwn(base,k))throw Error("Unknown config setting: "+k);
  if(typeof v!==typeof base[k]||typeof v==="number"&&!Number.isFinite(v)||typeof v==="string"&&v.length>2000)throw Error("Invalid config setting: "+k);
  next[k]=v;
 }
 for(const e of controls){const v=next[e.dataset.setting];
  if(e.tagName==="SELECT"&&![...e.options].some(o=>o.value===v))throw Error("Invalid "+e.dataset.setting);
  if(e.type==="number"&&(!Number.isFinite(v)||e.min!==""&&v<Number(e.min)||e.max!==""&&v>Number(e.max)||e.step!=="any"&&e.step!==""&&Number(e.step)===1&&!Number.isInteger(v)))throw Error("Invalid "+e.dataset.setting);
  if(e.type==="color"&&!/^#[0-9a-fA-F]{6}$/.test(v))throw Error("Invalid color");
 }
 if(!Number.isInteger(next.exportWidth)||!Number.isInteger(next.exportHeight)||next.exportWidth*next.exportHeight>8000000)throw Error("Export limit: 8,000,000 pixels");
 if(!next.showMap&&!next.contours)throw Error("Enable map or contours");
 if(!Number.isFinite(next.zoom)||next.zoom<.2||next.zoom>20)throw Error("Zoom outside range");
 return next;
}
function makeSpec(d,p,id,record=active){return spec({id:"grid-"+id,revision:1},d.descriptor,{...p,annotations:record?.annotations,marks:record?.marks});}
function saveActive(){if(active)Object.assign(active,{settings:{...settings},data,sourceId,raw,sourceName});}
function info(){if(!active?.data)return;const d=active.data.descriptor,s=d.statistics;refs.sourceInfo.textContent=active.sourceName+" · "+d.dimensions.join(" × ")+" · "+d.quantity+" ("+d.unit+") · "+s.validCount+" valid / "+s.invalidCount+" masked";}
function refreshList(){refs.activePlot.replaceChildren(...plots.map((p,i)=>option(String(p.id),String(i+1)+": "+p.sourceName)));refs.activePlot.value=String(active?.id);refs.plotList.replaceChildren(...plots.map((p,i)=>{const row=document.createElement("div");row.className="plotRow";const b=document.createElement("button");b.textContent=(p===active?"● ":"○ ")+(i+1)+": "+p.sourceName;b.onclick=()=>selectPlot(p);row.append(b);return row;}));info();}
function annotationControls(){active.renderer.setSelectedAnnotation(active.annotationIndex);refs.annotationTarget.replaceChildren(...active.annotations.map((a,i)=>option(String(i),String(i+1)+": "+(a.text||"(empty)"))));refs.annotationTarget.value=String(active.annotationIndex);refs.markList.textContent=active.marks.length?active.marks.map((m,i)=>(i+1)+": "+m.label).join(" · "):"No marks.";}
function selectPlot(p){if(!p||p===active)return;saveActive();active?.renderer.setSelectedAnnotation(-1);active=p;renderer=p.renderer;plot=p.node;settings={...p.settings,...annotationValues(p.annotations[p.annotationIndex])};data=p.data;sourceId=p.sourceId;raw=p.raw;sourceName=p.sourceName;for(const q of plots)q.node.classList.toggle("active",q===p);writeControls();refreshList();annotationControls();}
function layoutGrid(){const cols=Math.min(plots.length,Math.max(1,Math.min(4,Math.trunc(Number(refs.multiCols.value)||1)))),gap=Math.max(0,Math.min(48,Math.trunc(Number(refs.multiGap.value)||0)));plotGrid.style.gridTemplateColumns="repeat("+cols+", minmax(320px,1fr))";plotGrid.style.gap=gap+"px";plotGrid.style.gridAutoRows="minmax(350px,1fr)";plotGrid.style.height=Math.max(640,Math.ceil(plots.length/cols)*350+gap*(Math.ceil(plots.length/cols)-1))+"px";for(const p of plots)p.renderer?.schedule();}
function addPlot(copy=false){
 if(plots.length>=8){say("Maximum eight plots");return;}
 saveActive();const from=active,node=document.createElement("div");node.className="plotCell";node.tabIndex=0;plotGrid.append(node);
 const p={id:++nextPlotId,node,renderer:new SpatialPlot2DBackend(node),settings:copy&&from?{...from.settings}:withLabels(base,prepareGrid(demoGrid())),data:copy&&from?from.data:prepareGrid(demoGrid()),sourceId:++globalSourceId,raw:copy&&from?from.raw:null,sourceName:copy&&from?from.sourceName:"Synthetic demo",annotations:copy&&from?structuredClone(from.annotations):[newAnnotation()],annotationIndex:0,marks:copy&&from?structuredClone(from.marks):[]};
 plots.push(p);bindPlot(p);selectPlot(p);layoutGrid();
 try{renderAll();}catch(e){refs.multiShareX.checked=refs.multiShareY.checked=refs.multiShareColor.checked=false;renderAll();say("Shared settings disabled: "+e.message);return;}say("Loaded "+p.sourceName);
}
function deletePlot(){if(plots.length===1){say("Keep at least one plot");return;}const gone=active,index=plots.indexOf(gone);gone.renderer.dispose();gone.node.remove();plots.splice(index,1);active=null;selectPlot(plots[Math.min(index,plots.length-1)]);layoutGrid();renderAll();}
function sharedSpecs(){
 const sx=refs.multiShareX.checked,sy=refs.multiShareY.checked,sc=refs.multiShareColor.checked,all=plots.filter(p=>p.data);
 const first=all[0]?.data.descriptor;
 if(!first)return [];
 if((sx||sy)&&all.some(p=>p.data.descriptor.coordinates.unit!==first.coordinates.unit))throw Error("Shared axes require matching coordinate units");
 if(sc&&all.some(p=>p.data.descriptor.unit!==first.unit||p.data.descriptor.quantity!==first.quantity||p.settings.normalization!==all[0].settings.normalization))throw Error("Shared color range requires matching quantity, unit and normalization");
 const bounds=all.map(p=>gridGeometry(p.data.descriptor).bounds),union=[Math.min(...bounds.map(b=>b[0])),Math.max(...bounds.map(b=>b[1])),Math.min(...bounds.map(b=>b[2])),Math.max(...bounds.map(b=>b[3]))];
 const valid=all.filter(p=>p.data.descriptor.statistics.validCount),lo=valid.length?Math.min(...valid.map(p=>p.data.descriptor.statistics.min)):0,hi=valid.length?Math.max(...valid.map(p=>p.data.descriptor.statistics.max)):1;
 return all.map((p,i)=>{let q={...p.settings};
  if(sx||sy){const b=q.axisRange==="fixed"?[q.xMin,q.xMax,q.yMin,q.yMax]:bounds[i];Object.assign(q,{axisRange:"fixed",xMin:sx?union[0]:b[0],xMax:sx?union[1]:b[1],yMin:sy?union[2]:b[2],yMax:sy?union[3]:b[3],aspect:"free",zoom:1,x:0,y:0});}
  if(sc){const f=all[0].settings,delta=lo===hi?Math.max(1e-12,Math.abs(lo)*1e-6):0;Object.assign(q,{rangeMode:"fixed",min:f.normalization==="log"&&lo===hi?lo/1.000001:lo-delta,max:f.normalization==="log"&&lo===hi?hi*1.000001:hi+delta,colormapId:f.colormapId,reverse:f.reverse,bands:f.bands});}
  return [p,makeSpec(p.data,q,p.sourceId,p)];
 });
}
function renderAll(){saveActive();const pairs=sharedSpecs();for(const [p,q] of pairs)if(p.node.clientWidth>=320&&p.node.clientHeight>=240)validatePlotLayout(p.data.descriptor,q,p.node.clientWidth,p.node.clientHeight);for(const [p,q] of pairs)p.renderer.setSpec(q,p.data,++revision);return pairs;}
let globalSourceId=0;

function commit(d,p,{newSource=false}={}){
 const checked=checkedSettings(withLabels(p,d)),before={data,settings,sourceId},oldA=active?structuredClone(active.annotations):null;
 const id=newSource?++globalSourceId:sourceId;makeSpec(d,checked,id);
 data=d;settings=checked;sourceId=id;
 if(active){active.annotations[active.annotationIndex]=annotationFromSettings(checked,active.annotations[active.annotationIndex]);}
 try{renderAll();writeControls();annotationControls();}catch(e){({data,settings,sourceId}=before);if(active)active.annotations=oldA;saveActive();throw e;}
}
function change(p){try{commit(data,{...settings,...p});}catch(e){writeControls();fail(e);}}
function install(d,name){const wasLog=settings.normalization==="log";commit(d,{...withLabels(settings,d,data),zoom:1,x:0,y:0,...(settings.normalization==="log"&&!(d.descriptor.statistics.min>0)?{normalization:"linear"}:{})},{newSource:true});sourceName=name;saveActive();refreshList();say("Loaded "+name+(settings.normalization==="linear"&&wasLog?" · Log color reset to linear for nonpositive data":""));}
function opts(){return {format:refs.inputFormat.value,stride:Number(refs.glyphStride.value),column:Number(refs.valueColumn.value),quantity:refs.quantity.value.trim()||"Value",unit:refs.unit.value.trim()||"unknown",coordUnit:refs.coordUnit.value.trim()||"unknown",x0:Number(refs.x0.value),y0:Number(refs.y0.value),dx:Number(refs.dx.value),dy:Number(refs.dy.value)};}
async function open(f){if(!f)return;const g=++loadGeneration,target=active;try{if(f.size>64*1024*1024)throw Error("Input exceeds 64 MiB");const text=await f.text();if(g!==loadGeneration||target!==active)return;const d=parseGrid(text,f.name,opts());install(d,f.name);raw={text,name:f.name};saveActive();}catch(e){if(g===loadGeneration)fail(e);}}
function demoData(kind){
 if(kind===0)return prepareGrid(demoGrid());
 const rows=[];for(let j=0;j<41;j++)for(let i=0;i<41;i++){const x=(i-20)/5,y=(j-20)/5,r=x*x+y*y;
 const v=kind===1?[Math.cos(x)*Math.sin(y)*Math.exp(-r/20)]:kind===2?[-y*Math.exp(-r/16),x*Math.exp(-r/16)]:[Math.cos(x),.5*Math.sin(x+y),Math.sin(y)];
 rows.push([x,y,...v].join(" "));}
 return parseGrid(rows.join("\n"),"demo.dat",{format:kind===2?"vector":kind===3?"tensor":"auto",stride:5,column:3,quantity:kind===2?"Synthetic vector":kind===3?"Synthetic tensor":"Synthetic contour",unit:"a.u.",coordUnit:"Å"});
}
function demo(kind){
 ++loadGeneration;
 try{
  const kinds=kind===4?[0,1,2,3]:[kind],names=["Scalar field","Contour","Vector field","Tensor field"],prepared=kinds.map(k=>({data:demoData(k),settings:{...base,showMap:k!==1,contours:k<2,zeroContour:k===1,showGlyphs:k>=2,title:names[k]}}));
  // Replace the active plot only, except the explicit multiplot demonstration.
  if(kind===4){if(plots.length>5)throw Error("Multiplot demo requires room for three additional plots (maximum eight)");refs.multiShareX.checked=refs.multiShareY.checked=refs.multiShareColor.checked=false;refs.multiCols.value="2";}
  for(let i=0;i<prepared.length;i++){
   if(i)addPlot();
   const k=kinds[i],p=prepared[i];commit(p.data,withLabels(p.settings,p.data),{newSource:true});sourceName="Demo: "+names[k];raw=null;saveActive();refreshList();
  }
  layoutGrid();say("Loaded "+(kind===4?"Demo: Multiplot":sourceName));
 }catch(e){fail(e);}
}
file.addEventListener("change",()=>{open(file.files[0]);file.value="";});
$("openFile").onclick=()=>file.click();
const demoMenu=$("demoMenu"),demoButton=$("demo");
function showDemoMenu(open){demoMenu.hidden=!open;demoButton.setAttribute("aria-expanded",String(open));}
demoButton.onclick=()=>showDemoMenu(demoMenu.hidden);
demoMenu.addEventListener("click",e=>{const b=e.target.closest("[data-demo]");if(b){showDemoMenu(false);demo(Number(b.dataset.demo));}});
document.addEventListener("click",e=>{if(!e.target.closest(".demoPicker"))showDemoMenu(false);});
const drop=$("drop");for(const type of ["dragover","dragenter"])drop.addEventListener(type,e=>{e.preventDefault();drop.classList.add("drag");});
drop.addEventListener("dragleave",()=>drop.classList.remove("drag"));
drop.addEventListener("drop",e=>{e.preventDefault();drop.classList.remove("drag");open(e.dataTransfer.files[0]);});
refs.reloadData.onclick=()=>{try{if(!raw)throw Error("Load a data file first");install(parseGrid(raw.text,raw.name,opts()),raw.name);}catch(e){fail(e);}};
for(const e of controls)e.addEventListener("change",()=>change({[e.dataset.setting]:e.type==="checkbox"?e.checked:e.type==="number"?Number(e.value):e.value}));
function fold(node,head,cls,toggleCls){const b=document.createElement("button");b.type="button";b.className=toggleCls;head.prepend(b);const set=closed=>{node.classList.toggle(cls,closed);b.textContent=closed?"+":"−";b.setAttribute("aria-expanded",String(!closed));};b.setAttribute("aria-label","Toggle "+head.textContent);set(false);head.addEventListener("click",e=>{if(e.target.closest(".helpBtn"))return;set(!node.classList.contains(cls));});return set;}
const folds=[...panel.querySelectorAll(".grp")].map(g=>fold(g,g.querySelector(":scope > h4"),"grpCollapsed","grpToggle"));
const subfolds=[...panel.querySelectorAll(".subgrp")].map(g=>fold(g,g.querySelector(":scope > .subTitle"),"subCollapsed","subToggle"));
refs.collapseAll.onclick=e=>{e.preventDefault();e.stopPropagation();folds.forEach(f=>f(true));subfolds.forEach(f=>f(true));};
refs.panelPos.onclick=e=>e.stopPropagation();
refs.panelPos.onchange=()=>{main.classList.toggle("mainBottom",refs.panelPos.value==="bottom");renderer?.schedule();};
function updatePanel(){main.classList.toggle("panelCollapsed",!panel.open);const b=$("controlToggle");b.classList.toggle("active",panel.open||!!popup);b.setAttribute("aria-expanded",String(panel.open||!!popup));for(const p of plots)p.renderer.schedule();}
panel.addEventListener("toggle",updatePanel);
const groups=[...panel.querySelectorAll(".grp")],subs=[...panel.querySelectorAll(".subgrp")];
const expert=new Set("multiShareX multiShareY multiShareColor x0 y0 dx dy normalization manualLevels marginLeft marginRight marginTop marginBottom glyphNormalize glyphRange glyphMin glyphMax pdfWidthMM".split(" "));
const basic=new Set("plotList sourceInfo addPlot dupPlot delPlot activePlot title titleShow panelLabel panelLabelShow inputFormat showMap colormapId paletteSample reverse rangeMode min max contours count contourColor showAxes xLabel yLabel xLabelShow yLabelShow xTickShow yTickShow aspect showMapBar mapLabel barWidth barFormat barDigits barLabelShow xTickDirection yTickDirection axisFont axisSize tickSize mathScale showGlyphs showAtoms zoomIn zoomOut fit cursor annotationTarget addAnnotation removeAnnotation annotation annotationShow annotationX annotationY annotationRotation annotationSize".split(" "));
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
function restorePanel(){if(!popup)return;const peer=popup;popup=null;clearInterval(popupTimer);popupTimer=null;main.append(panel);main.classList.remove("detached");panel.open=true;renderer?.schedule();try{if(!peer.closed)peer.close();}catch{}updatePanel();}
function openPanel(){
 if(popup){try{if(!popup.closed){popup.focus();return;}}catch{}restorePanel();}
 const url=new URL("./panel-control.html",location.href);url.hash=Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16).padStart(8,"0")).join("");
 const peer=window.open(url.href,"_blank","popup,width=520,height=800");if(!peer){say("Popup blocked; use the embedded Control Panel.");return;}
 popup=peer;updatePanel();
 const attach=()=>{if(popup!==peer)return;try{if(peer.closed){restorePanel();return;}if(peer.location.origin!==url.origin||peer.location.pathname!==url.pathname||peer.location.hash!==url.hash){if(peer.location.href!=="about:blank")restorePanel();return;}const target=peer.document.getElementById("main");if(!target)return;if(panel.ownerDocument!==peer.document){target.append(panel);panel.open=true;main.classList.add("detached");updatePanel();peer.addEventListener("pagehide",restorePanel,{once:true});renderer?.schedule();}}catch{restorePanel();}};
 popupTimer=setInterval(attach,180);attach();
}
$("controlToggle").onclick=e=>{if(e.ctrlKey||e.metaKey){openPanel();return;}if(popup){restorePanel();return;}panel.open=!panel.open;updatePanel();};
panel.querySelector("summary").addEventListener("click",e=>{if(e.ctrlKey||e.metaKey){e.preventDefault();openPanel();}});
window.addEventListener("pagehide",restorePanel);
function fit(){change({zoom:1,x:0,y:0});}
$("resetView").onclick=refs.fit.onclick=fit;
function zoom(f){if(refs.multiShareX.checked||refs.multiShareY.checked){say("Disable shared axes to pan or zoom.");return;}change({zoom:Math.max(.2,Math.min(20,settings.zoom*f))});}
refs.zoomIn.onclick=()=>zoom(1.25);refs.zoomOut.onclick=()=>zoom(.8);
function bindPlot(record){
 const node=record.node,pointers=new Map();let gesture=null,dragged=false;
 node.addEventListener("wheel",e=>{e.preventDefault();selectPlot(record);zoom(Math.exp(-e.deltaY*.001));},{passive:false});
 function begin(){const pts=[...pointers.values()];gesture=pts.length===1?{kind:1,point:pts[0],x:settings.x,y:settings.y,L:renderer.L}:pts.length===2?{kind:2,d:Math.hypot(pts[0][0]-pts[1][0],pts[0][1]-pts[1][1]),zoom:settings.zoom}:null;}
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
 });
 node.addEventListener("pointermove",e=>{
  if(active!==record)return;const r=node.getBoundingClientRect(),p=renderer.pick(e.clientX-r.left,e.clientY-r.top);refs.cursor.textContent=p?"x = "+p.u.toPrecision(5)+" · y = "+p.v.toPrecision(5)+" · value = "+(Number.isFinite(p.value)?p.value.toPrecision(6):"masked"):"Cursor: outside plot";
  if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,[e.clientX,e.clientY]);if(!gesture)return;
  if(gesture.kind==="annotation"){
   const {a,box,start,x,y,action}=gesture,dx=e.clientX-start[0],dy=e.clientY-start[1],clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
   if(!dragged&&Math.hypot(dx,dy)<2)return;dragged=true;
   if(action==="move")change({annotationX:clamp(a.x+dx/box.w,0,1),annotationY:clamp(a.y+dy/box.h,0,1)});
   else if(action==="rotate"){const deg=a.rotation+(Math.atan2(e.clientY-y,e.clientX-x)-gesture.angle)*180/Math.PI;change({annotationRotation:((deg+540)%360)-180});}
   else{const ang=-a.rotation*Math.PI/180,local=(px,py)=>[(px-x)*Math.cos(ang)-(py-y)*Math.sin(ang),(px-x)*Math.sin(ang)+(py-y)*Math.cos(ang)],p0=local(...start),p1=local(e.clientX,e.clientY);
    change({annotationScaleX:clamp(a.scaleX*Math.abs(p1[0]/(Math.abs(p0[0])<1?1:p0[0])),.1,10),annotationScaleY:clamp(a.scaleY*Math.abs(p1[1]/(Math.abs(p0[1])<1?1:p0[1])),.1,10)});
   }return;
  }
  if(gesture.kind===1&&pointers.size===1&&gesture.L){if(Math.hypot(e.clientX-gesture.point[0],e.clientY-gesture.point[1])<3&&!dragged)return;dragged=true;if(refs.multiShareX.checked||refs.multiShareY.checked)return;const [a,b]=gesture.L.inverse(...gesture.point),[c,d]=gesture.L.inverse(e.clientX,e.clientY);change({x:gesture.x+a-c,y:gesture.y+b-d});}
  if(gesture.kind===2&&pointers.size===2&&gesture.d>0){dragged=true;const [a,b]=[...pointers.values()];zoom(Math.max(.2,Math.min(20,gesture.zoom*Math.hypot(a[0]-b[0],a[1]-b[1])/gesture.d))/settings.zoom);}
 });
 for(const t of ["pointerup","pointercancel","lostpointercapture"])node.addEventListener(t,e=>{if(t==="pointerup"&&gesture?.kind!=="annotation"&&refs.markMode.checked&&!dragged&&pointers.size===1&&active===record){const r=node.getBoundingClientRect(),v=renderer.pick(e.clientX-r.left,e.clientY-r.top);if(v&&Number.isFinite(v.value)&&record.marks.length<100){record.marks.push({u:v.u,v:v.v,label:v.value.toPrecision(5)});renderAll();annotationControls();}}pointers.delete(e.pointerId);begin();});
 node.addEventListener("plot-error",e=>fail(e.detail));
}
refs.addPlot.onclick=()=>{try{addPlot();}catch(e){fail(e);}};
refs.dupPlot.onclick=()=>{try{addPlot(true);}catch(e){fail(e);}};
refs.delPlot.onclick=()=>{try{deletePlot();}catch(e){fail(e);}};
refs.activePlot.onchange=()=>selectPlot(plots.find(p=>p.id===Number(refs.activePlot.value)));
for(const k of ["multiCols","multiGap"])refs[k].onchange=()=>{revision++;layoutGrid();};
for(const k of ["multiShareX","multiShareY","multiShareColor"])refs[k].onchange=()=>{try{renderAll();}catch(e){refs[k].checked=false;fail(e);renderAll();}};
refs.clearMarks.onclick=()=>{active.marks=[];renderAll();annotationControls();};
function chooseAnnotation(i){active.annotationIndex=i;const a=active.annotations[i];Object.assign(settings,annotationValues(a));writeControls();annotationControls();saveActive();}
refs.annotationTarget.onchange=()=>chooseAnnotation(Number(refs.annotationTarget.value));
refs.addAnnotation.onclick=()=>{if(active.annotations.length>=32)return;active.annotations.push({...newAnnotation("$A$"),x:.5,y:.5});chooseAnnotation(active.annotations.length-1);renderAll();};
refs.removeAnnotation.onclick=()=>{active.annotations.splice(active.annotationIndex,1);if(!active.annotations.length)active.annotations.push(newAnnotation());chooseAnnotation(Math.min(active.annotationIndex,active.annotations.length-1));renderAll();};
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);}
const stem=()=>sourceName.replace(/\.[^.]+$/,"").replace(/[^a-zA-Z0-9_-]/g,"-")||"plot";
async function output(type){
 if(exporting||!data)return;exporting=true;saveActive();const expected=revision;
 try{
  say("Preparing "+type.toUpperCase()+"…");
  const widthMM=settings.pdfWidthMM,w=settings.exportWidth,h=settings.exportHeight,cols=Math.min(plots.length,Math.max(1,Math.min(4,Math.trunc(Number(refs.multiCols.value)||1)))),rows=Math.ceil(plots.length/cols),gap=plots.length>1?Math.max(0,Number(refs.multiGap.value)||0):0,cw=Math.floor((w-(cols-1)*gap)/cols),ch=Math.floor((h-(rows-1)*gap)/rows);
  if(cw<220||ch<180)throw Error("Increase output dimensions for multiplot");
  const layers=[],canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);
  for(let i=0;i<plots.length;i++){const p=plots[i],deadline=performance.now()+15000,x=(i%cols)*(cw+gap),y=Math.floor(i/cols)*(ch+gap);
   while(!p.renderer.render()){if(revision!==expected||performance.now()>deadline)throw Error("Plot changed or contour rendering timed out");await new Promise(r=>setTimeout(r,20));}
   if(type==="pdf"){layers.push({...p.renderer.exportLayers({width:cw,height:ch}),x,y});}
   else{const png=await p.renderer.export("png",{width:cw,height:ch}),img=await createImageBitmap(png);ctx.drawImage(img,x,y);img.close();}
  }
  const blob=type==="pdf"?await hybridPDF(layers,w,h,widthMM):await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error("PNG encoding failed")),"image/png"));
  if(expected!==revision)throw Error("Plot changed during export");download(blob,stem()+"."+type);say("Exported "+type.toUpperCase());
 }catch(e){fail(e);}finally{exporting=false;}
}
$("png").onclick=()=>output("png");$("pdf").onclick=()=>output("pdf");
refs.csv.onclick=()=>{if(data)download(new Blob([gridCSV(data)],{type:"text/csv"}),stem()+".csv");};
$("saveConfig").onclick=()=>{saveActive();download(new Blob([JSON.stringify({schemaVersion:2,settings,plots:plots.map(p=>({settings:p.settings,annotations:p.annotations,marks:p.marks})),layout:{cols:Number(refs.multiCols.value),gap:Number(refs.multiGap.value),shareX:refs.multiShareX.checked,shareY:refs.multiShareY.checked,shareColor:refs.multiShareColor.checked}},null,2)],{type:"application/json"}),"2dmap-config.json");};
$("loadConfig").onclick=()=>$("configFile").click();
$("configFile").onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>1024*1024)throw Error("Config too large");const c=JSON.parse(await f.text());if(![1,2].includes(c.schemaVersion)||!c.settings||typeof c.settings!=="object"||Array.isArray(c.settings))throw Error("Unknown config version");if(c.schemaVersion===2&&Array.isArray(c.plots)&&c.plots.length===plots.length){
 const prepared=c.plots.map((p,i)=>checkedSettings(withLabels(migrateSettings(p.settings),plots[i].data)));
 const anns=c.plots.map(p=>{const a=p.annotations;if(!Array.isArray(a)||a.length<1||a.length>32||a.some(x=>typeof x.text!=="string"||x.text.length>2000||![x.x,x.y,x.size].every(Number.isFinite)||x.x<0||x.x>1||x.y<0||x.y>1||x.size<6||x.size>96))throw Error("Invalid text boxes");return a.map(restoreAnnotation);});
 const marks=c.plots.map(p=>{const a=p.marks;if(!Array.isArray(a)||a.length>100||a.some(x=>![x.u,x.v].every(Number.isFinite)||typeof x.label!=="string"||x.label.length>100))throw Error("Invalid marks");return a;});
 const layout=c.layout??{},cols=layout.cols??2,gap=layout.gap??8;
 if(!Number.isInteger(cols)||cols<1||cols>4||!Number.isInteger(gap)||gap<0||gap>48||["shareX","shareY","shareColor"].some(k=>layout[k]!==undefined&&typeof layout[k]!=="boolean"))throw Error("Invalid layout");
 const prev=plots.map(p=>({settings:p.settings,annotations:p.annotations,marks:p.marks,annotationIndex:p.annotationIndex})),old=settings,oldLayout=[refs.multiCols.value,refs.multiGap.value,refs.multiShareX.checked,refs.multiShareY.checked,refs.multiShareColor.checked];
 try{plots.forEach((p,i)=>{p.settings=prepared[i];p.annotations=anns[i];p.marks=marks[i];p.annotationIndex=0;});settings={...active.settings};chooseAnnotation(0);refs.multiCols.value=cols;refs.multiGap.value=gap;refs.multiShareX.checked=!!layout.shareX;refs.multiShareY.checked=!!layout.shareY;refs.multiShareColor.checked=!!layout.shareColor;layoutGrid();renderAll();writeControls();}catch(e){plots.forEach((p,i)=>Object.assign(p,prev[i]));settings=old;[refs.multiCols.value,refs.multiGap.value,refs.multiShareX.checked,refs.multiShareY.checked,refs.multiShareColor.checked]=oldLayout;layoutGrid();writeControls();annotationControls();throw e;}
 }else{const old=active.annotations[active.annotationIndex],legacy=c.settings.annotationRotation===undefined;try{if(legacy)active.annotations[active.annotationIndex]={...old,anchor:"baseline"};commit(data,checkedSettings(withLabels(migrateSettings(c.settings),data)));}catch(e){active.annotations[active.annotationIndex]=old;throw e;}}say("Config restored"+(c.schemaVersion===2&&c.plots?.length!==plots.length?" (active plot only; plot count differs)":""));}catch(e){fail(e);}finally{e.target.value="";}};
addPlot();
if(globalThis.MathJax?.startup?.promise)globalThis.MathJax.startup.promise.then(()=>{for(const p of plots){p.renderer.axisKey=null;p.renderer.schedule();}}).catch(()=>say("MathJax unavailable; plain-text labels remain supported."));
