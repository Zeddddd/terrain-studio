import {fromBlob} from 'geotiff'

// Independent of the GDAL encoder. Compare decoded values including edges and NoData.
export async function verifyPixels(blob,r,status){
 const image=await (await fromBlob(blob)).getImage()
 const {w,h,channels,data,rgb}=r
 if(image.getWidth()!==w||image.getHeight()!==h||image.getSamplesPerPixel()!==channels||
    image.getBitsPerSample()!==(rgb?8:32)||image.getSampleFormat()!==(rgb?1:3))
  throw Error('校验失败，波段类型或尺寸不一致')
 const rows=Math.max(1,Math.min(512,Math.floor(4194304/w)))
 for(let y=0;y<h;y+=rows){
  const end=Math.min(h,y+rows)
  const pixels=await image.readRasters({window:[0,y,w,end],interleave:true})
  if(pixels.length!==(end-y)*w*channels)throw Error('校验失败，像元数量不一致')
  const base=y*w*channels
  for(let i=0;i<pixels.length;i++){
   if(!Object.is(pixels[i],data[base+i]))throw Error('校验失败，'+(rgb?'颜色':'高程')+'值不一致，已阻止下载')
  }
  status('校验'+(rgb?'影像':'高程')+'像元　'+Math.round(end/h*100)+'%')
 }
}

export function worldFile({x,y,dx,dy}){
 // World files reference the center of the upper-left pixel.
 return [dx,0,0,-dy,x+dx/2,y-dy/2].join('\r\n')+'\r\n'
}
