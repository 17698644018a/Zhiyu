using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using ExcelDataReader;

internal static class RosterFile {
    internal static string Read(string path) {
        if(new FileInfo(path).Length>2000000) throw new InvalidDataException();
        string ext=Path.GetExtension(path).ToLowerInvariant();
        if(ext==".json") return File.ReadAllText(path,DesktopPolicy.Utf8);
        if(ext!=".xlsx" && ext!=".csv") throw new InvalidDataException();
        if(ext==".xlsx") using(var z=ZipFile.OpenRead(path)) {
            long total=0;
            foreach(var part in z.Entries) if((total+=part.Length)>16000000) throw new InvalidDataException();
        }
        var rows=new List<string[]>();
        using(var stream=File.OpenRead(path))
        using(var reader=ext==".xlsx"?ExcelReaderFactory.CreateOpenXmlReader(stream):
            ExcelReaderFactory.CreateCsvReader(stream,new ExcelReaderConfiguration {
                AutodetectSeparators=new[]{',',';','\t'},FallbackEncoding=DesktopPolicy.Utf8
            })) {
            if(reader.FieldCount>8) throw new InvalidDataException();
            while(reader.Read()) {
                var row=new List<string>();
                for(int i=0;i<reader.FieldCount;i++) row.Add(Convert.ToString(reader.GetValue(i)).Trim());
                while(row.Count>0 && row[row.Count-1]=="") row.RemoveAt(row.Count-1);
                if(row.Count==0) continue;
                if(rows.Count>=1001) throw new InvalidDataException();
                rows.Add(row.ToArray());
            }
        }
        using(var mem=new MemoryStream()) {
            new DataContractJsonSerializer(typeof(List<string[]>)).WriteObject(mem,rows);
            return DesktopPolicy.Utf8.GetString(mem.ToArray());
        }
    }
}

internal sealed partial class GlassWindow {
    private readonly Dictionary<string,AccountWindow> windows=new Dictionary<string,AccountWindow>();
    private bool selecting;
    [DataContract] internal class RosterEvent {
        [DataMember] public string kind="accountEvent";
        [DataMember] public string id;
        [DataMember] public string status;
        [DataMember] public string payload;
    }
    private void Report(string id,string status,string payload=null) {
        try {
            if(IsDisposed || Disposing || web==null || !DesktopPolicy.IsAppDocument(web.CoreWebView2.Source)) return;
            using(var mem=new MemoryStream()) {
                new DataContractJsonSerializer(typeof(RosterEvent)).WriteObject(mem,new RosterEvent{id=id,status=status,payload=payload});
                web.CoreWebView2.PostWebMessageAsJson(DesktopPolicy.Utf8.GetString(mem.ToArray()));
            }
        } catch(Exception) { }
    }
    private void HandleAccount(ExportRequest r) {
        if(r.kind=="runtime"){Configure(r.payload);return;}
        if(r.kind=="accountList") {
            foreach(var pair in windows) Report(pair.Key,pair.Value.DisplayStatus);
            return;
        }
        if(r.kind=="accountImport") {
            if(selecting) return;
            selecting=true;
            try {
                using(var picker=new OpenFileDialog {Title="导入账号别名清单",Filter="账号清单|*.xlsx;*.csv;*.json",RestoreDirectory=true}) {
                    if(picker.ShowDialog(this)!=DialogResult.OK) {Report(r.id,"cancel");return;}
                    Report(r.id,"preview",RosterFile.Read(picker.FileName));
                }
            } catch(Exception) { Report(r.id,"badFile"); }
            finally {selecting=false;}
            return;
        }
        if(r.kind!="accountOpen" || String.IsNullOrWhiteSpace(r.payload) || r.payload.Length>100) return;
        AccountWindow old;
        if(windows.TryGetValue(r.id,out old)) {
            if(old.WindowState==FormWindowState.Minimized) old.WindowState=FormWindowState.Normal;
            old.Wake();old.Activate(); Report(r.id,old.DisplayStatus);return;
        }
        if(windows.Count>=maxWindows){Report(r.id,"limit");return;}
        if(!DesktopPolicy.IsMuseLink(r.url)) {Report(r.id,"badLink");return;}
        try {
            var w=new AccountWindow(profile,r.id,r.payload,r.url,s=>Report(r.id,s));
            w.FormClosed+=delegate {windows.Remove(r.id);Report(r.id,"closed");};
            windows.Add(r.id,w);
            w.Show(this);
        } catch(Exception){windows.Remove(r.id);Report(r.id,"closed");Report(r.id,"openFailed");}
    }
}

internal sealed partial class AccountWindow:Form {
    readonly string folder, startPage;
    readonly Action<string> report;
    readonly Label notice=new Label{Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,AutoEllipsis=true};
    readonly Button confirm=new Button{Dock=DockStyle.Right,Text="本人已核对登录",Width=146,Enabled=false};
    readonly WebView2 view=new WebView2{Dock=DockStyle.Fill,Visible=false};
    internal string Status="starting";
    bool failed,confirmed;
    internal static bool SameFolder(string actual,string expected) {
        if(String.IsNullOrWhiteSpace(actual) || !Path.IsPathRooted(actual)) return false;
        return String.Equals(Path.GetFullPath(actual).TrimEnd('\\'),Path.GetFullPath(expected).TrimEnd('\\'),StringComparison.OrdinalIgnoreCase);
    }
    internal static bool Allowed(string uri) {
        Uri u;
        return Uri.TryCreate(uri,UriKind.Absolute,out u) && u.Scheme=="https" && u.IsDefaultPort &&
            u.UserInfo=="" && (u.IdnHost=="muse.ai" || u.IdnHost=="www.muse.ai");
    }
    internal AccountWindow(string boardFolder,string id,string label,string page,Action<string> notify) {
        if(!DesktopPolicy.IsRequestId(id) || !DesktopPolicy.IsMuseLink(page))throw new ArgumentException();
        folder=Path.Combine(Path.GetDirectoryName(boardFolder),"Accounts14",id);
        startPage=page;report=notify;
        Text=label+"  ·  "+id.Substring(0,8)+"  |  知屿";
        Size=new Size(1050,760);MinimumSize=new Size(540,420);
        StartPosition=FormStartPosition.CenterParent;
        var bar=new Panel{Dock=DockStyle.Top,Height=56,BackColor=Color.FromArgb(32,34,61),Padding=new Padding(10)};
        notice.ForeColor=Color.White;
        bar.Controls.Add(notice);bar.Controls.Add(confirm);
        Controls.Add(view); Controls.Add(bar);
        confirm.Click+=delegate {
            confirmed=!confirmed;
            confirm.Text=confirmed?"重置登录标记":"本人已核对登录";
            UpdateStatus(confirmed?"verified":"open",confirmed?"本次登录已手动核对":"请核对网页中的账号");
        };
        PrepareSleep();
        Shown+=async delegate {await Start();};
    }
    void UpdateStatus(string state,string msg){
        if(IsDisposed || Disposing)return;
        Status=state;notice.Text=msg;report(DisplayStatus);
    }
    void StopSession(string reason) {
        if(IsDisposed || Disposing || failed)return;
        asleep=false;wakeButton.Visible=false;failed=true;confirm.Enabled=false;view.Visible=false;
        UpdateStatus("error",reason);
        BeginInvoke(new Action(()=>{if(!view.IsDisposed)view.Dispose();}));
    }
    async System.Threading.Tasks.Task Start() {
        UpdateStatus("starting","正在检查独立目录…");
        try {
            var dir=Directory.CreateDirectory(folder);
            for(var d=dir;d!=null;d=d.Parent)
                if((d.Attributes & FileAttributes.ReparsePoint)!=0)throw new IOException();
            var env=await CoreWebView2Environment.CreateAsync(null,folder,new CoreWebView2EnvironmentOptions{ExclusiveUserDataFolderAccess=true});
            if(IsDisposed || Disposing)return;
            if(!SameFolder(env.UserDataFolder,folder))throw new IOException();
            await view.EnsureCoreWebView2Async(env);
            if(IsDisposed || Disposing)return;
            var w=view.CoreWebView2;
            if(!SameFolder(w.Environment.UserDataFolder,folder))throw new IOException();
            w.Settings.AreHostObjectsAllowed=false;w.Settings.IsWebMessageEnabled=false;
            w.Settings.AreDevToolsEnabled=false;w.Settings.AreDefaultContextMenusEnabled=false;
            w.Settings.IsPasswordAutosaveEnabled=false;w.Settings.IsGeneralAutofillEnabled=false;
            w.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
            w.DownloadStarting+=(s,e)=>e.Cancel=true;
            w.NewWindowRequested+=(s,e)=>{
                e.Handled=true;
                if(e.IsUserInitiated && Allowed(e.Uri)) w.Navigate(e.Uri);
                else notice.Text="已拦截外部弹窗，当前仅支持站内登录。";
            };
            w.NavigationStarting+=(s,e)=>{
                if(!Allowed(e.Uri)){e.Cancel=true;notice.Text="已阻止跳转到站外，当前仅支持 Muse 站内登录。";return;}
                confirm.Enabled=false;
            };
            w.NavigationCompleted+=(s,e)=>{
                if(failed || IsDisposed)return;
                if(!e.IsSuccess || !Allowed(w.Source)){
                    confirmed=false;confirm.Enabled=false;confirm.Text="本人已核对登录";
                    UpdateStatus("blocked","页面未能加载或站外跳转被阻止，请检查网络及登录方式。");return;
                }
                confirm.Enabled=true;
                UpdateStatus(confirmed?"verified":"open",new Uri(w.Source).Host+"  ·  目录已核验  ·  "+(confirmed?"本次已手动核对":"请本人登录并核对账号"));
            };
            w.ProcessFailed+=(s,e)=>{
                if(e.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                   e.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited)
                    StopSession("此窗口运行异常，请关闭后重开。");
            };
            view.Visible=true;
            UpdateStatus("loading","目录已核验，正在打开 Muse…");
            #if LOCAL_SMOKE
            LocalSmoke.Route(w,env);
#endif
            w.Navigate(startPage);
        } catch(Exception){StopSession("独立环境启动或目录校验失败，已停止。请关窗后重试。");}
    }
}
