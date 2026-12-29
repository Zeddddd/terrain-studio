function clippedGeometry(g,edges,keep){
 const channels=Object.entries(g.attributes).filter(([name])=>name!=='position')
 const width=channels.reduce((s,[,a])=>s+a.itemSize,0)
 const data=new Float32Array(width*g.attributes.position.count)
 let offset=0
 for(const [,a] of channels){
  for(let i=0;i<a.count;i++)data.set(a.array.subarray(i*a.itemSize,(i+1)*a.itemSize),i*width+offset)
  offset+=a.itemSize
 }
 const [xyz,attr,index]=cutAttributes(g.attributes.position.array,data,g.index.array,edges,keep,width)
 if(!index.length)return null
 const result=new T.BufferGeometry()
 result.setIndex(new T.BufferAttribute(index,1))
 result.setAttribute('position',new T.BufferAttribute(xyz,3))
 offset=0
 for(const [name,a] of channels){
  const out=new Float32Array(xyz.length/3*a.itemSize)
  for(let i=0;i<xyz.length/3;i++)out.set(attr.subarray(i*width+offset,i*width+offset+a.itemSize),i*a.itemSize)
  result.setAttribute(name,new T.BufferAttribute(out,a.itemSize))
  offset+=a.itemSize
 }
 if(result.attributes.normal)result.normalizeNormals()
 return result
}
async function encodeGLB(groups,extras,options){
 const root=new T.Scene(),sets=[]
 for(const [name,items] of groups){
  const ids=[]
  for(const {geometry,material} of items){
   ids.push(root.children.length)
   root.add(new T.Mesh(geometry,material))
  }
  sets.push({name,ids})
 }
 const buf=await new GLTFExporter().parseAsync(root,{binary:true,terrainQuality:options.quality})
 const size=new DataView(buf).getUint32(12,true)
 const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,20,size)))
 const meshes=sets.map(({name,ids})=>({name,primitives:ids.flatMap(i=>doc.meshes[doc.nodes[i].mesh].primitives)}))
 doc.meshes=meshes;doc.nodes=meshes.map(({name},mesh)=>({name,mesh,extras}))
 doc.scenes[0].nodes=meshes.map((_,i)=>i)
 const bin=new Uint8Array(buf,28+size)
 doc.buffers[0].byteLength=bin.length
 return packGLB(doc,[bin])
}
function genericExport(){
 if(tool)return toast('请先确认裁切范围')
 endComparison()
 const model=active,mode=val('layout'),p=points.slice(),outside=!!$('keep').selectedIndex
 const options=optimization(),obj=val('format')==='OBJ',coordinate=val('coord')
 if(coordinate==='真实坐标'&&!Array.isArray(model.extras.SRSOrigin))return toast('缺少地理原点，无法恢复真实坐标')
 dialog('导出 '+val('format')+' · '+$('layout').selectedOptions[0].textContent,'<p id=summary></p><p>'+coordinate+' · '+(options.enabled?'目标 '+options.target.toLocaleString()+' 面 · '+(options.side?options.side+' px · JPEG '+Math.round(options.quality*100):'无贴图'):'保持网格与贴图尺寸')+'</p><p>边界保护可能使面数高于目标。'+(obj?'OBJ 为 Z 轴向上，输出基础颜色、MTL 和贴图。':'GLB 为 Y 轴向上，贴图内嵌。')+'</p><button id=go class="wide cta">开始导出</button><p id=result class=a></p>')
 txt('summary',model.name+' · '+(p.length?'保留选区'+val('keep'):'全部场地'))
 const run=$('go'),out=$('result')
 run.onclick=async()=>{
  const task=new AbortController(),signal=task.signal,abort=()=>task.abort()
  $('modal').addEventListener('close',abort,{once:true})
  const back=$('modal').querySelector('button[onclick]')
  back.textContent='取消处理';run.disabled=true
  try{
   const edges=p.map(([x,y],i)=>{
    const [a,b]=p[(i+1)%p.length]
    return {left:Math.min(x,a),right:Math.max(x,a),min:Math.min(y,b),max:Math.max(y,b),dist:(u,v)=>(u-x)*(b-y)-(v-y)*(a-x)}
   })
   const groups=new Map(),extras={...model.extras}
   if(model.alignment){
    extras.correction=correctionMeta(model)
    delete extras.clipLocalXY;delete extras.keepOutside
   }
   if(p.length)Object.assign(extras,{clipLocalXY:p.map(([x,z])=>[x,-z]),keepOutside:outside})
   let total=0
   for(const [i,part] of model.parts.entries()){
    if(signal.aborted||!run.isConnected)return
    if(i%5===0){out.textContent='处理网格 '+(i+1)+' / '+model.parts.length;await tick()}
    const source=transformedGeometry(part.geometry,model)
    const geometry=p.length?clippedGeometry(source,edges,(x,z)=>inside([x,z],p)!==outside):source
    if(!geometry)continue
    total+=geometry.index.count/3
    const key=mode==='merged'?'all':part.key
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push({geometry,material:part.material})
   }
   if(!total)throw Error('选区内没有可导出的面，请调整范围')
   const sets=Array.from(groups,([k,items])=>[mode==='merged'?model.name:model.labels.get(k),items])
   const initial=total
   total=await processSets(sets,total,options,signal,s=>out.textContent=s)
   signal.throwIfAborted()
   if(coordinate!=='局部坐标'){
    const shift=coordinate==='中心归零'?center.clone().negate():new T.Vector3(extras.SRSOrigin[0],extras.SRSOrigin[2],-extras.SRSOrigin[1])
    for(const [,parts] of sets)for(const part of parts){
     const g=part.geometry,h=new T.BufferGeometry()
     for(const [k,a] of Object.entries(g.attributes))h.setAttribute(k,k==='position'?a.clone():a)
     h.setIndex(g.index);h.translate(shift.x,shift.y,shift.z);part.geometry=h
    }
    extras.appliedOffset=[shift.x,-shift.z,shift.y]
    if(Array.isArray(extras.SRSOrigin))extras.SRSOrigin=extras.SRSOrigin.map((v,i)=>v-extras.appliedOffset[i])
    if(extras.clipLocalXY)extras.clipLocalXY=extras.clipLocalXY.map(([x,y])=>[x+shift.x,y-shift.z])
   }
   out.textContent='封装文件…';await tick()
   let blob
   if(obj)blob=await encodeOBJ(sets,extras,mode==='tiles',options,signal,s=>out.textContent=s)
   else if(mode==='tiles'){
    const files={}
    for(const [i,set] of sets.entries()){
     if(signal.aborted||!run.isConnected)return
     out.textContent='写入分块 '+(i+1)+' / '+sets.length
     files[String(i+1).padStart(4,'0')+'_'+safe(set[0])+'.glb']=new Uint8Array(await (await encodeGLB([set],extras,options)).arrayBuffer())
    }
    blob=new Blob([zipSync(files,{level:0})],{type:'application/zip'})
   }else blob=await encodeGLB(sets,extras,options)
   if(signal.aborted||!run.isConnected)return
   out.textContent=sets.length+' 个对象 · '+initial.toLocaleString()+' → '+total.toLocaleString()+' 面 · '+(blob.size/1024).toFixed(1)+' KB'
   txt('size',(blob.size/1e6).toFixed(2)+' MB');txt('tri',total.toLocaleString()+' 面');txt('saving',Number(((1-blob.size/model.bytes)*100).toFixed(1))+'%')
   txt('measure','本次导出体积');txt('faceLabel','本次导出面数')
   const url=URL.createObjectURL(blob),ext=obj||mode==='tiles'?'zip':'glb'
   if(ext==='glb'){
    const button=document.createElement('button');button.id='previewResult';button.className='wide'
    button.textContent='预览结果 · 同视角对比';button.onclick=()=>previewResult(blob,model)
    out.after(button)
   }
   run.textContent='下载 '+ext.toUpperCase()
   run.onclick=()=>{const a=document.createElement('a');a.href=url;a.download=safe(model.name)+'-'+mode+'.'+ext;a.click()}
   $('modal').addEventListener('close',()=>setTimeout(()=>URL.revokeObjectURL(url),10000),{once:true})
  }catch(e){out.textContent='导出失败：'+e.message}
  finally{back.textContent='返回工作台';abort();$('modal').removeEventListener('close',abort);run.disabled=false}
 }
}
function sampleFaces(model,matrix){
 const stride=3*Math.max(1,Math.ceil(model.faces/50000)),v=new V(),result=[]
 for(const {geometry:g} of model.parts){
  const pos=g.attributes.position,index=g.index.array
  for(let i=0;i<index.length;i+=stride){
   const a=index[i],b=index[i+1],c=index[i+2]
   v.set((pos.getX(a)+pos.getX(b)+pos.getX(c))/3,(pos.getY(a)+pos.getY(b)+pos.getY(c))/3,(pos.getZ(a)+pos.getZ(b)+pos.getZ(c))/3)
   if(matrix)v.applyMatrix4(matrix)
   result.push([v.x,v.z])
  }
 }
 return result
}
function applyModel(model){
 endComparison()
 const old=new Set()
 for(const [m,mat] of meshes){
  let parent=m
  while(parent.parent&&parent.parent!==scene)parent=parent.parent
  old.add(parent);m.geometry.dispose()
  for(const tex of Object.values(mat))if(tex?.isTexture){tex.dispose();tex.image?.close?.()}
  mat.dispose()
 }
 old.forEach(m=>scene.remove(m))
 meshes.length=0;active=model;samples=sampleFaces(model);enableScene(true)
 const {bounds,labels,images,faces,extras}=model
 const span=bounds.getSize(new V())
 bounds.getCenter(center);model.rawBounds=bounds.clone();txt('levelStatus','');grid.visible=false
 for(const {geometry,material} of model.parts){
  const mesh=new T.Mesh(geometry,material)
  scene.add(mesh);meshes.push([mesh,material])
 }
 const size=model.bytes>1e6?(model.bytes/1e6).toFixed(2)+' MB':(model.bytes/1024).toFixed(1)+' KB'
 txt('projectName',model.name);txt('sourceKind',model.kind+' · '+labels.size+' 个分块')
 txt('headline',model.kind==='OSGB'?'OSGB · 读取 '+extras.osgb.filesRead+' 个文件':'本地模型');txt('inputSize',size);txt('bytes',size);txt('inputFaces',faces.toLocaleString());txt('textures',images.size+' 张')
 txt('srs',extras.SRS||'未知');txt('east',span.x.toFixed(2)+' m');txt('north',span.z.toFixed(2)+' m')
 txt('origin',Array.isArray(extras.SRSOrigin)?'原点 · '+extras.SRSOrigin.join(', '):'未识别地理原点')
 document.querySelector('aside .bar').nextElementSibling.hidden=true
 document.querySelector('aside .bar').nextElementSibling.style.display='none'
 document.querySelector('aside .bar').style.display='none'
 $('coord').selectedIndex=0
 $('clear').click();show(0);fit();update()
}
on('importModel',()=>{
 dialog('打开本地模型','<p>选择静态 GLB、OBJ 与关联资源，或含 Data 和 metadata.xml 的 OSGB 目录。OBJ 按米读取。</p><div class=between>OBJ 向上轴<select id=axis><option value=z>Z 轴 · 航测</option><option value=y>Y 轴</option></select></div><p class=between>OSGB 读取深度<select id=depth><option value=0>仅根节点</option><option value=1>向下 1 级</option><option value=2 selected>向下 2 级</option><option value=3>向下 3 级</option><option value=4>向下 4 级</option><option value=5>向下 5 级</option><option value=32>最细可用层级</option></select></p><p class=between>OSGB 读取贴图上限<select id=osSide><option>256</option><option selected>512</option><option>1024</option><option>2048</option><option value=99999>原图</option></select></p><p>读取精度也限制导出精度。大项目先用浅层，最细层级建议先选单块。关闭窗口取消读取。</p><p class=row><button id=pickFiles>选择文件</button><button id=pickFolder>选择项目文件夹</button></p><p><label><input type=checkbox id=direct> OBJ / OSGB 大目录直接分块写入 GLB</label></p><p id=directHint hidden>跳过视窗校正和选区，按局部坐标逐块输出。右侧面数上限按每个 OBJ 或根瓦片计算，完成后生成报告。</p><button hidden id=writeNow class=cta>选择输出位置并开始</button><input hidden id=imports type=file multiple><input hidden id=folder type=file webkitdirectory multiple><p id=loadInfo class=a>也可将文件拖入三维视窗。浏览器版请先用小范围数据试转。</p>')
 $('direct').onchange=()=>{$('directHint').hidden=!$('direct').checked;$('writeNow').hidden=true}
 on('pickFiles',()=>$('imports').click());on('pickFolder',()=>$('folder').click())
 for(const id of ['imports','folder'])$(id).onchange=e=>{const files=Array.from(e.target.files);e.target.value='';loadFiles(files)}
})
async function loadFiles(files){
 const info=$('loadInfo'),status=s=>{if(!info.isConnected||!$('modal').open)throw Error('操作已取消');info.textContent=s}
 if(!files.length||info.dataset.busy)return
 info.dataset.busy='1'
 try{
  $('writeNow').hidden=true
  const glbs=files.filter(f=>/\.glb$/i.test(f.name)),objs=files.filter(f=>/\.obj$/i.test(f.name))
  const osg=files.some(f=>/\.osgb$/i.test(f.name))
  if(osg&&(glbs.length||objs.length))throw Error('请单独选择 OSGB 目录')
  if(!osg&&(glbs.length>1||glbs.length&&objs.length||!glbs.length&&!objs.length))throw Error('请选择单个 GLB 或一组 OBJ 及其资源')
  $('writeNow').hidden=true
  if($('direct').checked){
   if(!osg&&!objs.length)throw Error('分块直写请选择 OSGB 或 OBJ 目录')
   const start=$('writeNow')
   start.hidden=false;status('已选 '+files.length+' 个文件，点击上方按钮选择保存目录。')
   start.onclick=async()=>{
    if(info.dataset.busy)return
    const back=$('modal').querySelector('button[onclick]')
    back.textContent='取消处理'
    info.dataset.busy='1';start.disabled=true
    let sink
    try{
     sink=await streamFolder()
     if(!info.isConnected||!$('modal').open)throw Error('已取消')
     status('开始读取…')
     status(osg?await openOSGB(files,status,sink):await writeObjTiles(files,objs,status,sink))
    }catch(e){
     info.textContent=e.name==='AbortError'?'已取消':e.message
     if(sink)await sink.cleanup().catch(()=>info.textContent='请检查保存目录中的未完成文件')
    }finally{back.textContent='返回工作台';delete info.dataset.busy;start.disabled=false}
   }
   return
  }
  if((objs.length>1||osg&&(+val('depth')>=4||+val('osSide')>1024))&&files.reduce((n,f)=>n+f.size,0)>5e8&&!info.dataset.warned){
   info.dataset.warned='1'
   status('大目录全量预览可能耗尽内存。建议勾选分块写入，再选择目录。若仍需全量读取，请再次选择。')
   return
  }
  status('正在读取模型…');await tick()
  if(!info.isConnected||!$("modal").open)return
  const root=osg?await openOSGB(files,status):glbs.length?await glbScene(glbs[0]):await objScene(files,objs,val('axis'),status)
  if(!info.isConnected||!$("modal").open)return
  const model=flatten(root)
  model.name=osg?(files[0].webkitRelativePath.split('/')[0]||'OSGB'):glbs.length?stem(glbs[0].name):objs.length===1?stem(objs[0].name):objs[0].webkitRelativePath.split('/')[0]||'OBJ'
  model.kind=osg?'OSGB':glbs.length?'GLB':'OBJ';model.bytes=files.reduce((s,f)=>s+f.size,0)
  applyModel(model);$('modal').close();toast('已载入 '+model.name+' · '+model.faces.toLocaleString()+' 面'+(osg?' · 回退 '+model.extras.osgb.fallback+' 处':''))
 }catch(e){info.textContent='无法导入：'+e.message}
 finally{delete info.dataset.busy}
}
view.ondragover=e=>e.preventDefault()
view.ondrop=e=>{e.preventDefault();if(!editing&&!$('importModel').disabled){$('importModel').click();loadFiles(Array.from(e.dataTransfer.files))}}
