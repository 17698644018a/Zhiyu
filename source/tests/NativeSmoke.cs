using System;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
internal sealed partial class GlassWindow {
    internal GlassWindow(string path):this(){profile=path;}
    internal WebView2 TestView {get{return web;}}
    internal async Task WindowTest(){
        CheckResources();
        if(!Configure("10,10,0")||Configure("0,5,2")||Configure("10,11,0"))throw new Exception("validation");
        for(int i=0;i<11;i++){
            if(SystemLoad()>=86)throw new Exception("memory guard");
            var key=i.ToString("x32");
            HandleAccount(new ExportRequest{kind="accountOpen",id=key,payload="test",url="https://muse.ai/"});
            if(i==10)break;
            var w=windows[key];w.Left=-8000;w.ShowInTaskbar=false;
            for(int j=0;j<100&&w.Status!="open";j++)await Task.Delay(100);
            if(w.Status!="open")throw new Exception("open "+i);
            if(i==0||i==3||i==9)Console.WriteLine("windows="+windows.Count+" memory="+SystemLoad()+"%");
        }
        if(windows.Count!=10)throw new Exception("limit");
        Activate();
        foreach(var w in windows.Values)w.BackgroundSince=DateTime.UtcNow.AddMinutes(-16);
        Configure("10,4,0");
        await Task.Delay(2200);
        int asleep=windows.Values.Count(w=>w.DisplayStatus=="sleeping");
        Console.WriteLine("asleep="+asleep+" memory="+SystemLoad()+"%");
        if(asleep<5||asleep>6)throw new Exception("warm slots");
        Configure("10,10,15");
        await Task.Delay(1500);
        if(windows.Values.Count(w=>w.DisplayStatus=="sleeping")<9)throw new Exception("idle");
        foreach(var w in windows.Values.ToArray())w.Close();
    }
    async Task CheckSiteJS(string expr,string label){
        for(int i=0;i<200;i++){
            if(await web.ExecuteScriptAsync("Boolean("+expr+")")=="true")return;
            await Task.Delay(100);
        }
        throw new Exception("Timeout "+label+" "+await web.ExecuteScriptAsync("document.querySelector('#sdError')?.textContent"));
    }
    async Task VerifyClear(){
        string key=sites.Keys.First(),other=sites.Keys.Last();
        string dir=Path.Combine(Path.GetDirectoryName(profile),"Sites16",key);
        if(!Directory.Exists(dir))throw new Exception("site missing");
        await sites[other].core.ExecuteScriptAsync("localStorage.test='B';document.cookie='test=B'");
        string edit="document.querySelector('[data-key=\\\""+key+"\\\"] [data-cmd=edit]').click();";
        await web.ExecuteScriptAsync("window.confirm=()=>true;"+edit+"$('#sdLogout').click()");
        await CheckSiteJS("!dialog.open && !siteClear && siteItems().length===2","logout");
        await web.ExecuteScriptAsync("openSiteById('"+key+"')");
        await LocalSmoke.Wait(()=>sites.ContainsKey(key)&&sites[key].shown&&sites[key].state=="ready","reopen");
        if(await sites[key].core.ExecuteScriptAsync("!localStorage.test&&!document.cookie")!="true")throw new Exception("login state remained");
        await web.ExecuteScriptAsync(edit+"$('#sdDel').click()");
        await CheckSiteJS("!dialog.open && !siteClear && siteItems().length===1","delete");
        if(Directory.Exists(dir))throw new Exception("directory remained");
        if(sites[other].core.IsSuspended)sites[other].core.Resume();
        if(await sites[other].core.ExecuteScriptAsync("localStorage.test==='B'&&document.cookie==='test=B'")!="true")throw new Exception("other site affected");
        await web.ExecuteScriptAsync("delete window.confirm");
        Console.WriteLine("PASS logout and delete A, preserve B");
    }
    internal async Task SiteTest(){
        string add=";$('#sdUrl').value='https://one.example/';$('#sdEdit').requestSubmit();true";
        if(await web.ExecuteScriptAsync("jump(7);document.querySelector('.sdEmpty [data-cmd=new]').click();$('#sdName').value='A'"+add)!="true")throw new Exception("first site");
        await LocalSmoke.Wait(()=>sites.Values.Count(p=>p.shown&&p.state=="ready")==1,"one");
        var a=sites.Values.First().core;
        await a.ExecuteScriptAsync("localStorage.test='A';document.cookie='test=A'");
        if(await web.ExecuteScriptAsync("document.querySelector('[data-cmd=split]').click();document.querySelector('.sdEmpty [data-cmd=new]').click();$('#sdName').value='B'"+add)!="true")throw new Exception("second site");
        await LocalSmoke.Wait(()=>sites.Values.Count(p=>p.shown&&p.state=="ready")==2,"two");
        var b=sites.Values.Last().core;
        if(b.Settings.IsWebMessageEnabled||await b.ExecuteScriptAsync("!localStorage.test&&!document.cookie")!="true"||await a.ExecuteScriptAsync("localStorage.test==='A'&&document.cookie==='test=A'")!="true")throw new Exception("isolation");
        await web.ExecuteScriptAsync("zySearch()");
        await LocalSmoke.Wait(()=>sites.Values.All(p=>!p.shown),"hide");
        await web.ExecuteScriptAsync("dismiss()");
        await LocalSmoke.Wait(()=>sites.Values.All(p=>p.shown),"show");
        await a.ExecuteScriptAsync("window.getSelection().selectAllChildren(document.body)");
        await web.ExecuteScriptAsync("document.querySelector('.sdPane [data-cmd=select]').click()");
        await Task.Delay(900);
        if(await web.ExecuteScriptAsync("$('#hpInput').value.includes('local test')")!="true")throw new Exception("selection");
        if(!await SmokeSleep(sites.Keys.First()))throw new Exception("smart sleep");
        Console.WriteLine("PASS smart sleep and pin");
        await VerifyClear();
        await web.ExecuteScriptAsync("jump(0)");
        DisposeSites();
        Console.WriteLine("PASS split sites isolation, command overlay, selection draft");
    }
    internal void ExitTest(){exitApproved=true;Close();}
}
class LocalSmoke{
    static string temp;
    static int result=1;
    static void Check(bool b,string s){if(!b)throw new Exception(s);}
    internal static void Route(CoreWebView2 w,CoreWebView2Environment env){
        w.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
        w.WebResourceRequested+=(s,e)=>{
            e.Response=env.CreateWebResourceResponse(new MemoryStream(System.Text.Encoding.ASCII.GetBytes("<html><body>local test</body></html>")),200,"OK","Content-Type: text/html");
        };
    }
    internal static async Task Wait(Func<bool> test,string label){
        for(int i=0;i<300;i++){if(test())return;await Task.Delay(100);}
        throw new Exception("Timeout "+label);
    }
    static void HideWindow(Form w){
        w.ShowInTaskbar=false;w.StartPosition=FormStartPosition.Manual;w.Left=-8000;
    }
    static async Task Run(GlassWindow host){
        await Wait(()=>host.TestView!=null&&host.TestView.CoreWebView2!=null&&host.TestView.CoreWebView2.Source==DesktopPolicy.Page,"host");
        var v=host.TestView;
        for(int i=0;i<100;i++){
            if(await v.ExecuteScriptAsync("!!(window.museGlassDesktop && typeof board!=='undefined' && board)")=="true")break;
            await Task.Delay(100);
        }
        Check(await v.ExecuteScriptAsync("jump(5);!!document.querySelector('#poolRows')")=="true","board");
        Console.WriteLine("PASS native board loaded");
        Check(await v.ExecuteScriptAsync("jump(6);document.querySelector('#kbInput').value='CAD 图纸';document.querySelector('#kbInput').dispatchEvent(new Event('input'));document.querySelector('#kbSave').click();kbCall('kbKeyState').then(x=>window.kbTest=x);true")=="true","kb");
        for(int k=0;k<60;k++){
            if(await v.ExecuteScriptAsync("window.kbTest===false&&document.querySelector('.kbCard')?.textContent.includes('室内设计')")=="true")break;
            await Task.Delay(100);
        }
        Check(await v.ExecuteScriptAsync("window.kbTest===false&&document.querySelector('.kbCard')?.textContent.includes('室内设计')")=="true","offline knowledge");
        Console.WriteLine("PASS offline knowledge collection, classification and WebView bridge");
        string folder=Path.Combine(temp,"WebView2");
        var a=new AccountWindow(folder,new string('a',32),"A","https://muse.ai/",s=>Console.WriteLine("A "+s));
        var b=new AccountWindow(folder,new string('b',32),"B","https://muse.ai/",s=>Console.WriteLine("B "+s));
        HideWindow(a);HideWindow(b);a.Show(host);b.Show(host);
        await Wait(()=>a.Status=="open"&&b.Status=="open","accounts");
        var x=a.Controls.OfType<WebView2>().First();var y=b.Controls.OfType<WebView2>().First();
        Check(!x.CoreWebView2.Settings.IsWebMessageEnabled&&!y.CoreWebView2.Settings.IsWebMessageEnabled,"bridge");
        Check(!AccountWindow.SameFolder(x.CoreWebView2.Environment.UserDataFolder,y.CoreWebView2.Environment.UserDataFolder),"path");
        Check(!AccountWindow.Allowed("https://muse.ai.example/"),"host restriction");
        await x.ExecuteScriptAsync("localStorage.setItem('test','A');document.cookie='test=A; Secure; Path=/'");
        Check(await y.ExecuteScriptAsync("!localStorage.test && !document.cookie")=="true","A to B");
        await y.ExecuteScriptAsync("localStorage.setItem('test','B');document.cookie='test=B; Secure; Path=/'");
        Check(await x.ExecuteScriptAsync("localStorage.test==='A' && document.cookie==='test=A'")=="true","B to A");
        await x.ExecuteScriptAsync("localStorage.clear();document.cookie='test=;Max-Age=0;Path=/'");
        a.Activate();
        b.Pause();
        await Wait(()=>b.DisplayStatus=="sleeping","suspend");
        Check(y.CoreWebView2.IsSuspended,"not suspended");
        b.Wake();
        Check(!y.CoreWebView2.IsSuspended,"wake");
        Console.WriteLine("PASS suspension and wake");
        a.Close();
        Check(await y.ExecuteScriptAsync("localStorage.test==='B' && document.cookie==='test=B'")=="true","after clearing A");
        b.Close();
        await host.SiteTest();await host.WindowTest();
        Console.WriteLine("PASS two WebView2 profiles, local storage and test cookies isolated, bridge disabled");
    }
    [STAThread] static int Main(string[] args){
        temp=Path.Combine(Path.GetFullPath(args[0]),"check-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(temp);
        foreach(string path in Directory.GetFiles("账号模板")){
            var s=RosterFile.Read(path);
            Check(s.Contains("设计一号")&&s.Contains("设计二号"),path);
            Console.WriteLine("PASS "+Path.GetExtension(path));
        }
        Application.EnableVisualStyles();
        using(var host=new GlassWindow(Path.Combine(temp,"WebView2"))){
            HideWindow(host);
            host.Shown+=async delegate{
                try{await Run(host);result=0;}
                catch(Exception ex){Console.WriteLine(ex.ToString());}
                finally{host.ExitTest();}
            };
            Application.Run(host);
        }
        return result;
    }
}

