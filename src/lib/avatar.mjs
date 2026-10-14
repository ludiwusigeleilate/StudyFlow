export const AVATAR_LIMIT=100000;
export function validAvatar(value){
 return typeof value==='string'&&value.length<=AVATAR_LIMIT&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}
export async function prepareAvatar(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('请选择 JPG、PNG 或 WebP 图片。');
 if(file.size>5*1024*1024)throw new Error('图片需小于 5 MB，请换一张较小的图片。');
 let img;
 try{
  img=await createImageBitmap(file);
  if(!img.width||!img.height||img.width*img.height>25000000)throw new Error('图片尺寸过大，请使用普通头像图片。');
  const canvas=document.createElement('canvas');canvas.width=160;canvas.height=160;
  const context=canvas.getContext('2d');context.fillStyle='#ffffff';context.fillRect(0,0,160,160);
  const edge=Math.min(img.width,img.height);
  context.drawImage(img,(img.width-edge)/2,(img.height-edge)/2,edge,edge,0,0,160,160);
  const result=canvas.toDataURL('image/jpeg',.85);
  if(!validAvatar(result))throw new Error('头像处理失败，请换一张图片。');
  return result;
 }catch(error){throw new Error(error?.name==='EncodingError'?'无法读取图片，请换一张。':error?.message||'无法读取图片，请换一张。');}
 finally{img?.close();}
}
