using System;
using System.IO;
using System.Windows.Forms;
using System.Web.Script.Serialization;

internal sealed partial class GlassWindow {
    void SiteEvent(string id,string state,string url,string title,string text){
        try {
            if(IsDisposed || Disposing || web==null || !DesktopPolicy.IsAppDocument(web.CoreWebView2.Source))return;
            if(state=="shortcut")web.Focus();
            web.CoreWebView2.PostWebMessageAsJson(new JavaScriptSerializer().Serialize(
                new {kind="siteEvent",id,state,url,title,text}));
        }catch(Exception){}
    }
    private void Diagnostics(ExportRequest r){
        string status="error";
        try{
            var diag=new {
                app="Zhiyu 1.7",os=Environment.OSVersion.Version.ToString(),dotnet=Environment.Version.ToString(),
                engine=web.CoreWebView2.Environment.BrowserVersionString, memoryPercent=SystemLoad(),
                openSites=sites.Count, openAccounts=windows.Count, maxWindows, warmCount, idleMinutes
            };
            using(var save=new SaveFileDialog{Title="导出诊断信息",FileName="Zhiyu-Diagnostics.json",Filter="JSON|*.json",DefaultExt="json",AddExtension=true,RestoreDirectory=true,OverwritePrompt=true}){
                if(save.ShowDialog(this)==DialogResult.OK){
                    DesktopPolicy.WriteBackup(save.FileName,DesktopPolicy.Utf8.GetBytes(new JavaScriptSerializer().Serialize(diag)));
                    status="ok";
                }else status="cancel";
            }
        }catch(Exception){}
        try{
            if(!IsDisposed && web!=null&&DesktopPolicy.IsAppDocument(web.CoreWebView2.Source))
                web.CoreWebView2.PostWebMessageAsJson(new JavaScriptSerializer().Serialize(new {kind="kbAck",id=r.id,status,value=true}));
        }catch(Exception){}
    }
}
