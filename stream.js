async function streamFolder(){
 if(!window.showDirectoryPicker)throw Error('分块直写需要桌面版 Edge 或 Chrome')
 const parent=await window.showDirectoryPicker({mode:'readwrite'})
 const name='Terrain-GLB-'+crypto.randomUUID().slice(0,12)
 try{await parent.getDirectoryHandle(name);throw Error('目录重名')}catch(e){if(e.name!=='NotFoundError')throw e}
 const dir=await parent.getDirectoryHandle(name,{create:true})
 let count=0,bytes=0,faces=0
 const log=[]
 async function write(path,blob){
  const file=await dir.getFileHandle(path,{create:true})
  const dst=await file.createWritable()
  try{await dst.write(blob);await dst.close()}catch(e){await dst.abort().catch(()=>{});throw e}
 }
 return {
  async save(root,signal,status){
   const options=optimization(),parts=root.children.map(({geometry,material})=>({geometry,material}))
   const n=parts.reduce((a,p)=>a+p.geometry.index.count/3,0)
   const label=root.children[0].userData.label
   const sets=[[label,parts]]
   const f=await processSets(sets,n,options,signal,status)
   signal.throwIfAborted()
   const blob=await encodeGLB(sets,{...root.userData},options)
   signal.throwIfAborted()
   const path=String(count+1).padStart(4,'0')+'_'+safe(label)+'.glb'
   await write(path,blob)
   log.push({path,sourceFaces:n,faces:f,bytes:blob.size})
   faces+=f;bytes+=blob.size;count++
   for(const m of root.children){m.geometry.dispose();m.material.map?.image.close();m.material.dispose()}
   root.clear()
   status('已写入 '+count+' 块，共 '+(bytes/1e6).toFixed(1)+' MB')
  },
  async finish(stats){
   await write('report.json',new Blob([JSON.stringify({...stats,faces,bytes,tiles:log},null,2)]))
   return '已写入 '+name+' · '+count+' 个 GLB · '+faces.toLocaleString()+' 面 · '+(bytes/1e6).toFixed(2)+' MB · 回退 '+stats.fallback+' 处'
  },
  async cleanup(){await parent.removeEntry(name,{recursive:true})}
 }
}
let comparison=null
function endComparison(){
 if(!comparison)return
 scene.remove(comparison)
 comparison.traverse(m=>{
  if(!m.isMesh)return
  m.geometry.dispose()
  for(const t of Object.values(m.material))if(t?.isTexture){t.image?.close?.();t.dispose()}
  m.material.dispose()
 })
 comparison=null
 for(const [m] of meshes)m.visible=true
 $('compare').hidden=$('downloadPreview').hidden=true;$('downloadPreview').onclick=null
 render()
}
on('compare',()=>{
 if(!comparison)return
 comparison.visible=!comparison.visible
 for(const [m] of meshes)m.visible=!comparison.visible
 txt('compare',comparison.visible?'查看原始模型':'查看导出结果')
 render()
})
async function previewResult(blob,model){
 const modal=$('modal'),button=$('previewResult')
 button.disabled=true
 try{
  const output=await glbScene(new File([blob],'result.glb'))
  if(!button.isConnected||!modal.open||model!==active)return
  endComparison()
  comparison=output
  const offset=output.children[0]?.userData.appliedOffset
  if(offset)output.position.set(-offset[0],-offset[2],offset[1])
  scene.add(output)
  for(const [m] of meshes)m.visible=false
  $('compare').hidden=$('downloadPreview').hidden=false
  $('downloadPreview').onclick=()=>{
   const link=document.createElement('a'),url=URL.createObjectURL(blob)
   link.href=url;link.download=safe(model.name)+'-result.glb';link.click()
   setTimeout(()=>URL.revokeObjectURL(url),10000)
  }
  txt('compare','查看原始模型')
  modal.close();render()
  toast('当前显示导出结果，点击上方按钮同视角对比')
 }catch(e){txt('result','预览失败：'+e.message)}
 finally{button.disabled=false}
}
async function writeObjTiles(files,objs,status,sink){
 const axis=val('axis'),modal=$('modal'),task=new AbortController()
 let tile
 const cancel=()=>{task.abort();tile?.abort()}
 modal.addEventListener('close',cancel)
 try{
  for(const [i,file] of objs.entries()){
   task.signal.throwIfAborted()
   tile=new AbortController()
   const report=s=>status('OBJ '+(i+1)+' / '+objs.length+' · '+(s.startsWith('读取 OBJ')?file.name:s))
   const root=await objScene(files,[file],axis,report)
   task.signal.throwIfAborted()
   const model=flatten(root),group=new T.Group()
   group.userData=model.extras
   for(const part of model.parts){
    const mesh=new T.Mesh(part.geometry,part.material)
    mesh.userData.label=stem(file.name)
    group.add(mesh)
   }
   try{await sink.save(group,tile.signal,report)}finally{tile.abort()}
  }
  task.signal.throwIfAborted()
  return await sink.finish({filesRead:objs.length,fallback:0,format:'OBJ'})
 }finally{modal.removeEventListener('close',cancel)}
}
