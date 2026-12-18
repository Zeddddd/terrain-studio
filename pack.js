import {zipSync} from 'fflate'
function packGLB(doc,chunks){
 const len=doc.buffers[0].byteLength
 const json=new TextEncoder().encode(JSON.stringify(doc)),pad=(-json.length)&3,L=json.length+pad
 if(28+L+len>0xffffffff)throw Error('单文件过大，请选择分块导出')
 return new Blob([new Uint32Array([0x46546c67,2,28+L+len,L,0x4e4f534a]),json,new Uint8Array(pad).fill(32),new Uint32Array([len,0x004e4942]),...chunks],{type:'model/gltf-binary'})
}
