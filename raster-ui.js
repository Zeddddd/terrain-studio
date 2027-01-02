import {risks} from './raster-policy.mjs'
function openSurface(m,bytes){
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.BufferAttribute(m.pos,3))
 geometry.setIndex(new T.BufferAttribute(m.index,1))
 let material
 if(m.map){
  geometry.setAttribute('uv',new T.BufferAttribute(m.uv,2))
  const tex=new T.Texture(m.map)
  tex.flipY=false;tex.colorSpace=T.SRGBColorSpace;tex.needsUpdate=true
  material=new T.MeshBasicMaterial({map:tex,side:2})
 }else{
  geometry.computeVertexNormals()
  material=new T.MeshStandardMaterial({color:0xc8d6df,side:2})
 }
 geometry.computeBoundingBox()
 const extras={SRSOrigin:m.origin}
 if(m.code&&m.code!==32767)extras.SRS='EPSG:'+m.code
 applyModel({name:'Surface',kind:'DSM',bytes,parts:[{key:'surface',geometry,material}],bounds:geometry.boundingBox.clone(),
  images:new Set(m.map?[m.map]:[]),labels:new Map([['surface','Surface']]),faces:m.index.length/3,extras})
}

function setupRaster(){
 const ui=$('raster'),stage=$('rtStage'),canvas=$('rtMap'),ctx=canvas.getContext('2d')
 const go=$('rtRun'),mode=$('rtMode'),layer=$('rtLayer'),label=s=>txt('rtStatus',s)
 let worker,info,files=[],ignored=0,busy=false,pending=null,preview=null,dragStart=null
 const num=id=>$(id).valueAsNumber
 const full=()=>({left:0,top:0,w:info.w,h:info.h})
 const crop=()=>({left:num('rtX'),top:num('rtY'),w:num('rtW'),h:num('rtH')})
 const available=kind=>info?.rects.some(t=>t.kind===kind)
 const previewLayer=()=>layer.value==='both'?'DOM':layer.value
 function settings(){
  return {box:crop(),step:num('rtStep'),mode:mode.value,layer:layer.value,
   texture:$('rtTexture').checked,sidecars:$('rtSidecars').checked,authorized:$('rtAllow').checked}
 }
 function draw(){
  if(!info||!ui.open)return
  const scale=Math.min((stage.clientWidth-24)/info.w,(stage.clientHeight-24)/info.h)
  const w=Math.max(1,Math.round(scale*info.w)),h=Math.max(1,Math.round(scale*info.h))
  canvas.style.width=w+'px';canvas.style.height=h+'px'
  canvas.width=w*2;canvas.height=h*2
  ctx.scale(2,2)
  ctx.fillStyle='#20292e';ctx.fillRect(0,0,w,h)
  const sx=w/info.w,sy=h/info.h
  if(preview)ctx.drawImage(preview,0,0,w,h)
  else for(const t of info.rects){
   if(t.kind!==previewLayer())continue
   const x=t.left*sx,y=t.top*sy,a=t.w*sx,b=t.h*sy
   ctx.fillStyle=t.kind==='DOM'?'#285047':'#28455e';ctx.fillRect(x,y,a,b)
   ctx.strokeStyle='#7e9eab';ctx.strokeRect(x,y,a,b)
  }
  const c=mode.value==='vrt'?full():crop(),x=c.left*sx,y=c.top*sy,a=c.w*sx,b=c.h*sy
  ctx.beginPath();ctx.rect(0,0,w,h);ctx.rect(x,y,a,b)
  ctx.fillStyle='#080c119d';ctx.fill('evenodd')
  ctx.lineWidth=2;ctx.strokeStyle='#71e2bf';ctx.strokeRect(x,y,a,b)
 }
 new ResizeObserver(draw).observe(stage)
 function writeCrop(c){
  $('rtX').value=c.left;$('rtY').value=c.top;$('rtW').value=c.w;$('rtH').value=c.h
  refresh()
 }
 function clearPreview(){preview?.close();preview=null}
 function clearOutput(){
  if(pending)URL.revokeObjectURL(pending.url)
  pending=null
 }
 function refresh(reset=true,allowChanged=false){
  if(reset&&!allowChanged)$('rtAllow').checked=false
  if(reset){clearOutput();if(info&&!busy)label('准备就绪')}
  const m=mode.value,mesh=m==='mesh',dxf=m==='dxf',image=m==='image',tiles=m==='tiles'
  const rgb=available('DOM'),height=available('DSM'),vrt=m==='vrt'
  for(const opt of mode.options)opt.disabled=!!info&&(opt.value==='image'?!rgb:['mesh','dxf'].includes(opt.value)&&!height)
  $('rtSideRow').hidden=!tiles;$('rtImageRow').hidden=!image
  $('rtQualityRow').hidden=!image||val('rtFormat')!=='jpg'
  $('rtIntervalRow').hidden=!dxf;$('rtTexRow').hidden=!mesh
  $('rtCompRow').hidden=$('rtSidecarsRow').hidden=mesh||dxf||image||vrt
  $('rtBounds').hidden=vrt
  canvas.style.cursor=vrt?'default':'crosshair'
  layer.disabled=mesh||dxf||image||busy
  for(const opt of layer.options)opt.disabled=opt.value==='both'?!(rgb&&height):!available(opt.value)
  $('rtTexture').disabled=!rgb||busy
  $('rtPreview').disabled=busy||!info||vrt
  $('rtFull').disabled=busy||!info||vrt
  $('rtFiles').disabled=$('rtFolder').disabled=busy
  ui.querySelector('.rtRight').inert=busy||!info
  txt('rtPreview',preview?'查看分幅':previewLayer()==='DSM'?'预览高程':'预览影像')
  txt('rtRun',busy?'取消处理':pending?'下载 '+pending.name:vrt?'生成 VRT 便携包':mesh?'生成并打开模型':image?'生成图片':dxf?'生成等高线':tiles?'生成分幅 ZIP':layer.value==='both'?'生成双图层 ZIP':$('rtSidecars').checked?'生成 GeoTIFF 包':'生成 GeoTIFF')
  go.disabled=!busy&&!info
  txt('rtNote',mesh?'生成后替换工作台中的模型，再选择 GLB 或 OBJ 导出。网格跳过无效高程点，贴图最长边为 4096 像素。':dxf?'按地表高程生成带 Z 值的 DXF 线段，使用原投影坐标。':image?'普通图片不带地理定位。PNG 的空白区域透明，JPEG 的空白区域为黑色。':(tiles?'图幅边长按输出像素计算，边缘保留实际尺寸。':'每个图层合并为一幅，双图层打包下载。')+'保留地理定位，按最近邻采样。')
  $('rtGuard').hidden=true
  $('rtAllow').disabled=busy
  if(vrt)txt('rtNote','原始 TIFF 原样放入 tiles 文件夹，VRT 使用相对路径引用。解压整个 ZIP 后打开 .vrt。源文件保留原始定位，虚拟视图按统一网格显示。')
  if(!info){txt('rtSize','');return}
  txt('rtTip',(vrt?'保留全部原始分幅，不裁切或重写像元。':'拖动框选范围，或输入原图像素。预览仅用于查看。')+(ignored?'仅使用 DOM、DSM 目录，忽略其他 TIFF '+ignored+' 幅。':''))
  if(vrt){draw();return}
  const c=crop(),step=num('rtStep')
  const ok=Object.values(c).every(Number.isSafeInteger)&&c.left>=0&&c.top>=0&&c.w>0&&c.h>0&&c.left+c.w<=info.w&&c.top+c.h<=info.h&&Number.isInteger(step)&&step>0&&step<=Math.max(c.w,c.h)
  const w=Math.ceil(c.w/step),h=Math.ceil(c.h/step)
  txt('rtSize',ok?w+' × '+h+(info.metric?'　'+Number((step*info.dx).toPrecision(6))+' m/px':' px')+(mesh?'　≤ '+(w*h/10000).toFixed(1)+' 万点':''):'请检查范围和采样间隔')
  const warnings=ok?risks(info,settings()):[]
  $('rtGuard').hidden=!warnings.length
  txt('rtWarning',warnings.join('。'))
  go.disabled=!busy&&(!ok||warnings.length>0&&!$('rtAllow').checked)
  if(!busy&&!pending&&ok&&warnings.length&&!$('rtAllow').checked)label('处理已暂停。请确认上方提示，或选择 VRT 保留原始分幅。')
  draw()
 }
 function setMode(){
  const m=mode.value
  if(m==='mesh'||m==='dxf')layer.value='DSM'
  if(m==='image')layer.value='DOM'
  const c=crop()
  $('rtStep').value=Math.max(1,Math.ceil(Math.max(c.w,c.h)/(m==='mesh'?850:m==='dxf'?1400:Infinity)))
  clearPreview();refresh()
 }
 function stop(){worker?.terminate();worker=null;busy=false;dragStart=null}
 function reset(){
  stop();clearOutput();clearPreview();info=null;files=[]
  $('rtAllow').checked=false
  canvas.hidden=true;$('rtEmpty').hidden=false
  txt('rtCount','尚未选择栅格');mode.value='merge';layer.value='DOM'
  txt('rtTip','支持带定位信息的北向 GeoTIFF。相邻图幅须使用相同坐标系和分辨率。')
  refresh(false);label('请选择数据')
 }
 function send(q){
  busy=true;refresh(false);label('正在处理…')
  worker.postMessage(q)
 }
 function load(input){
  const all=input.filter(f=>/\.tiff?$/i.test(f.name))
  const grouped=all.filter(f=>/^[^/]+\/(?:DOM|DSM)\//i.test(f.webkitRelativePath))
  if(!all.length){label('没有找到 TIFF 文件');return}
  reset();files=grouped.length?grouped:all;ignored=all.length-files.length
  const url=URL.createObjectURL(new Blob([rasterCode],{type:'text/javascript'}))
  worker=new Worker(url);URL.revokeObjectURL(url)
  worker.onerror=e=>{reset();label('栅格读取失败 · '+e.message)}
  worker.onmessage=({data:d})=>{
   if(d.status){label(d.status);return}
   busy=false
   if(d.error){refresh(false);label(d.error);return}
   if(d.info){
    info=d.info
    const count=k=>info.rects.filter(t=>t.kind===k).length
    const dom=count('DOM'),dsm=count('DSM')
    layer.value=dom&&dsm?'both':dom?'DOM':'DSM'
    $('rtTexture').checked=!!dom
    $('rtStep').value=1
    txt('rtCount',[dom?'DOM '+dom+' 幅':'',dsm?'DSM '+dsm+' 幅':'',info.w+' × '+info.h].filter(Boolean).join('　'))
    $('rtEmpty').hidden=true;canvas.hidden=false;writeCrop(full());return
   }
   if(d.preview){clearPreview();preview=d.preview;refresh(false);label('预览已生成');return}
   if(d.mesh){
    try{openSurface(d.mesh,files.reduce((s,f)=>s+f.size,0));ui.close();toast('已载入三维表面，可在工作台导出 GLB 或 OBJ')}
    catch(e){refresh(false);label(e.message)}
    return
   }
   clearOutput();pending={name:d.name,url:URL.createObjectURL(d.blob)}
   const size=d.blob.size
   refresh(false);label((d.verified||'已生成')+'　'+(size<1048576?(size/1024).toFixed(1)+' KB':(size/1048576).toFixed(2)+' MB'))
  }
  send({files,engine:{wasm:$('gdal-wasm').textContent,data:$('gdal-data').textContent}})
 }
 on('rasterOpen',()=>{
  if(editing||tool||drag)return toast('请先完成或取消校正和裁切')
  releaseSpace();releasePan();ui.showModal();refresh(false)
 })
 ui.addEventListener('keydown',e=>e.stopPropagation())
 ui.addEventListener('close',reset)
 on('rtClose',()=>ui.close())
 for(const [button,id] of [['rtFolder','rtTree'],['rtFiles','rtInput'],['rtBrowse','rtTree']]){
  on(button,()=>{if(!busy)$(id).click()})
  $(id).onchange=e=>{const list=Array.from(e.target.files);e.target.value='';if(list.length)load(list)}
 }
 ui.ondragover=e=>e.preventDefault()
 ui.ondrop=e=>{e.preventDefault();if(!busy)load(Array.from(e.dataTransfer.files))}
 mode.onchange=setMode;layer.onchange=()=>{clearPreview();refresh()}
 for(const el of ui.querySelectorAll('.rtRight input,#rtFormat'))el.oninput=()=>refresh()
 $('rtAllow').oninput=()=>refresh(true,true)
 on('rtFull',()=>writeCrop(full()))
 on('rtPreview',()=>{
  if(preview){clearPreview();refresh(false);return}
  send({mode:'preview',layer:previewLayer(),box:full(),step:1})
 })
 function pixel(e){
  const b=canvas.getBoundingClientRect()
  return [Math.max(0,Math.min(info.w,Math.round((e.clientX-b.left)*info.w/b.width))),
   Math.max(0,Math.min(info.h,Math.round((e.clientY-b.top)*info.h/b.height)))]
 }
 canvas.onpointerdown=e=>{
  if(!busy&&!e.button&&mode.value!=='vrt'){dragStart=pixel(e);canvas.setPointerCapture(e.pointerId)}
 }
 canvas.onpointermove=e=>{
  if(!dragStart||busy)return
  const [a,b]=dragStart,[x,y]=pixel(e)
  if(a!==x&&b!==y)writeCrop({left:Math.min(a,x),top:Math.min(b,y),w:Math.abs(a-x),h:Math.abs(b-y)})
 }
 canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=()=>{dragStart=null}
 on('rtRun',()=>{
  if(busy){
   const keep=info?files:null,old=crop(),step=num('rtStep'),m=mode.value,l=layer.value
   if(!keep){reset();label('已取消');return}
   const skipped=ignored,texture=$('rtTexture').checked
   load(keep)
   ignored=skipped
   worker.addEventListener('message',({data})=>{
    if(data.info){mode.value=m;layer.value=l;$('rtTexture').checked=texture;$('rtStep').value=step;writeCrop(old);label('已取消')}
   },{once:true})
   return
  }
  if(pending){
   const a=document.createElement('a');a.href=pending.url;a.download=pending.name;a.click();return
  }
  if(mode.value==='image'&&val('rtFormat')==='jpg'&&!($('rtQuality').checkValidity()&&num('rtQuality')>0))return label('JPEG 质量范围为 1 至 100')
  send({...settings(),format:val('rtFormat'),
   side:num('rtSide'),interval:num('rtInterval'),quality:num('rtQuality'),
   compress:$('rtCompress').checked})
 })
 reset()
}
setupRaster()
