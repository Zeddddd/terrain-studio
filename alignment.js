import {localXYZ,rotateAt,solveTilt,verticalLines} from './tilt.mjs'
const identity=new T.Matrix4(), upAxis=new V(0,1,0)
let editing=null
const markerLayer=$('referenceMarks')
const angleKeys=['X','Y','Z']
for(const [i,key] of angleKeys.entries()){
 const row=document.createElement('div')
 row.innerHTML='<label for="deg'+i+'">'+key+'°</label><input aria-label="'+key+' 轴微调" type="range" min="-15" max="15" step="0.01" id="slide'+i+'"><input id="deg'+i+'" type="number" step="0.01" min="-180" max="180">'
 $('angles').append(row)
 for(const id of ['slide','deg']){
  $(id+i).oninput=e=>{
   if(!editing||!Number.isFinite(e.target.valueAsNumber)||Math.abs(e.target.valueAsNumber)>180){$('applyTilt').disabled=true;return}
   editing.dirty=false;editing.angles[i]=e.target.valueAsNumber
   previewTilt(false,id==='deg'?i:-1)
  }
  $(id+i).onchange=()=>{if(editing)previewTilt(false)}
 }
}
function locateMeshes(matrix){
 for(const [m] of meshes){
  m.matrixAutoUpdate=false;m.matrix.copy(matrix);m.matrixWorldNeedsUpdate=true
 }
}
function correctionMeta(model){
 const state=model.alignment
 if(!state)return undefined
 return {axis:'Z-up',order:'XYZ fixed axes',degrees:state.angles,pivot:localXYZ(state.pivot)}
}
function transformedGeometry(g,model){
 if(!model.alignment)return g
 const h=new T.BufferGeometry()
 h.setIndex(g.index)
 for(const [k,a] of Object.entries(g.attributes))h.setAttribute(k,['position','normal','tangent'].includes(k)?a.clone():a)
 return h.applyMatrix4(model.alignment.matrix)
}
function refreshPlacement(state){
 active.alignment=state
 const mat=state?.matrix||identity
 locateMeshes(mat)
 const box=active.bounds,v=new V()
 samples=sampleFaces(active,state?.matrix)
 if(!state)box.copy(active.rawBounds)
 else{
  box.makeEmpty()
  for(const {geometry:g} of active.parts){
   const pos=g.attributes.position
   for(let j=0;j<pos.count;j++)box.expandByPoint(v.fromBufferAttribute(pos,j).applyMatrix4(mat))
  }
 }
 box.getCenter(center)
 const span=box.getSize(new V())
 txt('east',span.x.toFixed(2)+' m');txt('north',span.z.toFixed(2)+' m')
 txt('levelStatus',state?'已校正 · '+state.angles.map(n=>n.toFixed(2)+'°').join(' / '):'')
 if(points.length||past.length){points=[];past=[];start('')}
 update();render()
}
function resetPlacement(){
 if(active?.alignment)refreshPlacement(null)
}
function savedRefs(kind){
 return kind==='plane'?editing.plane:editing.vertical
}
function choosePivot(){
 const s=editing
 if(s.pivotType==='first')return savedRefs(s.kind)[0]
 if(s.pivotType==='pick')return s.custom
 return s.origin
}
function needsPivot(s){return s.pivotType==='pick'&&!s.custom}
function canApplyTilt(){
 return !!choosePivot()&&!editing.original&&!editing.dirty&&editing.angles.every(v=>Number.isFinite(v)&&Math.abs(v)<=180)
}
function openAlignment(){
 if(!active||editing)return
 if(tool||drag)return toast('请先完成或取消当前裁切')
 releasePan();releaseSpace()
 endComparison()
 const state=active.alignment
 editing={origin:active.rawBounds.getCenter(new V()),dirty:false,kind:state?.kind||'vertical',angles:state?.angles.slice()||[0,0,0],
  vertical:state?.vertical.slice()||[],plane:state?.plane.slice()||[],pivotType:state?.pivotType||'center',
  matrix:state?.matrix||identity,custom:state?.custom,original:false,blocked:[],down:null}
 for(const id of ['rect','poly','clear','keep','dxf','crop','review','reset','importModel','osgb','rasterOpen','alignOpen']){
  if(!$(id).disabled){editing.blocked.push(id);$(id).disabled=true}
 }
 $('alignPanel').hidden=false;document.body.classList.add('aligning')
 $('pivotType').value=editing.pivotType
 scene.add(grid)
 changeKind(editing.kind)
}
function closeAlignment(apply){
 const s=editing
 if(!s||(apply&&!canApplyTilt()))return
 const pivot=choosePivot()?.clone()
 const next=apply&&s.angles.some(v=>Math.abs(v)>1e-10)?{angles:s.angles.slice(),kind:s.kind,pivot,matrix:rotateAt(s.angles,pivot),
  vertical:s.vertical,plane:s.plane,custom:s.custom,pivotType:s.pivotType}:null
 const different=!(next?.matrix||identity).equals(active.alignment?.matrix||identity)
 for(const id of s.blocked)$(id).disabled=false
 markerLayer.replaceChildren();scene.remove(grid);grid.visible=false
 editing=null;$('alignPanel').hidden=true;document.body.classList.remove('aligning')
 txt('hint','左键旋转 · 右键平移 · 滚轮缩放')
 if(apply&&different){
  refreshPlacement(next)
  toast(next?'已校正全部分块，请核对位置和红线':'已恢复导入时的方向')
 }else{
  if(apply)active.alignment=next
  locateMeshes(active.alignment?.matrix||identity);render()
 }
 // A fit around a distant preview pivot can leave the restored model off screen.
 const shown=s.original?identity:s.matrix
 if(!shown.equals(active.alignment?.matrix||identity)){
  const screen=center.clone().project(cam)
  if(Math.max(Math.abs(screen.x),Math.abs(screen.y),Math.abs(screen.z))>1)fit(cam.getWorldDirection(new V()).y<-.999)
 }
}
function changeKind(kind){
 const s=editing
 if(s.kind!==kind)s.dirty=kind!=='manual'&&savedRefs(kind).length>0
 if(s.pivotType==='first'&&kind==='manual'){
  s.custom=choosePivot()?.clone()
  s.pivotType='pick'
 }
 s.kind=kind
 $('pivotType').value=s.pivotType
 $('pivotType').options[1].disabled=kind==='manual'
 for(const b of $('alignModes').children)b.classList.toggle('active',b.dataset.kind===kind)
 $('pickOptions').hidden=kind==='manual'
 txt('alignGuide',kind==='vertical'?'沿同一竖直棱边点选上下两端。每两点一条线，可继续添加多条线联合校正。':kind==='plane'?'在已知水平的同一表面选至少三个不共线的点，尽量分散。':'按场地坐标绕 X、Y、Z 轴依次旋转。Z 轴朝上，输入框可精调至 0.01°。')
 previewTilt(false)
}
function drawReferences(){
 if(!editing)return
 const s=editing,w=view.clientWidth,h=view.clientHeight
 const project=p=>{const a=p.clone().project(cam);return [(a.x+1)*w/2,(1-a.y)*h/2]}
 const marks=[]
 const line=(a,b,color,dash='')=>marks.push('<line x1="'+a[0]+'" y1="'+a[1]+'" x2="'+b[0]+'" y2="'+b[1]+'" stroke="'+color+'" stroke-width="2" stroke-dasharray="'+dash+'"/>')
 const pin=(p,t,color)=>marks.push('<circle cx="'+p[0]+'" cy="'+p[1]+'" r="5" fill="'+color+'" stroke="#102128" stroke-width="2"/><text x="'+(p[0]+9)+'" y="'+(p[1]-7)+'" fill="'+color+'" font-size="13" stroke="#10181b" stroke-width="3" paint-order="stroke">'+t+'</text>')
 const refs=s.kind==='manual'?[]:savedRefs(s.kind)
 const m=s.original?identity:s.matrix
 const pivot=choosePivot()
 if(pivot&&$('guides').checked){
  const dy=active.bounds.getSize(new V()).length()*.4
  line(project(pivot.clone().addScaledVector(upAxis,-dy)),project(pivot.clone().addScaledVector(upAxis,dy)),'#f9c477','5 4')
 }
 if(pivot)pin(project(pivot),'基点','#f9c477')
 let prev
 refs.forEach((v,i)=>{
  const p=v.clone().applyMatrix4(m),screen=project(p)
  if(i&&(s.kind==='plane'||i%2)){
   line(project(prev),screen,'#6df5cd')
   if(s.kind==='vertical'&&$('guides').checked)line(project(prev),project(prev.clone().setY(p.y)),'#ffcf75','4 4')
  }
  pin(screen,i+1,'#86ffda')
  prev=p
 })
 markerLayer.innerHTML=marks.join('')
}
function previewTilt(original=false,except=-1){
 const s=editing
 s.original=original
 const refs=savedRefs(s.kind),pivot=choosePivot()
 // Keep the last preview still while the user selects a missing pivot.
 if(pivot)s.matrix=rotateAt(s.angles,pivot)
 locateMeshes(original?identity:s.matrix)
 $('before').classList.toggle('active',original)
 txt('before',original?'返回预览':'对比原始')
 $('pivotType').value=s.pivotType
 $('repick').hidden=s.pivotType!=='pick'||!pivot
 txt('pivotInfo',pivot?localXYZ(pivot).map(n=>n.toFixed(3)).join(' / ')+' m':needsPivot(s)?'点击模型表面指定固定点':'请先选取参考点')
 grid.visible=!!pivot&&$('guides').checked
 if(pivot)grid.position.copy(pivot)
 grid.scale.setScalar(active.rawBounds.getSize(new V()).length()/(s.pivotType==='center'?8000:4000))
 s.angles.forEach((v,i)=>{
  if(except!==i)$('deg'+i).value=Number(v.toFixed(6))
  $('slide'+i).value=v
 })
 const vertical=s.kind==='vertical',manual=s.kind==='manual'
 const pending=vertical&&refs.length%2
 const ready=vertical?refs.length>=2&&!pending:refs.length>=3
 $('solve').disabled=!ready;$('refUndo').disabled=$('refClear').disabled=!refs.length
 $('applyTilt').disabled=!canApplyTilt()
 const msg=[]
 if(!manual){
  if(vertical){
   for(let i=0;i+1<refs.length;i+=2){
    const d=refs[i+1].clone().sub(refs[i]).normalize()
    const angle=v=>T.MathUtils.radToDeg(Math.acos(Math.min(1,Math.abs(v.y)))).toFixed(2)+'°'
    msg.push('线 '+(i/2+1)+'　'+angle(d)+' → '+angle(d.transformDirection(s.matrix)))
   }
   if(pending)msg.push('再选一个端点')
  }else{
   msg.push('已选 '+refs.length+' 点')
   if(ready){
    const ys=refs.map(p=>p.clone().applyMatrix4(s.matrix).y)
    msg.push('预览高差 '+(Math.max(...ys)-Math.min(...ys)).toFixed(3)+' m')
   }
  }
 }
 txt('refInfo',msg.join('\n')||'尚未选点')
 $('refInfo').scrollTop=$('refInfo').scrollHeight
 txt('solve',vertical&&refs.length>2?'多线联合校正':'计算并预览')
 const warnings=[]
 if(s.dirty&&ready)warnings.push('参考点已更改，请重新计算。')
 if(points.length)warnings.push('应用新的角度会清除当前裁切范围。')
 if(active.extras.SRS||active.extras.SRSOrigin)warnings.push('校正会改变位置，请复核地理配准。')
 if(s.kind==='vertical'&&ready){
  try{
   const lines=verticalLines(refs),dir=lines.reduce((a,v)=>a.add(v),new V()).normalize()
   if(lines.some(d=>d.angleTo(dir)>Math.PI/180))warnings.push('参考线方向差异超过 1°，请核对选点或局部变形。')
  }catch(e){warnings.push(e.message)}
 }
 txt('alignWarning',warnings.join(' '))
 txt('hint',original?'原始模型 · 返回预览后可选点':needsPivot(s)?'点选基点':manual?'拖动旋转视图 · 滚轮缩放':'单击取点 · 拖动旋转 · 右键平移 · 滚轮缩放')
 render()
}
on('alignOpen',openAlignment)
on('alignCancel',()=>closeAlignment(false))
on('applyTilt',()=>closeAlignment(true))
on('before',()=>previewTilt(!editing.original))
on('zero',()=>{editing.dirty=false;editing.angles=[0,0,0];editing.pivotType='center';previewTilt()})
on('refUndo',()=>{
 const refs=savedRefs(editing.kind)
 refs.pop();editing.dirty=!!refs.length;previewTilt()
})
on('refClear',()=>{savedRefs(editing.kind).length=0;editing.dirty=false;previewTilt()})
on('solve',()=>{
 try{
  editing.angles=solveTilt(editing.kind,savedRefs(editing.kind));editing.dirty=false
  previewTilt()
 }catch(e){toast(e.message)}
})
for(const b of $('alignModes').children)b.onclick=()=>changeKind(b.dataset.kind)
$('guides').onchange=()=>previewTilt(editing.original)
on('repick',()=>{editing.custom=null;previewTilt()})
$('pivotType').onchange=()=>{
 editing.pivotType=val('pivotType');editing.custom=null;previewTilt()
}
const picker=new T.Raycaster()
const canvas=r.domElement
canvas.addEventListener('pointerdown',e=>{
 if(editing&&e.button===0)editing.down={x:e.clientX,y:e.clientY,id:e.pointerId}
})
canvas.addEventListener('pointermove',e=>{
 const d=editing?.down
 if(d&&Math.hypot(e.clientX-d.x,e.clientY-d.y)>4)editing.down=null
})
canvas.addEventListener('pointerup',e=>{
 const s=editing,d=s?.down
 if(!d||d.id!==e.pointerId||e.button!==0||s.original||(!needsPivot(s)&&s.kind==='manual'))return
 s.down=null
 const rect=canvas.getBoundingClientRect()
 const mouse=new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2)
 picker.setFromCamera(mouse,cam)
 const hit=picker.intersectObjects(meshes.map(([m])=>m),false)[0]
 if(!hit)return toast('请点击模型表面')
 let p=hit.object.worldToLocal(hit.point.clone())
 if($('snap').checked){
  let dist=11
  for(const i of [hit.face.a,hit.face.b,hit.face.c]){
   const v=new V().fromBufferAttribute(hit.object.geometry.attributes.position,i)
   const screen=v.clone().applyMatrix4(hit.object.matrixWorld).project(cam)
   const delta=Math.hypot((screen.x-mouse.x)*rect.width/2,(screen.y-mouse.y)*rect.height/2)
   if(delta<dist){p=v;dist=delta}
  }
 }
 if(needsPivot(s))s.custom=p
 else{
  const refs=savedRefs(s.kind)
  if(refs.length&&refs.at(-1).distanceTo(p)<active.bounds.getSize(new V()).length()*1e-7)return toast('选点太近，请换一个位置')
  refs.push(p);s.dirty=true
 }
 previewTilt()
})
