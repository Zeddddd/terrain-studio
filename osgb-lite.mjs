const signature=[161,14,145,108,69,69,251,26,1,0,0,0,80,0,0,0,0,0,0,0,1,0,0,0,48]
export function jpegRanges(bytes){
 if(signature.some((v,i)=>bytes[i]!==v))return []
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),ranges=[]
 for(let i=41;i+3<bytes.length;i++){
  if(bytes[i]!==255||bytes[i+1]!==216||bytes[i+2]!==255)continue
  const end=i+view.getUint32(i-4,true)
  if(view.getUint32(i-16,false)!==0x2e6a7067||view.getUint32(i-12,true)!==0||view.getUint32(i-8,true)!==1||
     end<=i+4||end>bytes.length||bytes[end-2]!==255||bytes[end-1]!==217)return []
  ranges.push([i,end]);i=end-1
 }
 return ranges
}
export async function reduceTile(bytes,scale,quality){
 const parts=[],ranges=jpegRanges(bytes)
 let start=0,changed=0
 for(const [i,end] of ranges){
  const image=await createImageBitmap(new Blob([bytes.subarray(i,end)],{type:'image/jpeg'}),{imageOrientation:'none'})
  const canvas=new OffscreenCanvas(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)))
  const ctx=canvas.getContext('2d')
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(image,0,0,canvas.width,canvas.height);image.close()
  const jpg=await canvas.convertToBlob({type:'image/jpeg',quality})
  if(jpg.type!=='image/jpeg'||jpg.size>=end-i)continue
  const length=new DataView(new ArrayBuffer(4));length.setUint32(0,jpg.size,true)
  parts.push(bytes.subarray(start,i-4),length,jpg);start=end;changed++
 }
 return {blob:new Blob([...parts,bytes.subarray(start)]),changed}
}
