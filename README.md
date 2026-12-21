# Terrain

Terrain 是一款离线实景三维模型转换工具。可将分块模型合并为单个 GLB，也可按原分块导出，或保留 OSGB 格式并降低精度。

## 使用

1. **导入模型**。选择静态 GLB、带 MTL 和贴图的 OBJ，或 OSGB 项目文件夹。
2. **裁切场地**。可绘制矩形、多边形或导入闭合直线 DXF 红线。滚轮缩放，右键、中键或空格加左键拖动平移。处理整个场地时可跳过此步。
3. **调整精度**。设置目标面数、贴图最长边和 JPEG 质量。
4. **导出模型**。选择 GLB 或 OBJ 资源包，按需合并或保留分块。大目录可在导入时选择分块直写 GLB。

如需保留 OSGB 格式，使用顶部的「OSGB 轻量化」选择最高层级或压缩贴图。层级调整适用于兼容的 OSGB v80 数据。

## 构建

安装 Node.js 22 或更高版本和 npm，在项目根目录执行以下命令。

```sh
npm ci
npm run build
```

使用支持 WebGL 2 的 Edge 或 Chrome 打开 `dist/Terrain.html`。

### Windows 桌面版

在 Windows x64 上安装 .NET Framework 4.8 和 WebView2 运行时，确保 PowerShell 允许执行本地脚本，然后运行以下命令。

```sh
npm run desktop
```

首次构建需要联网下载依赖和 WebView2 SDK。构建完成后，双击 `dist/Terrain.exe` 启动。

## 许可证

本仓库的原创代码采用 [GNU GPL 第 3 版](LICENSE)（GPL-3.0-only）。第三方组件和素材保留各自的许可。
