async function decodeProject({files,depth,maxSide,stream}){
 const normalize=s=>{
  const parts=[]
  for(const part of s.replaceAll('\\','/').split('/')){
   if(!part||part==='.')continue
   if(part==='..'){if(!parts.length)throw Error('引用越界');parts.pop()}
   else parts.push(part)
  }
  return parts.join('/').toLowerCase()
 }
 const table=new Map(files.map(f=>[normalize(f.webkitRelativePath||f.name),f]))
 if(table.size!==files.length)throw Error('存在重名 OSGB 文件')
 const roots=[...table.keys()].filter(k=>k.split('/').at(-2)===k.split('/').at(-1).slice(0,-5))
 if(!roots.length&&files.length===1)roots.push(...table.keys())
 if(!roots.length)throw Error('未找到与瓦片目录同名的根节点，请选择完整 Data 目录')
 let record,source,count=0,fallback=0,faces=0,fast=0
 const wasm=await Module({locateFile:s=>s,wasmBinary:Uint8Array.fromBase64?Uint8Array.fromBase64(binary):Uint8Array.from(atob(binary),c=>c.charCodeAt(0)),host:{
  read:async()=>source,
  reference:(dir,name)=>{record.current={ref:dir+'/'+name,meshes:[]};record.branches.push(record.current)},
  mesh:m=>{if(m.paged&&record.current)record.current.meshes.push(m);else record.fixed.push(m)}
 }})
 async function walk(key,level,visited){
  if(!table.has(key)||visited.has(key))return null
  visited.add(key)
  const raw=new Uint8Array(await table.get(key).arrayBuffer())
  const lite=await lightweightInput(raw)
  let node
  async function parse(data){
   source=data
   node=record={fixed:[],branches:[]}
   return await wasm.ccall('convert_resource','number',['string'],[key.split('/').at(-1)],{async:true})
  }
  if(lite&&!await parse(lite.input)&&attachOriginals([...node.fixed,...node.branches.flatMap(b=>b.meshes)],lite.images))fast++
  else if(await parse(raw))return null
  count++
  const out=node.fixed
  for(const {ref,meshes} of node.branches){
   let child=null
   if(level<depth||!meshes.length){
    const path=normalize(key.slice(0,key.lastIndexOf('/')+1)+ref)
    if(level<32)child=await walk(path,level+1,visited)
    if(!child?.length)fallback++
   }
   if(child?.length)out.push(...child)
   else if(meshes.length)out.push(...meshes)
   else throw Error('缺少子节点且无备用网格：'+ref)
  }
  return out
 }
 for(const [i,key] of roots.entries()){
  const list=await walk(key,0,new Set())
  if(!list?.length)throw Error('根节点无法解码：'+key)
  const label=table.get(key).name.slice(0,-5)
  for(const m of list){
   const pos=new Float32Array(m.positions.length)
   for(let j=0;j<pos.length;j+=3){pos[j]=m.positions[j];pos[j+1]=m.positions[j+2];pos[j+2]=-m.positions[j+1]}
   const transfer=[pos.buffer,m.indices.buffer]
   if(m.uv)transfer.push(m.uv.buffer)
   let bitmap
   if(m.image?.length&&m.uv){
    bitmap=m.jpeg?await createImageBitmap(new Blob([m.image],{type:'image/jpeg'}),{imageOrientation:'flipY',colorSpaceConversion:'none'}):await createImageBitmap(new Blob([m.image],{type:'image/png'}))
    const ratio=maxSide/Math.max(bitmap.width,bitmap.height)
    if(ratio<1){
     const scaled=await createImageBitmap(bitmap,{resizeWidth:Math.max(1,Math.round(bitmap.width*ratio)),resizeHeight:Math.max(1,Math.round(bitmap.height*ratio)),resizeQuality:'high'})
     bitmap.close();bitmap=scaled
    }
    transfer.push(bitmap)
   }
   faces+=m.indices.length/3
   postMessage({key,label,pos,idx:m.indices,uv:m.uv,bitmap,color:m.color},transfer)
  }
  if(stream)await new Promise(resolve=>{self.onmessage=()=>resolve();postMessage({flush:true})})
  postMessage({progress:(i+1)+' / '+roots.length+' 块 · '+count+' 个文件 · '+faces.toLocaleString()+' 面'})
 }
 postMessage({done:true,count,fallback,fast})
}
onmessage=e=>decodeProject(e.data).catch(e=>postMessage({error:e.message||String(e)}))

