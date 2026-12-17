// SPDX-License-Identifier: MPL-2.0
import {prepareLinkedSlice} from "./input.js";
const PROTOCOL="pqviewer-live-slice-v1";
export const liveToken=hash=>/^#pqv-live=([a-f0-9]{32})$/.exec(hash)?.[1]??null;
export function connectLiveSlice({local=window,onCatalog,onPending,onResult,onError,onClose,onStyle=()=>{}}){
 const token=liveToken(local.location.hash),embedded=local.parent!==local,peer=embedded?local.parent:local.opener,origin=local.location.origin;
 if(!token)return null;
 const samePage=()=>{try{const root=new URL("../PQViewer_3DXR/viewer3d/preview/",local.location.href).pathname;return !!peer&&!peer.closed&&peer.location.origin===origin&&[root,root+"index.html"].includes(peer.location.pathname);}catch(_){return false;}};
 if(origin==="null"||!samePage()){onError("Open linked 2D plot from 3DXR on the same origin");return null;}
 const parentPath=peer.location.pathname;
 let closed=false,generation=0,selected=null,channels=[],timer=null;
 const send=(type,payload={})=>{if(!closed&&samePage()&&peer.location.pathname===parentPath)peer.postMessage({protocol:PROTOCOL,token,type,...payload},origin);};
 function disconnect(notify=false){if(closed)return;if(notify)send("CLOSE");closed=true;clearInterval(timer);local.removeEventListener("message",receive);onClose();}
 function receive(e){
  const d=e.data;
  if(closed||e.source!==peer||e.origin!==origin||!samePage()||peer.location.pathname!==parentPath||d?.protocol!==PROTOCOL||d.token!==token)return;
  if(d.type==="CATALOG"){
   if(!Array.isArray(d.channels)||!d.channels.length||d.channels.length>32||!d.channels.every(c=>typeof c?.id==="string"&&/^(primary|overlay):[A-Za-z0-9]+$/.test(c.id)&&typeof c.label==="string"&&c.label.length<=4200)||!d.channels.some(c=>c.id===d.selected))return;
   channels=d.channels;selected=d.selected;onCatalog(channels,selected);
  }else if(d.type==="PENDING"&&Number.isSafeInteger(d.generation)&&d.generation>generation&&["preview","full"].includes(d.quality)){
   generation=d.generation;onPending(d.quality,generation);
  }else if(d.type==="RESULT"&&Number.isSafeInteger(d.generation)){
   let accepted=false;
   try{
    if(d.generation===generation&&d.channel===selected&&["preview","full"].includes(d.quality)&&d.result?.descriptor?.source?.quality===d.quality&&typeof d.thinning==="string"&&d.thinning.length<9000){
     const prepared=prepareLinkedSlice(d.result);onResult(prepared,d.quality,generation,d.thinning);accepted=true;
    }
   }catch(e){onError(e.message);}
   send("ACK",{generation:d.generation,accepted});
  }else if(d.type==="ERROR"&&d.generation===generation&&typeof d.message==="string")onError(d.message.slice(0,1024));
  else if(d.type==="STYLE"&&d.style&&typeof d.style==="object"&&!Array.isArray(d.style))onStyle(d.style);
  else if(d.type==="CLOSED")disconnect();
 }
 local.addEventListener("message",receive);
 local.addEventListener("pagehide",()=>disconnect(true),{once:true});
 timer=setInterval(()=>{if(!samePage()||peer.location.pathname!==parentPath)disconnect();},500);
 send("READY");
 return {embedded,style(value){send("STYLE",{style:value});},dock(){if(!embedded)send("DOCK");},select(channel){if(!closed&&channels.some(c=>c.id===channel)&&channel!==selected){selected=channel;onPending("full",generation);send("MAP",{channel});}},disconnect:()=>disconnect(true)};
}
