const header=[161,14,145,108,69,69,251,26,1,0,0,0,80,0,0,0,0,0,0,0,1,0,0,0,48]
const decoder=new TextDecoder('utf-8',{fatal:true})
const marker=new TextEncoder().encode('osg::PagedLOD')
const matches=(b,i,pat)=>pat.every((v,k)=>b[i+k]===v)
export function branches(bytes){
 if(!matches(bytes,0,header))throw Error('仅支持已验证的 OSGB v80 非压缩流')
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
 const u=i=>v.getUint32(i,true),f=i=>v.getFloat32(i,true),entries=[]
 for(let i=29;i<bytes.length;i++){
  if(bytes[i]!==111||!matches(bytes,i,marker)||u(i-4)!==13)continue
  const fail=()=>{throw Error('不支持的 PagedLOD 结构，偏移 '+i)}
  if(u(i+74)!==1||bytes[i+78]!==1)fail()
  const size=u(i+79)
  if(size===1&&f(i+83)===0&&f(i+87)>1e20&&u(i+99)===1&&u(i+103)===0&&u(i+107)===1)continue
  if(size!==2||f(i+83)!==0||!(f(i+87)>0)||f(i+87)!==f(i+91)||!(f(i+95)>f(i+91))||
     u(i+99)!==1||!matches(bytes,i+103,[0,0,0,1])||u(i+107)!==2||u(i+111)!==0)fail()
  const len=u(i+115),end=i+119+len
  if(!len||len>2048||end+25>=bytes.length||u(end)!==2||bytes[end+20]!==1||u(end+21)!==1)fail()
  const ref=decoder.decode(bytes.subarray(i+119,end))
  if(!/^[^/\\:\x00]+\.osgb$/i.test(ref))fail()
  entries.push({ref,i,end})
  i=end+19
 }
 return entries
}
export function collapse(bytes,remove){
 if(!remove.length)return bytes
 const pieces=[],one=new Uint8Array([1,0,0,0])
 const max=new Uint8Array([255,255,127,127])
 let last=0
 for(const {i,end} of remove){
  // One resident child across the entire pixel range, no external child or second priority.
  pieces.push(bytes.subarray(last,i+79),one,bytes.subarray(i+83,i+87),max,bytes.subarray(i+99,i+107),
    one,bytes.subarray(i+111,i+115),one,bytes.subarray(end+4,end+12))
  last=end+20
 }
 pieces.push(bytes.subarray(last))
 const result=new Uint8Array(pieces.reduce((n,p)=>n+p.length,0))
 let offset=0
 for(const part of pieces){result.set(part,offset);offset+=part.length}
 return result
}
export function liteInputs(files){
 const tiles=[],metadata=[]
 for(const file of files){
  const path=file.webkitRelativePath
  if(!path||path.includes('\\')||path.split('/').some(part=>!part||part==='.'||part==='..'))continue
  if(/^[^/]+\/metadata\.xml$/i.test(path))metadata.push(file)
  else if(/^[^/]+\/data\/(?:[^/]+\/)*[^/]+\.osgb$/i.test(path))tiles.push(file)
 }
 const root=metadata[0]?.webkitRelativePath.split('/')[0]
 const valid=metadata.length===1&&tiles.length>0&&tiles.every(f=>f.webkitRelativePath.startsWith(root+'/'))
 return {tiles,metadata:metadata[0],valid,ignored:files.length-tiles.length-metadata.length}
}
export async function* levelFiles(files,limit,stats){
 const {tiles,metadata,valid}=liteInputs(files)
 if(!valid)throw Error('请选择完整的 OSGB 项目根目录')
 yield {file:metadata}
 if(limit==='all'){
  for(const file of tiles)yield {file}
  return
 }
 const index=new Map(),roots=[],seen=new Set()
 for(const file of tiles){
  const path=file.webkitRelativePath.toLowerCase()
  if(index.has(path))throw Error('瓦片路径重名')
  index.set(path,file)
  if(path.split('/').at(-2)===path.split('/').at(-1).slice(0,-5))roots.push(path)
 }
 if(!roots.length)throw Error('找不到与目录同名的根节点')
 const baseDirs=new Set(roots.map(k=>k.slice(0,k.lastIndexOf('/'))))
 for(const k of index.keys())if(!baseDirs.has(k.slice(0,k.lastIndexOf('/'))))throw Error('存在没有同名根节点的目录，无法安全降档')
 const queue=roots.map(path=>[path,0])
 for(let j=0;j<queue.length;j++){
  const [path,depth]=queue[j]
  if(seen.has(path))continue
  seen.add(path)
  const file=index.get(path)
  const bytes=new Uint8Array(await file.arrayBuffer()),remove=[]
  try{
   for(const item of branches(bytes)){
    const next=path.slice(0,path.lastIndexOf('/')+1)+item.ref.toLowerCase()
    if(next===path||seen.has(next))throw Error('发现循环或跨层共享引用')
    const absolute=String(limit).startsWith('L')
    const level=/_L(\d+)_/i.exec(item.ref)
    if(absolute&&!level)throw Error('无法从名称确定层级，请按相对深度降档')
    const prune=absolute?Number(level[1])>Number(limit.slice(1)):depth>=Number(limit)
    if(prune||!index.has(next)){
     remove.push(item)
     if(!index.has(next))stats.missing++
    }else queue.push([next,depth+1])
   }
  }catch(e){throw Error(file.name+' · '+e.message)}
  stats.cut+=remove.length;stats.kept++
  yield {file,bytes:collapse(bytes,remove)}
 }
 stats.skipped=index.size-seen.size
}
