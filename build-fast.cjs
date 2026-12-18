const fs=require('fs'),dir='node_modules/@haot/osgb-converter/dist/'
const wasm=fs.readFileSync(dir+'wasm/converter.wasm').toString('base64')
const src=fs.readFileSync(dir+'wasm/converter.mjs','utf8')
const worker=src.replace(/var ENVIRONMENT_IS_NODE=true;.*?var out=console/,'var ENVIRONMENT_IS_NODE=false,arguments_=[],thisProgram="terrain",quit_=(s,e)=>{throw e},scriptDirectory="",locateFile=s=>s;var out=console').replaceAll('import.meta.url','self.location.href').replace('export default Module;','')+'\nconst binary="'+wasm+'"\n'+fs.readFileSync('osgb-lite.mjs','utf8').split('export async function')[0].replace('export function','function')+'\n'+fs.readFileSync('jpeg-fast.js','utf8')+'\n'+fs.readFileSync('fast-worker.js','utf8')

module.exports=worker
