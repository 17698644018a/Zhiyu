using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed partial class GlassWindow {
    public sealed class SiteRect {
        public bool? pinned {get;set;}
        public string id {get;set;} public string url {get;set;} public string label {get;set;}
        public double x {get;set;} public double y {get;set;} public double w {get;set;} public double h {get;set;}
        internal bool Valid() {
            return ValidSiteId(id) && SiteUrl(url) && x>=0 && y>=0 && w>0 && h>0 &&
                x+w<=1.00001 && y+h<=1.00001;
        }
    }
    static bool ValidSiteId(string id) {
        return id!=null && id.Length==32 && System.Text.RegularExpressions.Regex.IsMatch(id,"^[0-9a-f]{32}$");
    }
    internal static bool SiteUrl(string value) {
        Uri u;
        return !String.IsNullOrEmpty(value) && value.StartsWith("https://",StringComparison.OrdinalIgnoreCase)
            && value.IndexOfAny(new[]{(char)92,(char)13,(char)10,(char)9})<0 && Uri.TryCreate(value,UriKind.Absolute,out u)
            && u.Scheme=="https" && u.UserInfo=="" && u.Host.Length>0;
    }
    sealed class SitePane {
        internal readonly WebView2 view=new WebView2{Visible=false};
        internal string id,home,state="loading",message="";
        internal CoreWebView2 core;
        internal bool shown,closed,pinned;
        internal int generation;
        internal ulong navigation;
    }
    readonly Dictionary<string,SitePane> sites=new Dictionary<string,SitePane>();
    void SiteStatus(SitePane p,string state,string text="") {
        if(p.closed || IsDisposed || Disposing)return;
        if(state=="loading" || state=="ready" || state=="error"){p.state=state;p.message=text;}
        string url="",title="";
        try {
            if(p.core!=null && SiteUrl(p.core.Source)){url=p.core.Source;title=p.core.DocumentTitle;}
        } catch(Exception){}
        SiteEvent(p.id,state,url,title,text);
    }
    readonly HashSet<string> clearing=new HashSet<string>(), pinnedSites=new HashSet<string>();
    readonly Dictionary<string,Task> opening=new Dictionary<string,Task>();
    static bool CanSleep(SitePane p) {
        return !p.closed && !p.shown && !p.pinned && p.state=="ready" && p.core!=null &&
            !p.core.IsDocumentPlayingAudio && !p.core.ContainsFullScreenElement && !p.view.ContainsFocus;
    }
    async Task DelaySleep(SitePane p,int delay) {
        int generation=++p.generation;
        try {
            if(!CanSleep(p))return;
            await Task.Delay(delay);
            if(generation!=p.generation || !CanSleep(p))return;
            if(await p.core.TrySuspendAsync() && !p.closed && (generation!=p.generation || !CanSleep(p)))
                p.core.Resume();
        } catch(Exception){}
    }
    async void SleepSite(SitePane p) {await DelaySleep(p,60000);}
    void SetPinned(string id,bool value) {
        if(value)pinnedSites.Add(id);else pinnedSites.Remove(id);
        SitePane p;
        if(!sites.TryGetValue(id,out p) || p.pinned==value)return;
        p.pinned=value;
        ++p.generation;
        if(value && p.core!=null)p.core.Resume();
        else if(!p.shown)SleepSite(p);
    }
#if LOCAL_SMOKE
    internal async Task<bool> SmokeSleep(string id) {
        var p=sites[id];
        if(!p.shown || p.pinned || p.state!="ready")return false;
        try {
            p.shown=false;p.view.Hide();
            var pending=DelaySleep(p,80);
            SetPinned(id,true);
            await pending;
            if(p.core.IsSuspended || CanSleep(p))return false;
            SetPinned(id,false);
            await DelaySleep(p,80);
            return p.core.IsSuspended;
        } finally {
            SetPinned(id,false);++p.generation;
            p.shown=true;p.view.Show();p.view.BringToFront();p.core.Resume();
        }
    }
#endif
    string SiteFolder(string id,bool create) {
        if(!ValidSiteId(id))throw new ArgumentException();
        string parent=Path.GetDirectoryName(profile);
        string root=Path.Combine(parent,"Sites16"),folder=Path.Combine(root,id);
        foreach(string path in new[]{parent,root,folder}){
            if(create)Directory.CreateDirectory(path);
            FileAttributes flags;
            try {flags=File.GetAttributes(path);}
            catch(FileNotFoundException){if(!create)return null;throw;}
            catch(DirectoryNotFoundException){if(!create)return null;throw;}
            if((flags & (FileAttributes.Directory|FileAttributes.ReparsePoint))!=FileAttributes.Directory)
                throw new IOException();
        }
        return folder;
    }
    static void CheckSiteTree(string folder) {
        foreach(var entry in new DirectoryInfo(folder).EnumerateFileSystemInfos()){
            if((entry.Attributes & FileAttributes.ReparsePoint)!=0)throw new IOException();
            if((entry.Attributes & FileAttributes.Directory)!=0)CheckSiteTree(entry.FullName);
        }
    }
    async Task ClearSiteFolder(string id,bool delete) {
        Task startup;
        if(opening.TryGetValue(id,out startup))await startup;
        string folder=SiteFolder(id,false);
        if(folder==null)return;
        await Task.Run(()=>CheckSiteTree(folder));
        if(SiteFolder(id,false)!=folder)throw new IOException();
        // A blank controller also works for aliases that have never opened in this session.
        var env=await CoreWebView2Environment.CreateAsync(null,folder,new CoreWebView2EnvironmentOptions{ExclusiveUserDataFolderAccess=true});
        if(!AccountWindow.SameFolder(env.UserDataFolder,folder))throw new IOException();
        var exited=new TaskCompletionSource<bool>();
        using(var blank=new WebView2{Visible=false}){
            Controls.Add(blank);
            await blank.EnsureCoreWebView2Async(env);
            var core=blank.CoreWebView2;
            if(!AccountWindow.SameFolder(core.Environment.UserDataFolder,folder))throw new IOException();
            uint pid=core.BrowserProcessId;
            env.BrowserProcessExited+=(s,e)=>{if(e.BrowserProcessId==pid)exited.TrySetResult(true);};
            if(!delete)await core.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.AllSite);
        }
        if(await Task.WhenAny(exited.Task,Task.Delay(10000))!=exited.Task)throw new IOException();
        if(delete)await Task.Run(()=>{
            if(SiteFolder(id,false)!=folder)throw new IOException();
            CheckSiteTree(folder);
            Directory.Delete(folder,true);
        });
    }
    async Task ClearSite(string id,bool delete) {
        if(!clearing.Add(id))return;
        bool ok=false;
        try {
            SitePane p;
            if(sites.TryGetValue(id,out p))CloseSite(p);
            await ClearSiteFolder(id,delete);
            if(delete)pinnedSites.Remove(id);
            ok=true;
        } catch(Exception){} finally {clearing.Remove(id);}
        if(!IsDisposed && !Disposing)
            SiteEvent(id,ok?"cleared":"clearFailed","","",ok?(delete?"已删除站点数据":"已清除本地登录状态"):"无法完成清理，请检查站点目录或稍后重试");
    }
    async void StartSite(SitePane p) {
        Task previous;
        opening.TryGetValue(p.id,out previous);
        var current=OpenSite(p,previous);
        opening[p.id]=current;
        await current;
        Task latest;
        if(opening.TryGetValue(p.id,out latest) && latest==current)opening.Remove(p.id);
    }
    async Task OpenSite(SitePane p,Task previous) {
        try {
            if(previous!=null)await previous;
            if(p.closed)return;
            string folder=SiteFolder(p.id,true);
            var env=await CoreWebView2Environment.CreateAsync(null,folder,new CoreWebView2EnvironmentOptions{ExclusiveUserDataFolderAccess=true});
            if(p.closed)return;
            if(!AccountWindow.SameFolder(env.UserDataFolder,folder))throw new IOException();
            await p.view.EnsureCoreWebView2Async(env);
            if(p.closed)return;
            var w=p.view.CoreWebView2;
            if(!AccountWindow.SameFolder(w.Environment.UserDataFolder,folder))throw new IOException();
            w.Settings.AreHostObjectsAllowed=false;
            w.Settings.IsWebMessageEnabled=false;
            w.Settings.AreDevToolsEnabled=false;
            w.Settings.AreDefaultContextMenusEnabled=false;
            w.Settings.IsPasswordAutosaveEnabled=false;
            w.Settings.IsGeneralAutofillEnabled=false;
            w.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
            w.DownloadStarting+=(s,e)=>e.Cancel=true;
            w.LaunchingExternalUriScheme+=(s,e)=>e.Cancel=true;
            w.NewWindowRequested+=(s,e)=>{
                e.Handled=true;
                if(e.IsUserInitiated && SiteUrl(e.Uri))w.Navigate(e.Uri);
            };
            w.NavigationStarting+=(s,e)=>{
                if(!SiteUrl(e.Uri)){e.Cancel=true;SiteStatus(p,"error","仅允许不含登录凭据的 HTTPS 网页");return;}
                p.navigation=e.NavigationId;
                SiteStatus(p,"loading");
            };
            w.IsDocumentPlayingAudioChanged+=delegate {if(!p.shown)SleepSite(p);};
            w.ContainsFullScreenElementChanged+=delegate {if(!p.shown)SleepSite(p);};
            w.SourceChanged+=delegate {SiteStatus(p,p.state,p.message);};
            w.DocumentTitleChanged+=delegate {SiteStatus(p,p.state,p.message);};
            w.NavigationCompleted+=(s,e)=>{
                if(e.NavigationId!=p.navigation)return;
                if(e.IsSuccess)SiteStatus(p,"ready");
                else if(e.WebErrorStatus!=CoreWebView2WebErrorStatus.OperationCanceled)
                    SiteStatus(p,"error","网页加载失败，请检查网络后刷新");
                if(!p.shown)SleepSite(p);
            };
            w.ProcessFailed+=(s,e)=>{
                if(e.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                   e.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited)
                    SiteStatus(p,"error","网页进程已退出，请关闭此页后重新打开");
            };
            p.view.KeyDown+=(s,e)=>{
                if(e.KeyData==(Keys.Control|Keys.K)){
                    e.Handled=e.SuppressKeyPress=true;
                    BeginInvoke(new Action(()=>SiteStatus(p,"shortcut")));
                }
            };
#if LOCAL_SMOKE
            LocalSmoke.Route(w,env);
#endif
            p.core=w;
            w.Navigate(p.home);
        } catch(Exception){SiteStatus(p,"error","站点隔离环境启动失败，请关闭此页后重试");}
    }
    void CloseSite(SitePane p) {
        p.closed=true;
        sites.Remove(p.id);
        p.view.Dispose();
    }
    void DisposeSites() {
        foreach(var p in new List<SitePane>(sites.Values))CloseSite(p);
    }
    void LayoutSites(SiteRect[] items) {
        var ids=new HashSet<string>();
        if(items==null || items.Length>2)throw new ArgumentException();
        foreach(var item in items)
            if(item==null || !item.Valid() || !ids.Add(item.id))throw new ArgumentException();
        foreach(var p in sites.Values)
            if(p.shown && !ids.Contains(p.id)){
                p.shown=false;p.view.Hide();SleepSite(p);
            }
        foreach(var item in items) {
            if(clearing.Contains(item.id))continue;
            if(item.pinned.HasValue)SetPinned(item.id,item.pinned.Value);
            SitePane p;
            bool fresh=!sites.TryGetValue(item.id,out p);
            if(fresh){
                if(sites.Count>=maxWindows){SiteEvent(item.id,"error","","","已打开 "+maxWindows+" 个站点，请先关闭不用的页面");continue;}
                p=new SitePane{id=item.id,pinned=pinnedSites.Contains(item.id)};
                sites.Add(p.id,p);
                Controls.Add(p.view);
            }
            p.home=item.url;
            int width=web.ClientSize.Width,height=web.ClientSize.Height;
            p.view.SetBounds(web.Left+(int)(item.x*width),web.Top+(int)(item.y*height),
                Math.Max(1,(int)(item.w*width)),Math.Max(1,(int)(item.h*height)));
            if(!p.shown){
                ++p.generation;p.shown=true;
                p.view.Show();p.view.BringToFront();
                if(p.core!=null)p.core.Resume();
                SiteStatus(p,p.state,p.message);
            }
            if(fresh)StartSite(p);
        }
    }
    async void SiteCommand(ExportRequest r) {
        SitePane p=null;
        try {
            if(r.kind=="siteLayout"){
                LayoutSites(new JavaScriptSerializer{MaxJsonLength=65536}.Deserialize<SiteRect[]>(r.payload));
                return;
            }
            if(r.kind!="siteAction" || !ValidSiteId(r.payload))return;
            if(r.url=="logout" || r.url=="delete"){await ClearSite(r.payload,r.url=="delete");return;}
            if(r.url=="pin" || r.url=="unpin"){SetPinned(r.payload,r.url=="pin");return;}
            if(!sites.TryGetValue(r.payload,out p))return;
            if(r.url=="close"){CloseSite(p);SiteEvent(p.id,"closed","","","");return;}
            var w=p.core;
            if(w==null || !p.shown)return;
            switch(r.url){
                case "back":if(w.CanGoBack)w.GoBack();break;
                case "forward":if(w.CanGoForward)w.GoForward();break;
                case "reload":w.Reload();break;
                case "home":w.Navigate(p.home);break;
                case "info":SiteStatus(p,"info");break;
                case "select":
                    ulong nav=p.navigation;
                    string json=await w.ExecuteScriptAsync("String(window.getSelection()||'').slice(0,4000)");
                    if(!p.closed && p.shown && nav==p.navigation){
                        string text=new JavaScriptSerializer{MaxJsonLength=25000}.Deserialize<string>(json)??"";
                        SiteStatus(p,"selection",text.Substring(0,Math.Min(text.Length,4000)));
                    }
                    break;
            }
        } catch(Exception){
            if(p!=null)SiteStatus(p,"error","网页操作失败，请重试");
            else SiteEvent("","error","","","站点地址或布局无效");
        }
    }
}
