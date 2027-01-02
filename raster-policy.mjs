export const pixelTolerance=1e-6
export function risks(info,{mode,layer,box,step,texture}){
 if(mode==='vrt'||mode==='preview')return []
 const mesh=mode==='mesh',dxf=mode==='dxf'
 const warnings=[]
 let count=0,shift=0,offset=0
 for(const t of info.rects){
  const selected=mesh||dxf?t.kind==='DSM'||mesh&&texture:mode==='image'?t.kind==='DOM':layer==='both'||layer===t.kind
  if(!selected||t.left>=box.left+box.w||t.top>=box.top+box.h||t.left+t.w<=box.left||t.top+t.h<=box.top)continue
  if(t.offset>pixelTolerance){count++;shift=Math.max(shift,t.shift);offset=Math.max(offset,t.offset)}
 }
 if(count)warnings.push(count+' 幅需对齐，最大位移 '+offset.toFixed(4)+' 像素'+(info.metric?'（约 '+Number((shift*100).toPrecision(4))+' cm）':''))
 if(step>1)warnings.push('采样间隔为 '+step+'，将降低分辨率')
 if(mesh&&texture&&Math.max(box.w,box.h)>4096)warnings.push('DOM 贴图将降采样')
 return warnings
}
