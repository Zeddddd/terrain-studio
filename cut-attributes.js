
function cutAttributes(P,U,I,edges,keep,width){
 const xyz=[],uv=[],ids=[],map=new Int32Array(P.length/3).fill(-1)
 const point=i=>[P[i*3],P[i*3+1],P[i*3+2],...U.subarray(i*width,(i+1)*width),i]
 function emit(v){
  const i=v[3+width]
  if(i>=0&&map[i]>=0)return map[i]
  let k=xyz.length/3
  xyz.push(v[0],v[1],v[2]);for(let j=0;j<width;j++)uv.push(v[3+j])
  if(i>=0)map[i]=k
  return k
 }
 function add(i){return map[i]>=0?map[i]:emit(point(i))}
 function split(poly,e){
  const a=[],b=[]
  let u=poly.at(-1),d=e.dist(u[0],u[2]),positive=false,negative=false
  for(const v of poly){
   let h=e.dist(v[0],v[2])
   if(h>0)positive=true
   if(h<0)negative=true
   if((d>0&&h<0)||(d<0&&h>0)){
    const t=d/(d-h),w=[]
    for(let j=0;j<3+width;j++)w.push(u[j]+(v[j]-u[j])*t)
    w.push(-1);a.push(w);b.push(w)
   }
   if(h>=0)a.push(v)
   if(h<=0)b.push(v)
   u=v;d=h
  }
  // A cut through a vertex can produce two polygons with the original vertex count.
  return positive&&negative?[a,b]:[poly]
 }
 for(let t=0;t<I.length;t+=3){
  let a=I[t],b=I[t+1],c=I[t+2],x=P[a*3],z=P[a*3+2],u=P[b*3],v=P[b*3+2],r=P[c*3],s=P[c*3+2]
  let lo=Math.min(x,u,r),hi=Math.max(x,u,r),bt=Math.min(z,v,s),tp=Math.max(z,v,s),pieces=null
  for(const e of edges){
   if(hi<e.left||lo>e.right||tp<e.min||bt>e.max)continue
   let d=e.dist(x,z),h=e.dist(u,v),j=e.dist(r,s)
   if(Math.min(d,h,j)>=0||Math.max(d,h,j)<=0)continue
   if(!pieces)pieces=[[point(a),point(b),point(c)]]
   pieces=pieces.flatMap(poly=>split(poly,e))
  }
  if(!pieces){
   if(keep((x+u+r)/3,(z+v+s)/3))ids.push(add(a),add(b),add(c))
  }else for(const poly of pieces){
   let X=0,Z=0
   for(const p of poly){X+=p[0];Z+=p[2]}
   if(!keep(X/poly.length,Z/poly.length))continue
   for(let j=2;j<poly.length;j++){
    let A=poly[0],B=poly[j-1],C=poly[j]
    if([A,B,C].some((p,k,l)=>p.slice(0,3).every((v,i)=>Math.fround(v)===Math.fround(l[(k+1)%3][i]))))continue
    ids.push(emit(A),emit(B),emit(C))
   }
  }
 }
 return [new Float32Array(xyz),new Float32Array(uv),xyz.length/3<65536?new Uint16Array(ids):new Uint32Array(ids)]
}
