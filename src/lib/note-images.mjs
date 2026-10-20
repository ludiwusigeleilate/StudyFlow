import {cleanAttachments,photoDimensions} from './growth-contract.mjs';
export async function prepareNoteImage(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('请选择 JPG、PNG 或 WebP 图片');
 if(file.size>12*1024*1024)throw new Error('原图最多 12 MB，请先压缩后再添加');
 let image;
 try{
  image=await createImageBitmap(file);
  if(!image.width||!image.height||image.width*image.height>48000000)throw new Error('图片像素过大，请裁剪后再添加');
  let longest=1600,data;
  for(let attempt=0;attempt<5;attempt++){
   const scale=Math.min(1,longest/Math.max(image.width,image.height));
   const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
   const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
   data=canvas.toDataURL('image/jpeg',.82);
   if(photoDimensions(data))break;
   longest=Math.round(longest*.8);
  }
  if(!photoDimensions(data))throw new Error('压缩后图片仍过大，请裁剪后再添加');
  const item={id:crypto.randomUUID(),name:String(file.name||'学习图片').slice(0,80),data};
  return cleanAttachments([item])[0];
 }catch(e){throw new Error(e.name==='EncodingError'?'无法读取图片，请换一张重试':e.message);}finally{image?.close();}
}
