$ErrorActionPreference='Stop'
$env:PSModulePath="$PSHOME\Modules;$env:PSModulePath"
Set-Location -LiteralPath $PSScriptRoot
$version='1.0.4402.50'
$hash='CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
if(!(Test-Path sdk.zip)){
 Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile sdk.zip
}
if((Get-FileHash sdk.zip).Hash -ne $hash){throw 'WebView2 SDK checksum mismatch'}
Expand-Archive -Force sdk.zip -DestinationPath sdk
$ErrorActionPreference='Stop'
$compiler="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /win32icon:terrain.ico /out:../dist/Terrain.exe /r:sdk/lib/net462/Microsoft.Web.WebView2.Core.dll /r:sdk/lib/net462/Microsoft.Web.WebView2.WinForms.dll /resource:sdk/lib/net462/Microsoft.Web.WebView2.Core.dll,Microsoft.Web.WebView2.Core /resource:sdk/lib/net462/Microsoft.Web.WebView2.WinForms.dll,Microsoft.Web.WebView2.WinForms /resource:sdk/runtimes/win-x64/native/WebView2Loader.dll,loader /resource:sdk/LICENSE.txt,license /resource:sdk/NOTICE.txt,notice /resource:../dist/Terrain.html,ui Public.cs
if($LASTEXITCODE -ne 0){throw 'Build failed'}
