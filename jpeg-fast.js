const tags=[]
async function lightweightInput(bytes){
 const ranges=jpegRanges(bytes)
 if(!ranges.length||ranges.length>64)return null
 const segments=[],images=[]
 let offset=0
 for(const [start,end] of ranges){
  const i=images.length
  if(!tags[i]){
   // A unique JPEG dimension identifies the original image even if the reader reorders meshes.
   const canvas=new OffscreenCanvas(i+8,3)
   canvas.getContext('2d').fillRect(0,0,i+8,3)
   const blob=await canvas.convertToBlob({type:'image/jpeg'})
   if(blob.type!=='image/jpeg')return null
   tags[i]=new Uint8Array(await blob.arrayBuffer())
  }
  const size=new DataView(new ArrayBuffer(4));size.setUint32(0,tags[i].length,true)
  segments.push(bytes.subarray(offset,start-4),size,tags[i])
  offset=end;images.push(bytes.subarray(start,end))
 }
 return {input:new Uint8Array(await new Blob([...segments,bytes.subarray(offset)]).arrayBuffer()),images}
}
function attachOriginals(all,images){
 const used=new Set()
 for(const mesh of all){
  if(!mesh.image?.length)continue
  const img=mesh.image
  if(img.length<24||img[0]!==137)return false
  const header=new DataView(img.buffer,img.byteOffset,img.byteLength)
  const id=header.getUint32(16)-8
  if(header.getUint32(20)!==3||!images[id])return false
  used.add(id)
  mesh.image=images[id];mesh.jpeg=true
 }
 return used.size===images.length
}
