import {dicomPreview} from './dicom-preview.js';

export const scanTypes='image/png,image/jpeg,image/webp,image/heic,image/heif,application/pdf,application/dicom,.dcm,.dicom,.heic,.heif';
const make=(w,h)=>{
 const canvas=document.createElement('canvas');
 canvas.width=w;canvas.height=h;
 return canvas;
};
function fit(source,limit){
 const scale=Math.min(1,limit/Math.max(source.width,source.height));
 const canvas=make(Math.max(1,Math.round(source.width*scale)),Math.max(1,Math.round(source.height*scale)));
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.drawImage(source,0,0,canvas.width,canvas.height);
 return canvas;
}
export async function scanPreview(file,page=1,{structured=false}={}){
 if(!file?.size||file.size>24*1024*1024)throw Error('Choose one nonempty file up to 24 MiB.');
 const header=new Uint8Array(await file.slice(0,132).arrayBuffer());
 const signature=String.fromCharCode(...header);
 let canvas,modality,site,pages=1,note='',dicom=false;
 if(signature.startsWith('%PDF-')||file.type==='application/pdf'||/\.pdf$/i.test(file.name)){
  try{({canvas,pages}=await (await import('./file-parser.js')).renderScanPage(file,page))}
  catch{throw Error('Use an unlocked PDF up to 80 pages or export the selected page as a PNG.')}
  note='Only page '+page+' of '+pages+' will be sent.';
 }else if(signature.slice(128)==='DICM'||file.type==='application/dicom'||/\.(dcm|dicom)$/i.test(file.name)){
  const frame=dicomPreview(await file.arrayBuffer(),{structured});
  modality=frame.modality;site=frame.site;
  dicom=true;
  canvas=make(frame.width,frame.height);
  const ctx=canvas.getContext('2d'),rgba=ctx.createImageData(frame.width,frame.height);
  for(let i=0;i<frame.gray.length;i++){
   const p=i*4;
   rgba.data[p]=rgba.data[p+1]=rgba.data[p+2]=frame.gray[i];rgba.data[p+3]=255;
  }
  ctx.putImageData(rgba,0,0);
  note='Single DICOM frame · '+(frame.windowed?'first display window':'auto-scaled brightness')+'. Check for labels embedded in pixels.';
 }else{
  if(!signature.startsWith('\x89PNG')&&!signature.startsWith('\xff\xd8')&&signature.slice(8,12)!=='WEBP'&&signature.slice(4,8)!=='ftyp')
   throw Error('Select a photo, PDF or single grayscale DICOM. ZIP and whole studies are unsupported.');
  let bitmap;
  try{
   bitmap=await createImageBitmap(file);
   if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>52000000)throw Error();
   canvas=fit(bitmap,2048);
  }catch{throw Error('This browser cannot decode the photo. Export as JPEG or PNG up to 52 MP.')}
  finally{bitmap?.close()}
 }
 let image=canvas.toDataURL('image/png');
 while(image.length>7800000&&Math.max(canvas.width,canvas.height)>900){
  canvas=fit(canvas,Math.floor(Math.max(canvas.width,canvas.height)*.8));
  image=canvas.toDataURL('image/png');
 }
 if(!image.startsWith('data:image/png;base64,')||image.length>7800000)throw Error('Unable to prepare the preview. Export a smaller image.');
 return {image,canvas,pages,note,dicom,modality,site};
}
