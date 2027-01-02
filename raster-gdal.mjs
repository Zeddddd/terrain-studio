import CModule from 'gdal3.js/build/package/gdal3WebAssembly.js'
import {gunzipSync} from 'fflate'
import {pixelTolerance} from './raster-policy.mjs'

function unpack(s){
 const raw=atob(s),bytes=new Uint8Array(raw.length)
 for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
 return gunzipSync(bytes)
}

// The GDAL virtual filesystem lives only for the lifetime of a raster worker.
export async function initEngine({wasm,data}){
 const M=await CModule({
  wasmBinary:unpack(wasm),
  getPreloadedPackage:()=>unpack(data).buffer,
  preRun:[({ENV})=>Object.assign(ENV,{PROJ_LIB:'/usr/share/proj',GDAL_DATA:'/usr/share/gdal',
   GDAL_PAM_ENABLED:'NO',PROJ_NETWORK:'OFF',GDAL_NUM_THREADS:'1',GDAL_CACHEMAX:'48'})],
  printErr:()=>{}
 })
 const {FS}=M
 for(const p of ['/work','/work/tiles','/stage'])FS.mkdir(p)
 M._GDALAllRegister()
 const open=M.cwrap('GDALOpen','number',['string','number'])
 const projection=M.cwrap('GDALGetProjectionRef','string',['number'])
 const translate=M.cwrap('GDALTranslate','number',['string','number','number','number'])
 const build=M.cwrap('GDALBuildVRT','number',['string','number','number','number','number','number'])
 const fail=msg=>{throw Error(msg+' · '+M.UTF8ToString(M._CPLGetLastErrorMsg()).slice(0,190))}
 function check(){
  if(M._CPLGetLastErrorType()>=3)fail('GDAL 处理失败')
 }
 function withFile(path,fn){
  M._CPLErrorReset()
  const ptr=open(path,0)
  if(!ptr)fail('GDAL 无法读取影像')
  try{return fn(ptr)}finally{M._GDALClose(ptr)}
 }
 function strings(args,fn){
  const buf=M._malloc((args.length+1)*4),strings=[]
  try{
   for(const s of args){
    const len=M.lengthBytesUTF8(s)+1,p=M._malloc(len)
    strings.push(p);M.stringToUTF8(s,p,len)
   }
   M.HEAPU32.set([...strings,0],buf/4)
   return fn(buf)
  }finally{for(const p of strings)M._free(p);M._free(buf)}
 }
 function execute(app,args,run){
  M._CPLErrorReset()
  strings(args,argv=>{
   const opts=M['_GDAL'+app+'OptionsNew'](argv,0)
   if(!opts)fail('GDAL 参数无效')
   try{
    const ptr=run(opts)
    if(!ptr)fail('GDAL 生成失败')
    M._GDALClose(ptr);check()
   }finally{M['_GDAL'+app+'OptionsFree'](opts)}
  })
 }
 function verify(path,r,wkt){
  return withFile(path,ptr=>{
   const srs=projection(ptr)
   if(!srs||wkt&&wkt!==srs)throw Error('空间参考缺失或不一致，未执行重投影')
   if(M._GDALGetRasterXSize(ptr)!==r.w||M._GDALGetRasterYSize(ptr)!==r.h||
      M._GDALGetRasterCount(ptr)!==(r.channels??r.bands))throw Error('校验失败，尺寸或波段数不符')
   const buf=M._malloc(48)
   try{
    if(M._GDALGetGeoTransform(ptr,buf)!==0)throw Error('缺少地理定位')
    const gt=M.HEAPF64.slice(buf/8,buf/8+6)
    const expected=[r.x,r.dx,0,r.y,0,-r.dy]
    if(!gt.every((v,i)=>Number.isFinite(v)&&Math.abs(v-expected[i])<=
     Math.max(Math.abs(v)*Number.EPSILON*16,(i<3?r.dx:r.dy)*1e-7)))throw Error('校验失败，分辨率、原点或空间范围不符')
    for(let i=1;i<=M._GDALGetRasterCount(ptr);i++){
     const band=M._GDALGetRasterBand(ptr,i)
     if(r.dtype&&M._GDALGetRasterDataType(band)!==r.dtype)throw Error('校验失败，波段精度不符')
     if('fill' in r){
      const v=M._GDALGetRasterNoDataValue(band,buf),present=M.HEAPU32[buf/4]!==0
      if(r.channels===4?present:!present||!Object.is(Math.fround(v),r.fill))throw Error('校验失败，无数据值不符')
     }
    }
   }finally{M._free(buf)}
   check()
   return srs
  })
 }
 function mount(src){
  const blobs=src.tiles.map((t,i)=>{
   t.path='tiles/t'+String(i+1).padStart(6,'0')+'.tif'
   return {name:t.path.slice(6),data:t.file}
  })
  FS.mount(M.WORKERFS,{blobs},'/work/tiles')
  for(const t of src.tiles)src.wkt=verify('/work/'+t.path,t,src.wkt)
 }
 function createTiff(raw,r,compress,wkt){
  const output='/work/out.tif'
  FS.mount(M.WORKERFS,{blobs:[{name:'in.tif',data:raw}]},'/stage')
  try{
   const args=['-of','GTiff','-co','TILED=YES','-co','BIGTIFF=IF_NEEDED']
   if(compress)args.push('-co','COMPRESS=DEFLATE','-co',r.rgb?'PREDICTOR=2':'PREDICTOR=1')
   withFile('/stage/in.tif',ptr=>execute('Translate',args,opts=>translate(output,ptr,opts,0)))
   verify(output,{...r,dtype:r.rgb?1:6},wkt)
   const node=FS.lookupPath(output).node
   return new Blob([node.contents.subarray(0,node.usedBytes)],{type:'image/tiff'})
  }finally{
   FS.unmount('/stage')
   if(FS.analyzePath(output).exists)FS.unlink(output)
  }
 }
 function createVrt(src,kind){
  const list=src.tiles.filter(t=>t.kind===kind),{dx,dy}=src.info
  let x=Infinity,y=-Infinity,right=-Infinity,bottom=Infinity
  for(const t of list){
   x=Math.min(x,t.x);y=Math.max(y,t.y)
   right=Math.max(right,t.x+dx*t.w);bottom=Math.min(bottom,t.y-dy*t.h)
  }
  const w=Math.ceil((right-x)/dx-pixelTolerance),h=Math.ceil((y-bottom)/dy-pixelTolerance)
  const args=['-strict','-tr',dx,dy,'-te',x,y-h*dy,x+w*dx,y].map(String)
  const output='/work/'+kind+'.vrt'
  try{
   strings(list.map(t=>'/work/'+t.path),paths=>
    execute('BuildVRT',args,opts=>build(output,list.length,0,paths,opts,0)))
   verify(output,{w,h,x,y,dx,dy,bands:list[0].bands},src.wkt)
   const xml=FS.readFile(output,{encoding:'utf8'})
   const refs=new Set([...xml.matchAll(/<SourceFilename relativeToVRT="1">([^<]+)<\/SourceFilename>/g)].map(m=>m[1]))
   if(refs.size!==list.length||list.some(t=>!refs.has(t.path)))throw Error('VRT 校验失败，源图幅引用不完整')
   return new Blob([xml],{type:'application/xml'})
  }finally{if(FS.analyzePath(output).exists)FS.unlink(output)}
 }
 return {mount,createTiff,createVrt}
}
