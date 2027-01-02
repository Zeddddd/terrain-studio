function valid(r,v){return Number.isFinite(v)&&v!==r.fill}

export function renderRaster(r){
 const {w,h,data,rgb}=r
 if(w>30000||h>30000||w*h>135000000)throw Error('图片过大，请降低分辨率或缩小范围')
 const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext('2d')
 if(!ctx)throw Error('无法创建图片，请缩小范围')
 let lo=Infinity,hi=-Infinity
 if(!rgb)for(const v of data)if(valid(r,v)){lo=Math.min(lo,v);hi=Math.max(hi,v)}
 for(let y=0;y<h;y+=256){
  const img=ctx.createImageData(w,Math.min(h-y,256)),d=img.data
  for(let i=0,p=y*w;i<d.length;i+=4,p++){
   if(rgb){
    const k=p*r.channels
    d[i]=data[k];d[i+1]=data[k+1];d[i+2]=data[k+2]
    if(r.channels===4)d[i+3]=data[k+3]
    else if(d[i]||d[i+1]||d[i+2])d[i+3]=255
   }else if(valid(r,data[p])){
    const a=(data[p]-lo)/(hi-lo||1)
    d[i]=46+200*a;d[i+1]=90+125*Math.sqrt(a);d[i+2]=160-55*a;d[i+3]=255
   }
  }
  ctx.putImageData(img,0,y)
 }
 return canvas
}

// Pixel centers are mesh vertices. Keep inactive cells out of the index buffer.
export function surface(r,texture,code){
 const {w,h,dx,dy,data,x,y}=r
 if(w<2||h<2)throw Error('有效网格太小，请扩大选区或提高分辨率')
 if(w*h>2200000)throw Error('网格过密，请降低分辨率或缩小范围')
 const lookup=new Uint32Array(w*h)
 const indices=new Uint32Array(6*(w-1)*(h-1))
 let count=0,used=0
 function face(a,b,c){
  if(!valid(r,data[a])||!valid(r,data[b])||!valid(r,data[c]))return
  indices[count++]=(lookup[a]||=++used)-1
  indices[count++]=(lookup[b]||=++used)-1
  indices[count++]=(lookup[c]||=++used)-1
 }
 for(let j=0;j<h-1;j++)for(let i=0;i<w-1;i++){
  const k=j*w+i
  if(!valid(r,data[k+1])||!valid(r,data[k+w])){
   face(k,k+w,k+w+1);face(k,k+w+1,k+1)
  }else{face(k,k+w,k+1);face(k+1,k+w,k+w+1)}
 }
 if(!count)throw Error('选区没有可连接的有效高程点')
 const pos=new Float32Array(3*used),uv=texture?new Float32Array(2*used):null
 const cx=w*dx/2,cy=h*dy/2
 for(let i=0;i<lookup.length;i++){
  if(!lookup[i])continue
  const id=lookup[i]-1,u=r.centerX(i%w),v=r.centerY(Math.floor(i/w))
  pos[3*id]=u-cx;pos[3*id+1]=data[i];pos[3*id+2]=v-cy
  if(uv){uv[2*id]=u/(texture.w*texture.dx);uv[2*id+1]=v/(texture.h*texture.dy)}
 }
 const map=texture?renderRaster(texture).transferToImageBitmap():null
 return {pos,uv,index:indices.slice(0,count),map,origin:[x+cx,y-cy,0],code}
}

// Intersect horizontal planes with the two triangles in each valid cell.
// A level belongs to the lower endpoint only, avoiding duplicate crossings.
export function contours(r,interval,status){
 const {w,h,data,x,y}=r
 if(!Number.isFinite(interval)||interval<=0)throw Error('请设置正数等高距')
 let text='0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n9\n$INSUNITS\n70\n6\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n'
 const blocks=[]
 let count=0
 function triangle(a,b,c){
  if(!valid(r,data[a])||!valid(r,data[b])||!valid(r,data[c]))return
  const min=Math.min(data[a],data[b],data[c]),max=Math.max(data[a],data[b],data[c])
  if(min===max)return
  const start=Math.ceil(min/interval),end=Math.ceil(max/interval)
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end-start>10000)throw Error('高差过大，请增大等高距')
  for(let k=start;k<end;k++){
   const level=k*interval
   const hits=[]
   function edge(p,q){
    const u=data[p],v=data[q]
    if((u<=level)===(v<=level))return
    const t=(level-u)/(v-u)
    hits.push([(x+r.centerX(p%w)*(1-t)+r.centerX(q%w)*t).toFixed(6),
     (y-r.centerY(Math.floor(p/w))*(1-t)-r.centerY(Math.floor(q/w))*t).toFixed(6)])
   }
   edge(a,b);edge(b,c);edge(c,a)
   if(hits.length!==2)continue
   const [[x1,y1],[x2,y2]]=hits
   if(x1===x2&&y1===y2)continue
   if(++count>2000000)throw Error('线段超过 200 万，请降低分辨率或增大等高距')
   const z=Number(level.toFixed(8))
   text+='0\nLINE\n8\nCONTOUR\n10\n'+x1+'\n20\n'+y1+'\n30\n'+z+'\n11\n'+x2+'\n21\n'+y2+'\n31\n'+z+'\n'
   if(text.length>1000000){blocks.push(new Blob([text]));text=''}
  }
 }
 for(let j=0;j<h-1;j++){
  if(!(j%128))status('提取等高线　'+Math.round(j/h*100)+'%')
  for(let i=0;i<w-1;i++){
   const k=j*w+i
   triangle(k,k+w,k+1);triangle(k+1,k+w,k+w+1)
  }
 }
 if(!count)throw Error('未生成等高线，请调整等高距或范围')
 return new Blob([...blocks,text,'0\nENDSEC\n0\nEOF\n'],{type:'application/dxf'})
}
