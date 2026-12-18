# Terrain

离线实景模型工作台。支持静态 GLB、OBJ 和兼容的 OSGB 瓦片，提供场地裁切、网格简化、贴图优化、分块转换和导出。

## 构建

安装 Node.js 22 或更高版本和 npm。在项目根目录执行以下命令。

```sh
npm ci
npm run build
```

用桌面版 Edge 或 Chrome 打开 `dist/Terrain.html`。需要 WebGL 2。

Windows x64 桌面版可在安装 .NET Framework 4.8、WebView2 运行时且允许执行本地 PowerShell 脚本的环境构建。

```sh
npm run desktop
```

首次构建需联网下载依赖和 WebView2 SDK。SDK 包通过 SHA-256 校验。双击 `dist/Terrain.exe` 即可使用。可通过 `Terrain.exe --verify-start` 检查启动状态，成功时退出码为 0。

## 使用

- 从空白工作区导入模型。OBJ 请同时提供 MTL 和纹理。大型 OBJ 或 OSGB 目录建议先测试单块，再使用分块直写。
- 裁切时滚轮围绕光标缩放，右键、中键或空格加左键拖动平移。支持矩形、多边形和闭合直线 DXF 红线。
- 可导出单个 GLB、多个分块或带资源的 OBJ 包。OSGB 保留层级的降档适用于支持的 v80 数据结构。
- 转换在本地执行。导出结果可能保留输入文件的名称、空间参考和原点。对外分享前请检查导出内容。

## 仓库范围

仅包含通用源码、构建配置和应用图标。不要提交用户数据、测试素材、日志、缓存或生成目录。第三方组件的许可声明随构建产物提供。
