function optimization(){
 const enabled=$('optimize').checked
 return {enabled,target:enabled?Math.max(1,Math.round(+val('count')*10000)):Infinity,side:enabled?+val('res'):Infinity,quality:enabled?+val('quality')/100:.92,lock:$('lock').checked}
}
function makeSimplifier(signal){
 const url=URL.createObjectURL(new Blob([simplifyCode],{type:'text/javascript'}))
 const worker=new Worker(url)
 const close=()=>{worker.terminate();URL.revokeObjectURL(url)}
 signal.addEventListener('abort',close,{once:true})
 return async(g,ratio,lock)=>{
  const goal=Math.max(3,Math.floor(g.index.count/3*ratio)*3)
  if(goal>=g.index.count)return g
  const result=await new Promise((resolve,reject)=>{
   const cancel=()=>reject(Error('已取消'))
   signal.addEventListener('abort',cancel,{once:true})
   worker.onerror=e=>reject(Error(e.message))
   worker.onmessage=({data})=>{signal.removeEventListener('abort',cancel);data.error?reject(Error(data.error)):resolve(data)}
   worker.postMessage({idx:new Uint32Array(g.index.array),pos:g.attributes.position.array,uv:g.attributes.uv?.array,goal,lock})
  })
  if(result.skip)return g
  const {out,map,count}=result,geo=new T.BufferGeometry()
  geo.setIndex(new T.BufferAttribute(count<65535?new Uint16Array(out):out,1))
  for(const [k,a] of Object.entries(g.attributes)){
   const d=a.itemSize,v=new Float32Array(count*d)
   for(let i=0;i<map.length;i++)if(map[i]<count)for(let j=0;j<d;j++)v[map[i]*d+j]=a.array[i*d+j]
   geo.setAttribute(k,new T.BufferAttribute(v,d))
  }
  return geo
 }
}
async function processSets(sets,total,options,signal,status){
 const ratio=Math.min(1,options.target/total),reduce=ratio<1?makeSimplifier(signal):null
 const materials=new Map(),maps=new Map(),parts=sets.flatMap(s=>s[1])
 let faces=0
 for(const [i,part] of parts.entries()){
  signal.throwIfAborted()
  if(i%4===0){status('优化 '+(i+1)+' / '+parts.length);await tick();signal.throwIfAborted()}
  if(reduce)part.geometry=await reduce(part.geometry,ratio,options.lock)
  faces+=part.geometry.index.count/3
  const src=part.material
  if(!materials.has(src)){
   const mat=src.clone()
   for(const [key,tex] of Object.entries(src)){
    if(!tex?.isTexture)continue
    if(!options.side){mat[key]=null;continue}
    if(!maps.has(tex)){
     const t=tex.clone(),image=tex.image
     const scale=Math.min(1,options.side/Math.max(image.width,image.height))
     if(scale<1){
      const resized=await createImageBitmap(image,{resizeWidth:Math.max(1,Math.round(image.width*scale)),resizeHeight:Math.max(1,Math.round(image.height*scale)),resizeQuality:'high'})
      t.source=new T.Source(resized)
      signal.addEventListener('abort',()=>resized.close(),{once:true})
     }
     if(key==='map'&&options.enabled&&!src.transparent&&!src.alphaTest&&!src.alphaHash)t.userData.mimeType='image/jpeg'
     maps.set(tex,t)
    }
    mat[key]=maps.get(tex)
   }
   materials.set(src,mat)
  }
  part.material=materials.get(src)
 }
 return faces
}
async function encodeOBJ(sets,extras,split,options,signal,status){
 const files={},encoder=new TextEncoder(),images=new Map()
 const batches=split?sets.map(s=>[s]):[sets]
 for(const [b,batch] of batches.entries()){
  const base=split?'tile_'+String(b+1).padStart(4,'0'):'model'
  let mtl='',vertex=1,uv=1,id=0
  const blocks=[]
  let text='mtllib '+base+'.mtl\n'
  function line(s){
   text+=s+'\n'
   if(text.length>1048576){blocks.push(encoder.encode(text));text=''}
  }
  for(const [name,parts] of batch){
   line('o '+safe(name).replace(/[\r\n#]/g,'_'))
   for(const {geometry:g,material:m} of parts){
    signal.throwIfAborted();status('写入 OBJ · '+base+' · '+(id+1));await tick()
    const mat='mat_'+(++id),a=g.attributes.position,t=g.attributes.uv,idx=g.index.array
    mtl+='newmtl '+mat+'\nKd '+m.color.toArray().join(' ')+'\nd '+m.opacity+'\n'
    if(m.map&&t){
     const img=m.map.image
     if(!images.has(img)){
      const canvas=new OffscreenCanvas(img.width,img.height)
      const ctx=canvas.getContext('2d')
      if(m.map.flipY){ctx.translate(0,img.height);ctx.scale(1,-1)}
      ctx.drawImage(img,0,0)
      const jpeg=m.map.userData.mimeType==='image/jpeg'
      const path='textures/map_'+(images.size+1)+(jpeg?'.jpg':'.png')
      const blob=await canvas.convertToBlob({type:jpeg?'image/jpeg':'image/png',quality:options.quality})
      files[path]=new Uint8Array(await blob.arrayBuffer());images.set(img,path)
     }
     mtl+='map_Kd '+images.get(img)+'\n'
    }
    mtl+='\n'
    for(let i=0;i<a.count;i++)line('v '+a.getX(i)+' '+(-a.getZ(i))+' '+a.getY(i))
    if(t)for(let i=0;i<t.count;i++)line('vt '+t.getX(i)+' '+(1-t.getY(i)))
    line('usemtl '+mat)
    const ref=i=>String(vertex+i)+(t?'/'+(uv+i):'')
    for(let i=0;i<idx.length;i+=3)line('f '+ref(idx[i])+' '+ref(idx[i+1])+' '+ref(idx[i+2]))
    vertex+=a.count;if(t)uv+=t.count
   }
  }
  files[base+'.obj']=new Uint8Array(await new Blob([...blocks,text]).arrayBuffer())
  files[base+'.mtl']=encoder.encode(mtl)
 }
 files['coordinates.json']=encoder.encode(JSON.stringify({...extras,axis:'Z-up',units:'m'},null,2))
 if(Array.isArray(extras.SRSOrigin)&&extras.SRSOrigin.length===3&&extras.SRSOrigin.every(Number.isFinite)&&/^EPSG:\d+$/.test(extras.SRS)){
  files['metadata.xml']=encoder.encode('<ModelMetadata><SRS>'+extras.SRS+'</SRS><SRSOrigin>'+extras.SRSOrigin.join(',')+'</SRSOrigin></ModelMetadata>')
 }
 signal.throwIfAborted()
 return new Blob([zipSync(files,{level:0})],{type:'application/zip'})
}
