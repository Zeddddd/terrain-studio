import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
const $=id=>document.getElementById(id),on=(id,f)=>$(id).onclick=f,val=id=>$(id).value,txt=(id,v)=>$(id).textContent=v
let active=null
const view=$('view'),r=new T.WebGLRenderer({alpha:true,antialias:true}),scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,1,15000)
view.prepend(r.domElement)
const orbit=new OrbitControls(cam,r.domElement),center=new T.Vector3(),V=T.Vector3
orbit.maxPolarAngle=1.53;orbit.minZoom=.2;orbit.maxZoom=100
scene.add(new T.HemisphereLight(0xffffff,0x808899,1.7))
const sun=new T.DirectionalLight(0xffffff,2);sun.position.set(-2,4,1);scene.add(sun)
const grid=new T.GridHelper(10000,100,0x66737c,0x71828f);grid.material.transparent=true;grid.material.opacity=.2;grid.visible=false
let draft=[],points=[],tool='',mode=0,samples=[],fraction=1,timer,ready=false
function toast(s){clearTimeout(timer);$('toast').hidden=false;txt('toast',s);timer=setTimeout(()=>$('toast').hidden=true,4200)}
function render(){r.render(scene,cam);if(editing)drawReferences();else if(points.length||tool)mask()}
orbit.addEventListener('change',render)
function fit(top=false){
 if(active){
  const box=editing?active.rawBounds.clone().applyMatrix4(editing.original?identity:editing.matrix):active.bounds
  const target=box.getCenter(new V()),d=box.getSize(new V()).length()
  cam.near=d/10000;cam.far=d*20;orbit.target.copy(target)
  cam.position.copy(target).addScaledVector((top?new V(0,1,1e-6):new V(.6,1.4,1)).normalize(),d*3)
  orbit.minZoom=1e-10;orbit.maxZoom=1e10;cam.zoom=1;cam.updateProjectionMatrix();orbit.update();cam.updateMatrixWorld()
  let extent=1e-10
  for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
   const v=new V(x,y,z).project(cam);extent=Math.max(extent,Math.abs(v.x),Math.abs(v.y))
  }
  cam.zoom=Math.min(1e9,.82/extent);orbit.minZoom=cam.zoom/10;orbit.maxZoom=cam.zoom*500;cam.updateProjectionMatrix();render();return
 }
 cam.position.set(0,500,500);cam.lookAt(center);cam.updateProjectionMatrix();render()
}
new ResizeObserver(()=>{let w=view.clientWidth,h=view.clientHeight;r.setSize(w,h);Object.assign(cam,{left:-w/2,right:w/2,top:h/2,bottom:-h/2});fit(!!tool)}).observe(view)
on('fit',()=>fit(!!tool));on('iso',()=>fit(!!tool));on('topview',()=>fit(true))
for(let id of ['plus','minus'])on(id,()=>{cam.zoom=T.MathUtils.clamp(cam.zoom*(id=='plus'?1.3:1/1.3),orbit.minZoom,orbit.maxZoom);cam.updateProjectionMatrix();render()})
const meshes=[],white=new T.MeshStandardMaterial({color:0xd0d4db,flatShading:true,side:2}),wire=new T.MeshBasicMaterial({wireframe:true,color:0x89cabb})
function activate(id,i){[...$(id).querySelectorAll('button')].forEach((b,k)=>b.classList.toggle('active',k===i))}
function show(i){endComparison();mode=i;activate('modes',i);for(let [m,mat] of meshes)m.material=[mat,white,wire][mode];render()}
;[...$('modes').children].slice(0,3).forEach((b,i)=>b.onclick=()=>show(i))
function calc(){
 $('optimize').title='调整预设或滑块将启用优化'
 let n=Math.max(0,(active?active.faces/10000:0)*fraction),a=Math.min(n,+val('count')),res=+val('res'),q=+val('quality'),s=res/2048
 txt('faces',val('count')+' 万');txt('ratio',(n?a/n*100:0).toFixed(1)+'%');txt('qval',res?q:'—');$('quality').disabled=!res
 if(!active){
  for(const k of ['ratio','tri','saving','size','vram','area'])txt(k,'—')
  return
 }
 if(active){
  const o=optimization(),faces=Math.round(Math.min(n*10000,o.target))
  let pixels=0
  for(const image of active.images)pixels+=image.width*image.height*Math.min(1,o.side/Math.max(image.width,image.height))**2
  txt('size','导出后显示');txt('saving','—');txt('vram',(pixels*4*4/3/1e6).toFixed(1)+' MB')
  txt('tri',faces.toLocaleString()+' 面');txt('ratio',n?(100*faces/(n*10000)).toFixed(1)+'%':'—')
  txt('measure','输出体积');txt('faceLabel','预计面数')
  txt('review','转换并导出 '+val('format')+' →');txt('crop','导出场地 / 选区')

 }
 txt('area',points.length?'预计保留 '+(fraction*100).toFixed(1)+'% 的原始面数':'全部场地')
 txt('note',val('coord')=='真实坐标'?'大坐标可能影响显示精度。':{GLB:val('layout')==='tiles'?'每块一个 GLB，打包成 ZIP。':'单个 GLB，贴图内嵌。',OBJ:'OBJ、MTL 与纹理目录。', '3DM':'Rhino 网格 · 米制 · 按瓦片分组。'}[val('format')])
}
function preset(i){endComparison();$('optimize').checked=true;activate('presets',i);if(i<3){['count','res','quality'].forEach((k,j)=>$(k).value=[[80,1024,80],[150,2048,86],[300,4096,92]][i][j])}calc()}
;[...$('presets').children].forEach((b,i)=>b.onclick=()=>preset(i))
for(let k of ['count','quality','res','lock'])$(k).oninput=()=>preset(3)
for(let k of ['coord','format','optimize','layout'])$(k).onchange=()=>{endComparison();calc()}
function inside([x,z],p){let hit=false;for(let i=0,j=p.length-1;i<p.length;j=i++){let [a,b]=p[i],[c,d]=p[j];if((b>z)!=(d>z)&&x<(c-a)*(z-b)/(d-b)+a)hit=!hit}return hit}
function update(){fraction=points.length&&samples.length?samples.filter(p=>inside(p,points)).length/samples.length:1;if(points.length&&$('keep').selectedIndex)fraction=1-fraction;$('clear').disabled=!points.length;calc();mask()}
$('keep').onchange=update
function mask(){
 const p=tool?draft:points,w=view.clientWidth,h=view.clientHeight
 let xy=p.map(([x,z])=>{let v=new V(x,center.y,z).project(cam);return [(v.x+1)*w/2,(1-v.y)*h/2]})
 $('mask').innerHTML=!p.length?'':'<path fill-rule="evenodd" fill="#090e138a" d="'+(p.length>=3&&!$('keep').selectedIndex?'M0 0H'+w+'V'+h+'H0Z':'')+'M'+xy.join('L')+'Z"/><polygon points="'+xy.join(' ')+'" stroke="#70ffd6" stroke-width="2" fill="none"/>'+handles(xy)
 syncHint()
}
let drag=null,historySteps=[],past=[]
const svg=$('mask')
function handles(xy){
 const plus=xy.length<3?'':xy.map(([x,y],i)=>{
  const [u,v]=xy[(i+1)%xy.length]
  return `<g data-add="${i}" transform="translate(${(x+u)/2} ${(y+v)/2})" style="pointer-events:all;cursor:pointer"><title>插入顶点，可直接拖动</title><circle r="11" fill="#112b27" stroke="#76ffce" stroke-width="1.6"/><path d="M-5 0H5M0 -5V5" stroke="#a3ffe1" stroke-width="2" stroke-linecap="round"/></g>`
 }).join('')
 return plus+xy.map(([x,y],i)=>`<g data-point="${i}" transform="translate(${x} ${y})" style="pointer-events:all;cursor:grab"><title>拖动顶点</title><circle r="10" fill="transparent"/><circle r="6" fill="${drag?.index===i?'#fff':'#74ffd2'}" stroke="#12362d" stroke-width="2"/></g>`).join('')
}
function start(k){
 releasePan();releaseSpace()
 endComparison()
 tool=k;draft=[];historySteps=[];orbit.enabled=!k;$('cutbar').hidden=!k;svg.style.pointerEvents=k?'auto':'none';svg.style.cursor=k?'crosshair':'default'
 txt('hint',k=='rect'?'点击两个对角点 · 滚轮缩放 · 右键平移':k?'逐点绘制 · 滚轮缩放 · 右键平移 · 回车确认':'左键旋转 · 右键平移 · 滚轮缩放')
 if(k){
  const distance=cam.position.distanceTo(orbit.target)
  cam.position.copy(orbit.target).addScaledVector(new V(0,1,1e-6),distance)
  orbit.update();cam.updateMatrixWorld();render()
 }
 mask()
}
function syncHint(){
 if((tool?draft:points).length>=3)txt('hint','拖顶点 · ＋ 加点 · 滚轮缩放 · 右键平移 · Ctrl+Z 撤回')
 else if(tool)txt('hint',tool=='rect'?'点击两个对角点 · 滚轮缩放 · 右键平移':'逐点绘制 · 滚轮缩放 · 右键平移 · 回车确认')
}
on('rect',()=>start('rect'));on('poly',()=>start('poly'));on('cancel',()=>start(''))
function undo(){
 const stack=tool?historySteps:past
 if(!stack.length||drag)return
 if(tool){draft=stack.pop();mask()}else{points=stack.pop();update()}
}
on('undo',undo)
function ground(e){
 const b=view.getBoundingClientRect(),v=new V((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2,0).unproject(cam)
 const dir=cam.getWorldDirection(new V())
 v.addScaledVector(dir,(center.y-v.y)/dir.y)
 return [v.x,v.z]
}
function remember(before){
 const stack=tool?historySteps:past
 stack.push(before);if(stack.length>60)stack.shift()
}
svg.onpointerdown=e=>{
 if(e.button||drag)return
 const node=e.target.closest('[data-point],[data-add]'),p=tool?draft:points
 const [x,z]=ground(e)
 if(node){
  e.preventDefault()
  const before=p.slice(),add=node.hasAttribute('data-add')
  let index=Number(add?node.dataset.add:node.dataset.point)
  if(add){
   const [a,b]=p[index],[u,v]=p[(index+1)%p.length]
   p.splice(++index,0,[(a+u)/2,(b+v)/2])
  }
  drag={index,before,add,id:e.pointerId,x,z,origin:p[index]}
  svg.setPointerCapture(e.pointerId);mask();return
 }
 if(!tool||tool==='rect'&&draft.length>=3)return
 remember(draft.slice())
 if(tool==='rect'&&draft.length===1){const [a,c]=draft[0];draft=[[a,c],[x,c],[x,z],[a,z]]}
 else draft.push([x,z])
 mask()
}
svg.onpointermove=e=>{
 if(!drag||e.pointerId!==drag.id)return
 const [x,z]=ground(e),d=drag,p=tool?draft:points
 p[d.index]=[d.origin[0]+x-d.x,d.origin[1]+z-d.z]
 mask()
}
function stopDrag(cancel=false){
 if(!drag)return
 const d=drag;drag=null
 if(svg.hasPointerCapture(d.id))svg.releasePointerCapture(d.id)
 if(cancel){if(tool)draft=d.before;else points=d.before}
 else if(d.add||(tool?draft:points)[d.index]!==d.origin)remember(d.before)
 if(tool)mask();else update()
}
svg.onpointerup=e=>{if(e.pointerId===drag?.id)stopDrag()}
svg.onpointercancel=()=>stopDrag(true)
svg.onlostpointercapture=()=>stopDrag(true)
on('finish',()=>{if(draft.length<3)return toast('请先绘制完整范围');points=draft;past=historySteps.filter(a=>a.length>=3);start('');update()})
on('clear',()=>{points=[];past=[];start('');update()})
window.onkeydown=e=>{
 if($('modal').open)return
 if(editing){
  if(e.key==='Escape')return closeAlignment(false)
  if(editing.kind!=='manual'&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.target.matches('input')){e.preventDefault();$('refUndo').click()}
  return
 }
 if(e.key==='Escape'&&drag)return stopDrag(true)
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo()}
 if(tool&&e.key=='Escape')start('')
 if(tool&&!drag&&e.key=='Enter')$('finish').click()
}
on('dxf',()=>$('file').click())
$('file').onchange=async e=>{
 let f=e.target.files[0];if(!f)return;e.target.value=''
 let l=(await f.text()).trim().split(/\r?\n/).map(s=>s.trim()),p=[],found=false,closed=false,bad=false
 for(let i=0;i<l.length;i+=2){let k=l[i],v=l[i+1];if(k=='0'){if(found)break;found=v=='LWPOLYLINE'}else if(found){if(k=='70')closed=+v&1;if(k=='42'&&+v)bad=true;if(k=='10')p.push([+v]);if(k=='20'&&p.length)p.at(-1).push(-v)}}
 if(!closed||bad||p.length<3||p.some(a=>a.length!=2||!a.every(Number.isFinite)))return toast('需要 ASCII DXF，首条轻量多段线须闭合且无圆弧')
 if(!active)return
 const box=active.bounds
 const origin=active.extras.SRSOrigin
 const miss=q=>q.every(([x])=>x<box.min.x)||q.every(([x])=>x>box.max.x)||q.every(([,z])=>z<box.min.z)||q.every(([,z])=>z>box.max.z)
 if(miss(p)&&Array.isArray(origin))p=p.map(([x,z])=>[x-origin[0],z+origin[1]])
 if(miss(p))return toast('红线超出场地，请检查米制坐标和原点')
 start('');past=[];points=p;fit(true);update();toast('已载入首条红线，请核对位置')
}
function dialog(t,s,save=false){txt('title',t);$('content').innerHTML=s;$('save').style.display=save?'flex':'none';$('modal').showModal()}
on('help',()=>dialog('使用说明','<p>打开 OBJ、GLB 或 OSGB，先用「模型校正」选取垂直线或水平面，计算并应用校正后再裁切。也可直接设置目标面数与贴图。选区支持拖动顶点和边中点加点。滚轮围绕光标缩放，右键、中键或空格加左键拖动平移。DXF 支持首条闭合直线 LWPOLYLINE。</p><p>源文件只读。OSGB 导入时按所选精度提取一层覆盖，缺块回退。顶部轻量化与大目录直写独立处理源文件，不应用工作区校正。</p><p>GLB 支持内嵌纹理。OBJ 输出 ZIP。贴图重新编码，透明贴图保留 PNG。中心归零以源场景中心为准。大地坐标可能损失精度。</p>'))
on('review',genericExport)
on('plan',()=>dialog('保存处理参数','<p>保存选区、坐标、格式和轻量化设置。</p>',true))
on('save',()=>{let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({project:active.name,correction:correctionMeta(active),organization:val('layout'),optimize:$('optimize').checked,format:val('format'),coordinate:val('coord'),epsg:(Number(/^EPSG:(\d+)$/i.exec(active.extras.SRS)?.[1])||null),origin:active.extras.SRSOrigin,polygonLocalXY:points.map(([x,z])=>[x,-z]),keep:val('keep'),targetFaces:10000*val('count'),maxTexture:+val('res'),quality:+val('quality'),lockBorders:$('lock').checked},null,2)],{type:'application/json'}));a.download=safe(active.name)+'-plan.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)})
on('reset',()=>{resetPlacement();for(let k of ['keep','format','coord','layout'])$(k).selectedIndex=0;$('optimize').checked=$('lock').checked=true;$('clear').click();preset(1);show(0);fit()})
calc()
