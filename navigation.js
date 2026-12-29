let pan=null,space=false
function navTarget(e){return e.target===r.domElement||svg.contains(e.target)}
function canNavigateCrop(){return !!active&&!editing&&!$('modal').open&&(!!tool||points.length>0)}
function moveCamera(x,y){
 cam.position.x+=x;cam.position.z+=y;orbit.target.x+=x;orbit.target.z+=y
 cam.updateMatrixWorld();render()
}
window.addEventListener('wheel',e=>{
 if(e.ctrlKey||e.metaKey){e.preventDefault();e.stopImmediatePropagation();return}
 if(!canNavigateCrop()||!navTarget(e)||drag||pan)return
 e.preventDefault();e.stopImmediatePropagation()
 const anchor=ground(e),delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?view.clientHeight:1)
 cam.zoom=T.MathUtils.clamp(cam.zoom*Math.exp(-T.MathUtils.clamp(delta,-480,480)*.0025),orbit.minZoom,orbit.maxZoom)
 cam.updateProjectionMatrix()
 const after=ground(e)
 moveCamera(anchor[0]-after[0],anchor[1]-after[1])
},{capture:true,passive:false})
window.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&['Equal','Minus','Digit0','NumpadAdd','NumpadSubtract','Numpad0'].includes(e.code)){
  e.preventDefault();e.stopImmediatePropagation();return
 }
 if(e.code==='Space'&&canNavigateCrop()&&!e.target.matches('input,select,textarea,[contenteditable=true]')){
  e.preventDefault();space=true;view.classList.add('grab')
 }
},true)
function releasePan(){
 if(!pan)return
 const id=pan.id;pan=null
 if(view.hasPointerCapture(id))view.releasePointerCapture(id)
 view.classList.remove('moving')
}
function releaseSpace(){space=false;view.classList.remove('grab')}
window.addEventListener('keyup',e=>{if(e.code==='Space')releaseSpace()})
window.addEventListener('blur',()=>{releasePan();releaseSpace()})
view.addEventListener('contextmenu',e=>{if(canNavigateCrop())e.preventDefault()})
view.addEventListener('pointerdown',e=>{
 if(!canNavigateCrop()||!navTarget(e)||drag||pan||!(e.button===1||e.button===2||space&&e.button===0))return
 e.stopImmediatePropagation();e.preventDefault()
 pan={id:e.pointerId,anchor:ground(e)}
 view.setPointerCapture(e.pointerId);view.classList.add('moving')
},true)
view.addEventListener('pointermove',e=>{
 if(e.pointerId!==pan?.id)return
 e.stopImmediatePropagation();const p=ground(e)
 moveCamera(pan.anchor[0]-p[0],pan.anchor[1]-p[1])
},true)
for(const type of ['pointerup','pointercancel','lostpointercapture'])view.addEventListener(type,e=>{
 if(e.pointerId===pan?.id){e.stopImmediatePropagation();releasePan()}
},true)
function enableScene(enabled){
 for(const id of ['alignOpen','rect','poly','dxf','crop','review','plan','fit','plus','minus','topview','iso','keep'])$(id).disabled=!enabled
 $('welcome').hidden=enabled
}
$('importModel').disabled=false
on('browse',()=>$('importModel').click())
enableScene(false)
