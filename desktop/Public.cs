using System;
using System.IO;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Security.Cryptography;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly: AssemblyTitle("Terrain")]
[assembly: AssemblyProduct("Terrain 实景模型工作台")]
[assembly: AssemblyVersion("1.1.0.0")]
internal static class Program {
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern IntPtr LoadLibrary(string path);
 [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
 internal static readonly bool Verify=Array.IndexOf(Environment.GetCommandLineArgs(),"--verify-start")>=0;
 internal static readonly string Home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"TerrainPublic");
 internal static string Assets;
 internal static byte[] Resource(string name){
  using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
  using(var mem=new MemoryStream()){stream.CopyTo(mem);return mem.ToArray();}
 }
 static string Digest(byte[] data){using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(data)).Replace("-","");}
 static string Install(string dir,string name,byte[] data){
  Directory.CreateDirectory(dir);
  string path=Path.Combine(dir,name);
  if(File.Exists(path)&&Digest(File.ReadAllBytes(path))==Digest(data))return path;
  string tmp=path+"."+Guid.NewGuid().ToString("N");
  File.WriteAllBytes(tmp,data);
  try{
   if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
  }catch(IOException){if(!File.Exists(path)||Digest(File.ReadAllBytes(path))!=Digest(data))throw;}
  finally{if(File.Exists(tmp))File.Delete(tmp);}
  return path;
 }
 [STAThread] static void Main(){
  try{
   try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch(EntryPointNotFoundException){}
   Application.EnableVisualStyles();
   
   AppDomain.CurrentDomain.AssemblyResolve+=(sender,e)=>{
    string id=new AssemblyName(e.Name).Name;
    if(id=="Microsoft.Web.WebView2.Core"||id=="Microsoft.Web.WebView2.WinForms")return Assembly.Load(Resource(id));
    return null;
   };
   var html=Resource("ui");
   Assets=Path.Combine(Home,"app",Digest(html).Substring(0,16));
   Install(Assets,"index.html",html);html=null;
   var loader=Resource("loader");
   var dll=Install(Path.Combine(Home,"runtime",Digest(loader).Substring(0,16)),"WebView2Loader.dll",loader);
   if(LoadLibrary(dll)==IntPtr.Zero)throw new System.ComponentModel.Win32Exception();
   Install(Home,"WebView2-LICENSE.txt",Resource("license"));
   Install(Home,"WebView2-NOTICE.txt",Resource("notice"));
   Run();
  }catch(Exception ex){Fail(ex);}
 }
 [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
 static void Run(){Application.Run(new Studio());}
 internal static void Fail(Exception ex){
  if(Verify){Environment.ExitCode=2;return;}
  var cause=ex.GetBaseException();
  string reason=cause.GetType().Name=="WebView2RuntimeNotFoundException"?"未找到 Microsoft Edge WebView2 运行时，请安装后重试。":"工作台启动失败。";
  MessageBox.Show(reason+"\n"+cause.Message,"Terrain",MessageBoxButtons.OK,MessageBoxIcon.Warning);
 }
}
internal class Studio:Form {
 WebView2 browser=new WebView2();
 const string origin="https://terrain.local/";
 public Studio(){
  Text="Terrain · 实景模型工作台";
  Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
  BackColor=Color.FromArgb(22,25,28);
  MinimumSize=new Size(980,680);
  if(Program.Verify){ShowInTaskbar=false;Opacity=0;ClientSize=new Size(1440,900);Environment.ExitCode=3;}else WindowState=FormWindowState.Maximized;
  browser.Dock=DockStyle.Fill;
  browser.DefaultBackgroundColor=BackColor;
  Controls.Add(browser);
 }
 protected override async void OnShown(EventArgs e){
  base.OnShown(e);
  try{
   var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Program.Home,"profile"));
   await browser.EnsureCoreWebView2Async(env);
   var core=browser.CoreWebView2;
   core.Settings.AreDevToolsEnabled=false;
   core.Settings.IsZoomControlEnabled=false;core.Settings.IsPinchZoomEnabled=false;
   core.Settings.IsStatusBarEnabled=false;
   core.Settings.AreDefaultContextMenusEnabled=false;
   core.SetVirtualHostNameToFolderMapping("terrain.local",Program.Assets,CoreWebView2HostResourceAccessKind.DenyCors);
   core.NavigationStarting+=(s,a)=>{if(!a.Uri.StartsWith(origin,StringComparison.OrdinalIgnoreCase))a.Cancel=true;};
   core.NewWindowRequested+=(s,a)=>a.Handled=true;
   core.DownloadStarting+=(s,a)=>{
    var pending=a.GetDeferral();
    BeginInvoke(new Action(()=>{
     try{
      using(var d=new SaveFileDialog()){
       d.FileName=Path.GetFileName(a.ResultFilePath);d.Title="保存导出结果";d.RestoreDirectory=true;
       if(d.ShowDialog(this)==DialogResult.OK)a.ResultFilePath=d.FileName;else a.Cancel=true;
      }
     }finally{pending.Complete();}
    }));
   };
   EventHandler fit=(a,b)=>{
    if(browser.ClientSize.Width<200||browser.ClientSize.Height<200)return;
    using(var g=browser.CreateGraphics()){
     double zoom=Math.Min(1,Math.Min(browser.ClientSize.Width/1240.0,browser.ClientSize.Height/780.0)*96/g.DpiX);
     browser.ZoomFactor=Math.Max(0.5,zoom);
    }
   };
   browser.Resize+=fit;fit(null,EventArgs.Empty);
   if(Program.Verify)core.NavigationCompleted+=async(sender,args)=>{
    try{
     string ok=await core.ExecuteScriptAsync("!!(document.querySelector('#welcome') && !document.querySelector('#importModel').disabled && document.querySelector('canvas'))");
     if(args.IsSuccess&&ok=="true"&&!core.Settings.IsZoomControlEnabled&&!core.Settings.IsPinchZoomEnabled)Environment.ExitCode=0;
    }catch{Environment.ExitCode=4;}finally{Close();}
   };
   core.Navigate(origin+"index.html");
  }catch(Exception ex){if(!IsDisposed){Program.Fail(ex);Close();}}
 }
}
