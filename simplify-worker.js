import {MeshoptSimplifier as simplifier} from 'meshoptimizer'
onmessage=async({data:{idx,pos,uv,goal,lock}})=>{
 try{
  await simplifier.ready
  const flags=lock?['LockBorder','Permissive']:['Permissive']
  const [out]=uv?simplifier.simplifyWithAttributes(idx,pos,3,uv,2,[.1,.1],null,goal,.05,flags):simplifier.simplify(idx,pos,3,goal,.05,flags)
  if(!out.length)return postMessage({skip:true})
  const [map,count]=simplifier.compactMesh(out)
  postMessage({out,map,count},[out.buffer,map.buffer])
 }catch(e){postMessage({error:e.message})}
}

