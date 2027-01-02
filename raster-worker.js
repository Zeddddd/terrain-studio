import {Zip,ZipPassThrough} from 'fflate'
import {inspect,mosaic,geoTiff} from './raster-io.mjs'
import {renderRaster,surface,contours} from './raster-surface.mjs'
import {initEngine} from './raster-gdal.mjs'
import {risks} from './raster-policy.mjs'
import {worldFile,verifyPixels} from './raster-verify.mjs'
let source,engine
const status=message=>postMessage({status:message})

function archive(){
 const chunks=[]
 let bytes=0
 const zip=new Zip((error,chunk)=>{
  if(error)throw error
  bytes+=chunk.length
  if(bytes>4000000000)throw Error('ZIP 超过单包上限，请缩小范围')
  chunks.push(new Blob([chunk]))
 })
 return {
  async add(name,blob){
   const entry=new ZipPassThrough(name)
   zip.add(entry)
   for(let i=0;i<blob.size;i+=4194304){
    const end=i+4194304
    entry.push(new Uint8Array(await blob.slice(i,end).arrayBuffer()),end>=blob.size)
   }
  },
  finish(){zip.end();return new Blob(chunks,{type:'application/zip'})}
 }
}
async function run(q){
 if(q.files){
  source=null
  engine=await initEngine(q.engine)
  source=await inspect(q.files)
  engine.mount(source)
  return {info:source.info}
 }
 const {box,step,mode,layer}=q
 const {w,h,metric,code}=source.info
 const layers=layer==='both'?['DOM','DSM']:[layer]
 if(mode==='vrt'){
  const zip=archive()
  const selected=source.tiles.filter(t=>layers.includes(t.kind))
  if(selected.reduce((s,t)=>s+t.file.size,0)>3990000000)throw Error('VRT 便携包超过 4 GB，请分批选择图幅')
  for(const kind of layers){
   status('GDAL 构建并回读 '+kind+' 虚拟镶嵌…')
   await zip.add(kind+'.vrt',engine.createVrt(source,kind))
  }
  for(const [i,t] of selected.entries()){
   status('保留原始分幅　'+(i+1)+' / '+selected.length)
   await zip.add(t.path,t.file)
  }
  return {blob:zip.finish(),name:'VRT.zip',verified:'VRT 空间参考与 '+selected.length+' 幅引用已校验'}
 }
 if(![box.left,box.top,box.w,box.h,step].every(Number.isSafeInteger)||step<1||
    box.left<0||box.top<0||box.w<1||box.h<1||box.left+box.w>w||box.top+box.h>h)throw Error('请检查裁切范围和采样间隔')
 if(risks(source.info,q).length&&q.authorized!==true)throw Error('严格模式已阻止像元对齐或降采样')
 const read=(kind,scale=step,part=box)=>mosaic(source,kind,part,scale,status)
 if(mode==='preview'){
  const img=await read(layer,Math.max(1,Math.ceil(Math.max(w,h)/1200)))
  return {preview:renderRaster(img).transferToImageBitmap()}
 }
 if(mode==='mesh'||mode==='dxf'){
  if(!metric)throw Error('请先转换为以米为单位的投影坐标系')
  if(mode==='mesh'&&Math.ceil(box.w/step)*Math.ceil(box.h/step)>2200000)throw Error('网格超过 220 万点，请增大采样间隔')
  const grid=await read('DSM')
  if(mode==='dxf')return {blob:contours(grid,q.interval,status),name:'Contours.dxf'}
  const rgb=q.texture?await read('DOM',Math.max(1,Math.ceil(Math.max(box.w,box.h)/4096))):null
  status('生成三维表面…')
  return {mesh:surface(grid,rgb,code)}
 }
 if(mode==='image'){
  const w=Math.ceil(box.w/step),h=Math.ceil(box.h/step)
  if(w*h>135000000||w>30000||h>30000)throw Error('图片过大，请降低分辨率或缩小范围')
  const canvas=renderRaster(await read('DOM'))
  status('编码图片…')
  const blob=await canvas.convertToBlob({type:q.format==='png'?'image/png':'image/jpeg',quality:q.quality/100})
  return {blob,name:'DOM.'+q.format}
 }
 const split=mode==='tiles',size=split?q.side*step:Math.max(box.w,box.h)
 if(!Number.isSafeInteger(size)||split&&(q.side<64||q.side>8192))throw Error('分幅边长范围为 64 至 8192 像素')
 const total=Math.ceil(box.w/size)*Math.ceil(box.h/size)*layers.length
 if(total>10000)throw Error('分幅数量过多，请增大图幅边长')
 const zip=split||layers.length>1||q.sidecars?archive():null
 const verified='GDAL 定位与全部像元校验通过'
 let done=0
 for(const kind of layers){
  for(let j=0;j<box.h;j+=size)for(let i=0;i<box.w;i+=size){
   const part={left:box.left+i,top:box.top+j,w:Math.min(size,box.w-i),h:Math.min(size,box.h-j)}
   const data=await read(kind,step,part)
   status('写入 '+kind+'　'+(++done)+' / '+total)
   const blob=engine.createTiff(geoTiff(data),data,q.compress,source.wkt)
   await verifyPixels(blob,data,status)
   if(!zip)return {blob,name:kind+'.tif',verified}
   const name=split?kind+'/'+kind+'_r'+(j/size+1)+'_c'+(i/size+1)+'.tif':kind+'.tif'
   await zip.add(name,blob)
   if(q.sidecars){
    const stem=name.slice(0,-4)
    await zip.add(stem+'.tfw',new Blob([worldFile(data)]))
    await zip.add(stem+'.prj',new Blob([source.wkt]))
   }
  }
 }
 return {blob:zip.finish(),name:split?'Tiles.zip':layers.join('-')+'.zip',verified}
}
onmessage=async({data})=>{
 try{
  const result=await run(data)
  const m=result.mesh
  const transfer=m?[m.pos.buffer,m.index.buffer,m.uv?.buffer,m.map].filter(Boolean):result.preview?[result.preview]:[]
  postMessage(result,transfer)
 }catch(error){postMessage({error:error.message||'栅格处理失败，请检查文件'})}
}
