import {fromBlob} from 'geotiff'
import {pixelTolerance} from './raster-policy.mjs'

export async function inspect(files){
 const tiles=[]
 for(const file of files){
  const image=await (await fromBlob(file)).getImage()
  const dir=image.getFileDirectory(),keys=image.getGeoKeys()
  const tag=k=>dir.getValue(k)
  const scale=tag('ModelPixelScale'),tie=tag('ModelTiepoint')
  if(!keys||!scale||tie?.length!==6||tag('ModelTransformation')||!(scale[0]>0&&scale[1]>0))
   throw Error('请选择包含坐标系、像元尺寸和定位信息的北向 GeoTIFF')
  const w=image.getWidth(),h=image.getHeight(),bands=image.getSamplesPerPixel()
  const bits=image.getBitsPerSample(),type=image.getSampleFormat()
  const ycbcr=tag('PhotometricInterpretation')===6&&bands===3
  const color=(bands===3||bands===4)&&bits===8&&type===1&&(tag('PhotometricInterpretation')===2||ycbcr)
  if(bands===4&&![1,2].includes(tag('ExtraSamples')?.[0]))throw Error('四通道影像须包含透明度通道')
  if(!color&&!(bands===1&&tag('PhotometricInterpretation')===1&&(type===3&&bits===32||[1,2].includes(type)&&bits===16)))
   throw Error('支持 8 位 RGB / RGBA 正射影像与单通道 Float32 或 16 位高程')
  if(![1,5,7,8,32946,32773].includes(tag('Compression')||1))throw Error('暂不支持此 TIFF 压缩方式')
  const dx=scale[0],dy=scale[1],point=keys.GTRasterTypeGeoKey===2 ? 0.5 : 0
  const x=tie[3]-(tie[0]+point)*dx,y=tie[4]+(tie[1]+point)*dy
  if(![x,y,dx,dy].every(Number.isFinite)||!w||!h)throw Error('影像范围无效')
  const code=keys.ProjectedCSTypeGeoKey
  const metric=keys.GTModelTypeGeoKey===1&&keys.ProjLinearUnitsGeoKey===9001
  const crs=code&&code!==32767?'EPSG:'+code:JSON.stringify(keys)
  const nodata=image.getGDALNoData()
  const kind=color?'DOM':'DSM'
  tiles.push({file,image,w,h,dx,dy,x,y,point,kind,metric,crs,code,nodata,bands,ycbcr,associated:tag('ExtraSamples')?.[0]===1,
   geo:[tag('GeoKeyDirectory'),tag('GeoDoubleParams'),tag('GeoAsciiParams')]})
 }
 if(!tiles.length)throw Error('未找到 TIFF 文件')
 // Anchor the grid on a full tile. Narrow edge tiles may have fractional offsets.
 const ref=tiles.reduce((a,b)=>a.w*a.h>=b.w*b.h?a:b)
 const {dx,dy,metric,code,crs}=ref
 let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity
 for(const tile of tiles){
  if(tile.crs!==crs||Math.abs(tile.dx/dx-1)*tile.w>pixelTolerance||Math.abs(tile.dy/dy-1)*tile.h>pixelTolerance)
   throw Error('坐标系或分辨率不一致，请分开处理或先重投影')
  const col=(tile.x-ref.x)/dx,row=(ref.y-tile.y)/dy
  tile.left=Math.round(col);tile.top=Math.round(row)
  tile.shift=Math.hypot((col-tile.left)*dx,(row-tile.top)*dy)
  tile.offset=Math.hypot(col-tile.left,row-tile.top)
  l=Math.min(l,tile.left);t=Math.min(t,tile.top)
  r=Math.max(r,tile.left+tile.w);b=Math.max(b,tile.top+tile.h)
 }
 for(const tile of tiles){tile.left-=l;tile.top-=t}
 const info={w:r-l,h:b-t,dx,dy,metric,code,rects:tiles.map(({left,top,w,h,kind,shift,offset})=>({left,top,w,h,kind,shift,offset}))}
 if(![info.w,info.h].every(n=>Number.isSafeInteger(n)&&n<=2147483647))throw Error('范围无效')
 return {tiles,info,x:ref.x+l*dx,y:ref.y-t*dy}
}

export async function mosaic(source,kind,box,step,status){
 const {tiles,info}=source
 const w=Math.ceil(box.w/step),h=Math.ceil(box.h/step),rgb=kind==='DOM'
 const list=tiles.filter(t=>t.kind===kind)
 if(!list.length)throw Error('缺少 '+kind)
 if(w*h>160000000)throw Error('单层超过 1.6 亿像素，请缩小范围、降低分辨率或重新分幅')
 // Keep valid black RGB pixels distinct from uncovered areas.
 const channels=rgb?(list.every(t=>t.bands===3&&t.nodata===0)?3:4):1
 const fill=rgb?0:list.every(t=>Object.is(t.nodata,list[0].nodata))?Math.fround(list[0].nodata??NaN):NaN
 const data=rgb?new Uint8Array(w*h*channels):new Float32Array(w*h).fill(fill)
 const xs=Int32Array.from({length:w},(_,i)=>box.left+Math.min(box.w-1,i*step+Math.floor(step/2)))
 const ys=Int32Array.from({length:h},(_,i)=>box.top+Math.min(box.h-1,i*step+Math.floor(step/2)))
 for(const [i,tile] of list.entries()){
  const {image,left,top,bands,nodata}=tile
  const missing=Math.fround(nodata??NaN)
  if(left>=box.left+box.w||top>=box.top+box.h||left+tile.w<=box.left||top+tile.h<=box.top)continue
  const start=(o,n)=>Math.max(0,Math.floor((o-n)/step))
  let x0=start(left,box.left),y0=start(top,box.top)
  let x1=Math.min(w,Math.ceil((left+tile.w-box.left)/step)),y1=Math.min(h,Math.ceil((top+tile.h-box.top)/step))
  while(x0<x1&&xs[x0]<left)x0++
  while(y0<y1&&ys[y0]<top)y0++
  while(x1>x0&&xs[x1-1]>=left+tile.w)x1--
  while(y1>y0&&ys[y1-1]>=top+tile.h)y1--
  if(x1<=x0||y1<=y0)continue
  const x=xs[x0]-left,end=xs[x1-1]-left+1
  const stride=Math.max(1,Math.floor(4194304/(end-x)/step))
  for(let row=y0;row<y1;row+=stride){
   const stop=Math.min(y1,row+stride),y=ys[row]-top
   status('读取 '+kind+'　'+(i+1)+' / '+list.length+'　'+Math.round((stop-y0)/(y1-y0)*100)+'%')
   const window=[x,y,end,ys[stop-1]-top+1]
   const src=tile.ycbcr?await image.readRGB({window,interleave:true}):await image.readRasters({window,interleave:true})
   for(let j=row;j<stop;j++){
    const off=(ys[j]-top-y)*(end-x)-left-x
    for(let k=x0;k<x1;k++){
     const p=(off+xs[k])*bands,q=j*w+k
     if(rgb){
      if(bands===4&&!src[p+3]||src[p]===nodata&&src[p+1]===nodata&&src[p+2]===nodata)continue
      const dest=channels*q
      data[dest]=src[p];data[dest+1]=src[p+1];data[dest+2]=src[p+2]
      if(channels===4){
       const a=bands===4?src[p+3]:255
       data[dest+3]=a
       if(tile.associated&&a<255)for(let k=0;k<3;k++)data[dest+k]=Math.min(255,Math.round(src[p+k]*255/a))
      }
     }else if(Number.isFinite(src[p])&&src[p]!==missing){
      data[q]=src[p]
     }
    }
   }
  }
 }
 return {data,w,h,rgb,channels,fill,dx:info.dx*step,dy:info.dy*step,
  centerX:i=>(xs[i]-box.left+.5)*info.dx,centerY:j=>(ys[j]-box.top+.5)*info.dy,
  x:source.x+box.left*info.dx,y:source.y-box.top*info.dy,ref:list[0]}
}

const ascii=s=>new TextEncoder().encode(s.replace(/\0+$/,'')+'\0')
// Uncompressed in-memory staging dataset for GDALTranslate. No canvas or RGB conversion.
export function geoTiff(r){
 const {w,h,rgb,data,ref,fill,x,y,dx,dy,channels}=r
 const bytes=rgb?channels:4,rows=Math.max(1,Math.min(h,Math.floor(2097152/(w*bytes))))
 const strips=[],offsets=new Uint32Array(Math.ceil(h/rows))
 for(let i=0;i<h;i+=rows){
  strips.push(new Uint8Array(data.buffer,i*w*bytes,Math.min(rows,h-i)*w*bytes))
 }
 const fields=[]
 const short=(id,...a)=>fields.push([id,3,new Uint16Array(a)])
 const long=(id,n)=>fields.push([id,4,new Uint32Array([n])])
 const dbl=(id,...a)=>fields.push([id,12,new Float64Array(a)])
 long(256,w);long(257,h)
 short(258,...Array(channels).fill(rgb?8:32))
 short(259,1);short(262,rgb?2:1)
 fields.push([273,4,offsets]);short(277,channels);long(278,rows)
 fields.push([279,4,Uint32Array.from(strips,s=>s.length)])
 short(284,1)
 if(channels===4)short(338,2)
 short(339,...Array(channels).fill(rgb?1:3))
 dbl(33550,dx,dy,0);dbl(33922,0,0,0,x+ref.point*dx,y-ref.point*dy,0)
 fields.push([34735,3,new Uint16Array(ref.geo[0])])
 if(ref.geo[1])fields.push([34736,12,new Float64Array(ref.geo[1])])
 if(ref.geo[2])fields.push([34737,2,ascii(ref.geo[2])])
 if(channels!==4)fields.push([42113,2,ascii(String(fill))])
 const align=n=>Math.ceil(n/8)*8
 const start=align(14+12*fields.length)
 const header=new Uint8Array(start+fields.reduce((s,[,,a])=>s+(a.byteLength>4?align(a.byteLength):0),0))
 let cursor=header.length
 for(const [i,s] of strips.entries()){offsets[i]=cursor;cursor+=s.length}
 const v=new DataView(header.buffer)
 header.set([73,73,42,0,8,0,0,0]);v.setUint16(8,fields.length,true)
 cursor=start
 fields.forEach(([id,type,a],i)=>{
  const at=10+12*i
  v.setUint16(at,id,true);v.setUint16(at+2,type,true);v.setUint32(at+4,a.length,true)
  const raw=new Uint8Array(a.buffer,a.byteOffset,a.byteLength)
  if(raw.length<=4)header.set(raw,at+8)
  else{v.setUint32(at+8,cursor,true);header.set(raw,cursor);cursor+=align(raw.length)}
 })
 return new Blob([header,...strips],{type:'image/tiff'})
}
