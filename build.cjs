const fs=require('fs'),esbuild=require('esbuild'),read=f=>fs.readFileSync(f,'utf8')
const worker=require('./build-fast.cjs')
const gdalDir='node_modules/gdal3.js/dist/package/'
const raster=esbuild.buildSync({entryPoints:['raster-worker.js'],bundle:true,write:false,minify:true,legalComments:'inline',external:['fs','path','crypto','child_process'],
 alias:{'lerc':'./unsupported-codec.js','zstddec/stream':'./unsupported-codec.js','zstddec':'./unsupported-codec.js'}}).outputFiles[0].text.replace(/\/home\/[^"'\n]+\/gdal3WebAssembly\.data/g,'gdal3WebAssembly.data')
const simplify=esbuild.buildSync({entryPoints:['simplify-worker.js'],bundle:true,write:false,minify:true}).outputFiles[0].text
const exporter=read('node_modules/three/examples/jsm/exporters/GLTFExporter.js')
 .replace('function getToBlobPromise( canvas, mimeType )','function getToBlobPromise( canvas, mimeType, jpegQuality )')
 .replace('quality = 0.92;', 'quality = jpegQuality ?? 0.92;')
 .replace('canvas.toBlob( resolve, mimeType )',"canvas.toBlob( resolve, mimeType, mimeType==='image/jpeg'?jpegQuality:undefined )")
 .replace('getToBlobPromise( canvas, mimeType )','getToBlobPromise( canvas, mimeType, options.terrainQuality )')
 .replaceAll("'../utils/","'three/addons/utils/")
fs.writeFileSync('exporter-built.js',exporter)
const source=[
 'const rasterCode='+JSON.stringify(raster)+';',
 'const workerCode='+JSON.stringify(worker)+',simplifyCode='+JSON.stringify(simplify)+';',
 read('release-app.js'),read('navigation.js'),read('pack.js'),
 read('cut-attributes.js'),read('import-model.js').replace('three/addons/exporters/GLTFExporter.js','./exporter-built.js'),
 read('core-output.js'),read('levels-ui.js'),read('processing.js'),read('open-osgb.js'),read('stream.js'),read('alignment.js'),
 read('raster-ui.js'),"on('crop',genericExport)"
].join('\n')
const js=esbuild.buildSync({stdin:{contents:source,resolveDir:process.cwd()},bundle:true,minify:true,write:false,legalComments:'inline'}).outputFiles[0].text
const notices='node_modules/@haot/osgb-converter/dist/licenses/'
const licenses=['@haot/osgb-converter 0.2.2 · runtime adapted for browser workers. WASM unchanged.',...fs.readdirSync(notices).map(f=>f+'\n'+read(notices+f)),...['meshoptimizer','three','fflate'].map(f=>read('node_modules/'+f+'/LICENSE'+(f==='meshoptimizer'?'.md':'')))].join('\n')
let ui=read('release.html').replace('</style>',()=>read('align.css')+'</style>').replace('<footer>',()=>read('align.html')+'<footer>').replace('交互原型','快速转换').replace('>Rhino<','>参数<').replace('<button id=help>','<button id=osgb>OSGB 轻量化</button><button id=help>')
.replace('<div id=hint>', '<button id=compare hidden class=cta style="position:absolute;left:14px;bottom:50px;z-index:8">查看原始模型</button><button hidden class=cta id=downloadPreview style="position:absolute;left:160px;bottom:50px;z-index:8">下载结果</button><div id=hint>')
.replace('</style>', 'dialog{max-height:90vh;overflow:auto}#compare[hidden],#downloadPreview[hidden],#writeNow[hidden],#directHint[hidden]{display:none}</style>')
.replace('清除选区</button>','清除选区</button></section><section><h3>输出组织</h3><select aria-label="模型组织" id=layout style="width:100%"><option value=merged>单文件 · 合并网格</option><option value=objects>单文件 · 保留分块对象</option><option value=tiles>多文件 · 分块 ZIP</option></select><button disabled class="cta wide" id=crop style="margin-top:12px">导出场地 / 选区</button>')
.replace('<option>3DM</option>','').replace('id=review','disabled id=review')
.replace('轻量化设置</h3>','轻量化设置</h3><input type=checkbox title="启用减面和贴图优化" id=optimize checked>')
.replace('>参数<','>启用<').replace('min=5 max=841','min=1 max=841').replace('滑块更新估算值。导出沿用源网格。','按最长边等比缩小，不放大原图。')
.replace('<p id=note></p>','<p id=note></p><button class=wide id=plan>保存参数方案</button>')
.replace('<small>预计模型体积','<small id=measure>输出体积').replace('<small>预计三角面','<small id=faceLabel>预计三角面').replace('预计缩减','相对源文件缩减')
.replace('/*BUNDLE*/',()=>js).replace('</html>',()=>'<script type="text/plain" id="licenses">'+licenses.replaceAll('</script','<\\/script')+'</script></html>')
const rasterNotices=['gdal3.js','geotiff','@petamoriken/float16','pako','parse-headers','quick-lru','web-worker','xml-utils'].map(pkg=>{
 const dir='node_modules/'+pkg+'/'
 return pkg+'\n'+read(dir+fs.readdirSync(dir).find(s=>/^licen[cs]e$/i.test(s)))
}).join('\n')
ui=ui.replace('</style>',()=>read('raster.css')+'</style>')
 .replace('<button id=osgb>','<button id=rasterOpen>栅格处理</button><button id=osgb>')
 .replace('<dialog id=modal>',()=>read('raster.html')+'<dialog id=modal>')
 .replace('<script type="text/plain" id="licenses">',s=>s+rasterNotices.replaceAll('</script','<\\/script')+'\n')
const resources=['wasm','data'].map(ext=>{
 const buffer=fs.readFileSync(gdalDir+'gdal3WebAssembly.'+ext)
 return '<script type="application/octet-stream" id="gdal-'+ext+'">'+require('node:zlib').gzipSync(buffer).toString('base64')+'</script>'
})
ui=ui.replace('</html>',()=>resources.join('')+'</html>')
fs.mkdirSync('dist',{recursive:true})
fs.writeFileSync('dist/Terrain.html',ui)

