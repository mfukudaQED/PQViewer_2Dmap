// SPDX-License-Identifier: MPL-2.0
// Compose each raster layer and its vector geometry into one physical-size PDF page.
export async function hybridPDF(layers,width,height,widthMM,background="#ffffff"){
 const C=globalThis.jspdf?.jsPDF;if(!C)throw Error("PDF engine unavailable");
 const heightMM=widthMM*height/width,doc=new C({unit:"mm",format:[widthMM,heightMM],orientation:widthMM>=heightMM?"landscape":"portrait",compress:true});
 if(typeof doc.svg!=="function")throw Error("Vector PDF engine unavailable");
 const k=widthMM/width;
 doc.setFillColor(background);doc.rect(0,0,widthMM,heightMM,"F");
 for(const a of layers){
  const {raster,svg,x,y,width:w,height:h}=a;
  doc.addImage(raster.toDataURL("image/png"),"PNG",x*k,y*k,w*k,h*k,undefined,"FAST");
  const host=document.createElement("div");host.style.cssText="position:fixed;left:-100000px;top:0;pointer-events:none";host.append(svg);document.body.append(host);
  try{await doc.svg(svg,{x:x*k,y:y*k,width:w*k,height:h*k});}finally{host.remove();}
 }
 return doc.output("blob");
}
