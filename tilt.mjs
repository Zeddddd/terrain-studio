import {Vector3, Quaternion, Matrix4, Euler, MathUtils} from 'three'

// The viewport is Y-up. All input angles and saved pivots use local Z-up coordinates.
export const localXYZ = p => [p.x,-p.z,p.y]
const up=new Vector3(0,1,0)
export function rotateAt(angles,pivot){
 const e=new Euler(...angles.map(MathUtils.degToRad),'ZYX')
 const q=new Quaternion().setFromEuler(e)
 const matrix=new Matrix4().makeRotationFromQuaternion(new Quaternion(q.x,q.z,-q.y,q.w))
 return matrix.setPosition(pivot.clone().sub(pivot.clone().applyMatrix4(matrix)))
}
export function alignment(direction){
 const normal=direction.clone().normalize()
 if(!normal.lengthSq())throw Error('没有可用方向')
 if(normal.y<0)normal.negate()
 const q=new Quaternion().setFromUnitVectors(normal,up)
 const e=new Euler().setFromQuaternion(new Quaternion(q.x,-q.z,q.y,q.w),'ZYX')
 return [e.x,e.y,e.z].map(MathUtils.radToDeg)
}
export function verticalLines(points){
 if(points.length<2||points.length%2)throw Error('每条参考线需要两个端点')
 const dirs=[]
 for(let i=0;i<points.length;i+=2){
  const d=points[i+1].clone().sub(points[i]).normalize()
  if(Math.abs(d.y)<1e-6)throw Error('请重新选择有高度差的两个点')
  dirs.push(d.y<0?d.negate():d)
 }
 return dirs
}
export function planeFit(ps){
 if(ps.length<3)throw Error('请在同一水平面上选至少三个点')
 const center=ps.reduce((p,v)=>p.add(v),new Vector3()).divideScalar(ps.length)
 // Orthogonal least squares: eigenvector of the smallest covariance eigenvalue.
 const a=[[0,0,0],[0,0,0],[0,0,0]],basis=[[1,0,0],[0,1,0],[0,0,1]]
 for(const p of ps){
  const d=p.clone().sub(center).toArray()
  for(let i=0;i<3;i++)for(let j=0;j<3;j++)a[i][j]+=d[i]*d[j]
 }
 const size=a[0][0]+a[1][1]+a[2][2]
 for(let step=0;step<32;step++){
  let i=0,j=1
  for(const [u,v] of [[0,2],[1,2]])if(Math.abs(a[u][v])>Math.abs(a[i][j])){i=u;j=v}
  if(Math.abs(a[i][j])<=size*1e-14)break
  const phi=.5*Math.atan2(2*a[i][j],a[j][j]-a[i][i]),c=Math.cos(phi),s=Math.sin(phi)
  const rot=row=>{const x=row[i],y=row[j];row[i]=c*x-s*y;row[j]=s*x+c*y}
  a.forEach(rot);basis.forEach(rot)
  for(let k=0;k<3;k++){
   const x=a[i][k],y=a[j][k]
   a[i][k]=c*x-s*y;a[j][k]=s*x+c*y
  }
 }
 const [lo,mid,hi]=[0,1,2].sort((i,j)=>a[i][i]-a[j][j])
 if(!size||a[mid][mid]-a[lo][lo]<a[hi][hi]*1e-9)throw Error('无法确定平面，请选分布更开且不共线的点')
 const normal=new Vector3(...basis.map(v=>v[lo])).normalize()
 if(Math.abs(normal.y)<1e-6)throw Error('所选平面接近竖直，请重新选点')
 return normal
}
export function solveTilt(kind,ps){
 if(kind==='plane')return alignment(planeFit(ps))
 const dirs=verticalLines(ps)
 return alignment(dirs.reduce((p,v)=>p.add(v),new Vector3()))
}
