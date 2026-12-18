async function openOSGB(files,status,sink=null){
 const tiles=files.filter(f=>/\.osgb$/i.test(f.name))
 const root=new T.Group(),meta=files.filter(f=>/^metadata\.xml$/i.test(f.name))
 if(meta.length>1)throw Error('请一次只打开一个 OSGB 项目')
 if(meta.length){
  const xml=new DOMParser().parseFromString(await meta[0].text(),'application/xml')
  const origin=xml.querySelector('SRSOrigin')?.textContent.trim().split(/[,\s]+/).map(Number)
  if(origin?.length===3&&origin.every(Number.isFinite))root.userData.SRSOrigin=origin
  if(xml.querySelector('SRS'))root.userData.SRS=xml.querySelector('SRS').textContent.trim()
 }
 const url=URL.createObjectURL(new Blob([workerCode],{type:'text/javascript'}))
 const worker=new Worker(url)
 const depth=+val('depth'),maxSide=+val('osSide')
 let finish,pending
 const cancel=()=>{pending?.abort();finish?.(Error('导入已取消'))}
 $('modal').addEventListener('close',cancel)
 try{
  const result=await new Promise((resolve,reject)=>{
   finish=reject
   worker.onerror=e=>reject(Error(e.message||'解码器未启动'))
   worker.onmessage=async({data:m})=>{
    if(!$('modal').open)return cancel()
    if(m.flush){
     pending=new AbortController()
     try{await sink.save(root,pending.signal,status);worker.postMessage('continue')}
     catch(e){reject(e)}
     finally{pending.abort();pending=null}
     return
    }
    if(m.error)return reject(Error(m.error))
    if(m.progress)return status('正在解析 '+m.progress)
    if(m.done)return resolve(m)
    try{
     const g=new T.BufferGeometry()
     g.setAttribute('position',new T.BufferAttribute(m.pos,3))
     g.setIndex(new T.BufferAttribute(m.idx,1))
     let material
     if(m.bitmap){
      g.setAttribute('uv',new T.BufferAttribute(m.uv,2))
      const map=new T.Texture(m.bitmap)
      map.colorSpace=T.SRGBColorSpace;map.flipY=false;map.needsUpdate=true;map.userData.mimeType='image/jpeg'
      material=new T.MeshBasicMaterial({map,side:2})
     }else{
      g.computeVertexNormals()
      material=new T.MeshStandardMaterial({side:2,color:m.color?.length?new T.Color().fromArray(m.color):0xbdbdbd})
     }
     const mesh=new T.Mesh(g,material)
     mesh.userData={tile:m.key,label:m.label}
     root.add(mesh)
    }catch(e){reject(e)}
   }
   worker.postMessage({files:tiles,depth,maxSide,stream:!!sink})
  })
  root.userData.osgb={depth,maxSide,filesRead:result.count,fallback:result.fallback}
  return sink?await sink.finish(root.userData.osgb):root
 }finally{worker.terminate();URL.revokeObjectURL(url);$('modal').removeEventListener('close',cancel)}
}
