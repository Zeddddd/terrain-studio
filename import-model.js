import {OBJLoader} from 'three/addons/loaders/OBJLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'

const tick=()=>new Promise(resolve=>setTimeout(resolve,10))
const filePath=f=>f.webkitRelativePath||f.name
const stem=s=>s.replace(/\.[^.]+$/,'')
const safe=s=>s.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,100)||'Model'
function resolveFile(files,parent,ref){
 const parts=filePath(parent).split('/').slice(0,-1)
 for(const k of ref.replaceAll('\\','/').replace(/^"|"$/g,'').split('/')){
  if(k==='..')parts.pop()
  else if(k&&k!=='.')parts.push(k)
 }
 const key=parts.join('/').toLowerCase()
 const exact=files.find(f=>filePath(f).toLowerCase()===key)
 if(exact)return exact
 const matches=files.filter(f=>f.name.toLowerCase()===parts.at(-1)?.toLowerCase())
 if(matches.length!==1)throw Error((matches.length?'资源重名，请选择完整目录：':'缺少关联资源：')+ref)
 return matches[0]
}
async function objScene(files,objs,axis,status){
 const root=new T.Group(),maps=new Map()
 const meta=files.filter(f=>/^metadata\.xml$/i.test(f.name))
 if(meta.length>1)throw Error('检测到多个坐标配置，请选单个项目')
 if(meta.length){
  const xml=new DOMParser().parseFromString(await meta[0].text(),'application/xml')
  if(xml.querySelector('parsererror'))throw Error('metadata.xml 解析失败')
  const origin=xml.querySelector('SRSOrigin')?.textContent.trim().split(/[,\s]+/).map(Number)
  if(origin?.length===3&&origin.every(Number.isFinite))root.userData.SRSOrigin=origin
  if(xml.querySelector('SRS'))root.userData.SRS=xml.querySelector('SRS').textContent.trim()
 }
 for(const [i,file] of objs.entries()){
  status('读取 OBJ '+(i+1)+' / '+objs.length);await tick()
  const group=new OBJLoader().parse(await file.text()),defs=new Map()
  for(const ref of group.materialLibraries){
   const mtl=resolveFile(files,file,ref)
   let def
   for(let line of (await mtl.text()).split(/\r?\n/)){
    const [k,...args]=line.trim().split(/\s+/),v=args.join(' ')
    if(k==='newmtl'){def={};defs.set(v,def)}
    if(!def)continue
    if(k==='Kd')def.color=new T.Color().fromArray(args.map(Number))
    if(k==='d')def.opacity=Number(v)
    if(k.toLowerCase()==='map_kd'){
     if(v.startsWith('-'))throw Error('暂不支持带变换参数的 map_Kd')
     const image=resolveFile(files,mtl,v)
     if(!maps.has(image)){
      const bitmap=await createImageBitmap(image)
      const tex=new T.Texture(bitmap);tex.flipY=false;tex.colorSpace=T.SRGBColorSpace
      tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.needsUpdate=true
      tex.userData.mimeType=image.type==='image/jpeg'?'image/jpeg':'image/png'
      maps.set(image,tex)
     }
     def.map=maps.get(image)
    }
   }
  }
  group.traverse(m=>{
   if(!m.isMesh)return
   const uv=m.geometry.attributes.uv
   if(uv)for(let i=0;i<uv.count;i++)uv.setY(i,1-uv.getY(i))
   const material=a=>{
    if(a.name&&!defs.has(a.name))throw Error('缺少材质定义：'+a.name+'，请连同 MTL 一起导入')
    const d=defs.get(a.name)||{}
    if(d.map&&!uv)throw Error('模型缺少贴图坐标：'+file.name)
    const opts={name:a.name,side:2,vertexColors:!!m.geometry.attributes.color,...d,transparent:d.opacity<1}
    return d.map?new T.MeshBasicMaterial(opts):new T.MeshStandardMaterial(opts)
   }
   m.material=Array.isArray(m.material)?m.material.map(material):material(m.material)
   m.geometry=mergeVertices(m.geometry,1e-6)
   m.userData.tile=objs.length===1&&m.name?m.uuid:filePath(file)
   m.userData.label=objs.length===1&&m.name?m.name:stem(file.name)
  })
  if(axis==='z')group.rotation.x=-Math.PI/2
  root.add(group)
 }
 return root
}
async function glbScene(file){
 const buffer=await file.arrayBuffer(),view=new DataView(buffer)
 if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2)throw Error('请选择 glTF 2.0 二进制 GLB')
 const json=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,view.getUint32(12,true))))
 if([...(json.images||[]),...(json.buffers||[])].some(a=>a.uri&&!/^data:/i.test(a.uri)))throw Error('仅支持内嵌资源的 GLB')
 if(json.animations?.length||json.skins?.length)throw Error('当前支持静态模型，请先移除骨骼和动画')
 const manager=new T.LoadingManager()
 let failed=false
 manager.onError=()=>failed=true
 const g=await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer,'')
 if(failed)throw Error('GLB 内嵌资源解码失败')
 const root=g.scene
 root.traverse(m=>{
  if(!m.isMesh)return
  const owner=g.parser.associations.get(m)?.nodes!=null?m:m.parent
  const extras=owner.userData
  for(const key of ['clipLocalXY','keepOutside'])if(extras[key]!==undefined)root.userData[key]=extras[key]
  for(const key of ['SRS','SRSOrigin','localXYZ']){
   if(extras[key]==null)continue
   if(root.userData[key]!=null&&JSON.stringify(root.userData[key])!==JSON.stringify(extras[key]))throw Error('节点空间参考不一致')
   root.userData[key]=extras[key]
  }
  const tile=/^(Tile_[+-]\d+_[+-]\d+_[+-]\d+)_texture_\d+$/.exec(m.material.name)
  m.userData.tile=tile?.[1]||owner.uuid
  m.userData.label=tile?.[1]||owner.name||m.name
 })
 return root
}
function flatten(root){
 root.updateMatrixWorld(true)
 const parts=[],bounds=new T.Box3(),images=new Set(),labels=new Map()
 let faces=0
 root.traverseVisible(m=>{
  if(m.isLine||m.isPoints||m.isInstancedMesh||m.isSkinnedMesh||m.morphTargetInfluences?.length)throw Error('仅支持普通静态三角网格')
  if(!m.isMesh)return
  const geo=m.geometry,attrs=geo.attributes
  if(!attrs.position)throw Error('缺少顶点坐标')
  const key=m.userData.tile||m.uuid
  if(!labels.has(key))labels.set(key,m.userData.label||stem(key.split('/').at(-1))||'Object')
  const flat=new T.BufferGeometry()
  for(const [name,a] of Object.entries(attrs)){
   if(!/^(position|normal|uv\d*|color|tangent)$/.test(name))continue
   const array=new Float32Array(a.count*a.itemSize)
   for(let i=0;i<a.count;i++)for(let j=0;j<a.itemSize;j++)array[i*a.itemSize+j]=a.getComponent(i,j)
   if(!array.every(Number.isFinite))throw Error('模型含无效数值')
   flat.setAttribute(name,new T.BufferAttribute(array,a.itemSize))
  }
  flat.applyMatrix4(m.matrixWorld)
  const index=geo.index?Uint32Array.from(geo.index.array):Uint32Array.from({length:attrs.position.count},(_,i)=>i)
  if(!index.length||index.length%3||index.some(i=>i>=attrs.position.count))throw Error('三角面索引无效')
  if(m.matrixWorld.determinant()<0){
   for(let i=0;i<index.length;i+=3)[index[i+1],index[i+2]]=[index[i+2],index[i+1]]
   const t=flat.attributes.tangent
   if(t)for(let i=0;i<t.count;i++)t.setW(i,-t.getW(i))
  }
  for(const group of Array.isArray(m.material)?geo.groups:[{start:0,count:index.length}]){
   const mat=Array.isArray(m.material)?m.material[group.materialIndex]:m.material
   const g=new T.BufferGeometry()
   for(const [name,a] of Object.entries(flat.attributes))g.setAttribute(name,a)
   g.setIndex(new T.BufferAttribute(index.subarray(group.start,group.start+group.count),1))
   if(!g.attributes.normal&&!mat.isMeshBasicMaterial)g.computeVertexNormals()
   if(mat.map)images.add(mat.map.image)
   g.computeBoundingBox();bounds.union(g.boundingBox)
   parts.push({key,geometry:g,material:mat});faces+=g.index.count/3
  }
 })
 if(!faces||!Number.isFinite(bounds.getSize(new V()).length())||bounds.getSize(new V()).length()===0)throw Error('未找到有效三角网格')
 return {parts,labels,faces,bounds,images,extras:{...root.userData}}
}
