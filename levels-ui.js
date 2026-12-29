import {levelFiles,liteInputs} from './levels.mjs'
import {reduceTile} from './osgb-lite.mjs'
on('osgb',()=>{
 dialog('OSGB · 层级与贴图','<p>选择含 Data 和 metadata.xml 的项目目录。新建 OSGB 目录。可限制最高精度、缩小贴图或同时使用。降档适用于兼容的 v80 瓦片，仅保留根节点可达的分支。</p><input id=tree type=file webkitdirectory multiple><p id=inventory>尚未选择目录</p><div class=between>保留层级<select id=cap><option value=all>全部保留</option></select></div><p id=capInfo></p><label class=row><input type=checkbox checked id=shrink>压缩内嵌 JPEG</label><div class=between style="margin-top:12px">贴图边长<select id=scale><option value="1">原尺寸</option><option value=".75">75%</option><option selected value=".5">50%</option><option value=".25">25%</option></select></div><p class=between>JPEG 质量 <input id=jpeg type=number min=40 max=100 value=85 style="width:70px;color:#fff;background:#262c31;border:1px solid #58626b;padding:6px;border-radius:4px"></p><button id=startLite class="wide cta" disabled>选择保存位置并生成新目录</button><p id=report></p>')
 const tree=$('tree'),start=$('startLite'),report=$('report'),modal=$('modal'),back=modal.querySelector('button[onclick]')
 const cap=$('cap'),shrink=$('shrink')
 const limits=[0,1,2,3,4,5,6,7]
 function hint(reset=true){
  if(reset)report.textContent=''
  const all=cap.value==='all'
  $('scale').disabled=$('jpeg').disabled=!shrink.checked
  txt('capInfo',all?'保留全部瓦片层级。':cap.value.startsWith('L')?'保留根节点和不超过 '+cap.value+' 的子节点。':'按每块自己的根节点计算，层号可能不同。')
  start.disabled=!valid||(all&&!shrink.checked)
 }
 cap.onchange=shrink.onchange=hint
 $('jpeg').oninput=$('scale').onchange=()=>report.textContent=''
 let files=[],busy=false,stop=false,valid=false,original=0,ignored=0
 tree.onchange=()=>{
  files=Array.from(tree.files)
  const input=liteInputs(files),tiles=input.tiles
  valid=input.valid;ignored=input.ignored
  original=valid?tiles.reduce((s,f)=>s+f.size,input.metadata.size):0
  cap.length=1
  const levels=Array.from(new Set(tiles.map(f=>/_L(\d+)_/i.exec(f.name)?.[1]).filter(Boolean).map(Number))).sort((a,b)=>a-b)
  for(const n of levels)cap.add(new Option('最高 L'+n,'L'+n))
  for(const n of limits)cap.add(new Option(n?'根节点向下 '+n+' 级':'仅保留根节点',String(n)))
  hint()
  txt('inventory',!valid?'请选择完整的 OSGB 项目根目录':tiles.length+' 个 OSGB · 共 '+(original/1e6).toFixed(1)+' MB · 跳过 '+ignored+' 个其他文件。仅输出根目录的 metadata.xml 和 Data 下的 OSGB，不支持外置贴图。')
 }
 const cancel=e=>{if(busy){e.preventDefault();stop=true}}
 modal.addEventListener('cancel',cancel)
 modal.addEventListener('close',()=>modal.removeEventListener('cancel',cancel),{once:true})
 start.onclick=async()=>{
  if(busy){stop=true;return}
  if(!window.showDirectoryPicker){report.textContent='请用桌面版 Edge 或 Chrome 打开';return}
  const limit=cap.value,compress=shrink.checked,stats={kept:0,cut:0,missing:0,skipped:0}
  const scale=+val('scale'),quality=+val('jpeg')/100
  if(compress&&!(quality>=.4&&quality<=1)){report.textContent='质量范围为 40 到 100';return}
  busy=true;stop=false;cap.disabled=shrink.disabled=true;back.disabled=tree.disabled=$('scale').disabled=$('jpeg').disabled=true
  let parent,root,name='Terrain-Lite-'+crypto.randomUUID().slice(0,10),done=0,size=0,count=0,tiles=0
  try{
   parent=await window.showDirectoryPicker({mode:'readwrite'})
   try{await parent.getDirectoryHandle(name);throw Error('目标已存在')}catch(e){if(e.name!=='NotFoundError')throw e}
   root=await parent.getDirectoryHandle(name,{create:true})
   start.textContent='取消处理'
   const dirs=new Map([['',root]])
   const rows=levelFiles(files,limit,stats)
   for await(const {file:f,bytes} of rows){
    if(stop)throw Error('已取消')
    const path=f.webkitRelativePath.split('/').slice(1),leaf=path.pop()
    let dir=root,key=''
    for(const segment of path){
     key+='/'+segment
     if(!dirs.has(key))dirs.set(key,await dir.getDirectoryHandle(segment,{create:true}))
     dir=dirs.get(key)
    }
    let blob=bytes?new Blob([bytes]):f
    if(compress&&/\.osgb$/i.test(leaf)){
     const r=await reduceTile(bytes||new Uint8Array(await f.arrayBuffer()),scale,quality)
     blob=r.blob;count+=r.changed;if(r.changed)tiles++
    }
    const handle=await dir.getFileHandle(leaf,{create:true}),writer=await handle.createWritable()
    try{await writer.write(blob);await writer.close()}catch(e){await writer.abort().catch(()=>{});throw e}
    size+=blob.size
    report.textContent='已处理 '+(++done)+' 个文件 · 已写入 '+(size/1e6).toFixed(2)+' MB'
   }
   if(stop)throw Error('已取消')
   if(original)report.textContent+=' · 缩减 '+((1-size/original)*100).toFixed(1)+'%'
   if(ignored)report.textContent+=' · 跳过 '+ignored+' 个其他文件'
   if(limit!=='all')report.textContent+=' · 保留 '+stats.kept+' 块，省略 '+stats.skipped+' 块，缺失回退 '+stats.missing+' 处'
   if(compress)report.textContent+=' · '+tiles+' 个瓦片文件已优化，共 '+count+' 张贴图'
   report.textContent+='。输出目录 '+name
  }catch(e){
   report.textContent=e.name==='AbortError'?'已取消':e.message
   if(root)try{await parent.removeEntry(name,{recursive:true})}catch{report.textContent+=' · 未完成目录 '+name}
  }finally{
   busy=false;cap.disabled=shrink.disabled=false;back.disabled=tree.disabled=$('scale').disabled=$('jpeg').disabled=false;hint(false);start.textContent='选择保存位置并生成新目录'
  }
 }
})

