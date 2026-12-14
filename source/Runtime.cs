using System;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

internal sealed partial class GlassWindow {
    readonly Timer runtimeTimer=new Timer{Interval=5000};
    int maxWindows=10, warmCount=4, idleMinutes=15;
    [StructLayout(LayoutKind.Sequential)]
    struct MemoryInfo {
        public uint length,load;
        public ulong total,available,pageTotal,pageAvailable,virtualTotal,virtualAvailable,extended;
    }
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GlobalMemoryStatusEx(ref MemoryInfo m);
    internal static int SystemLoad() {
        MemoryInfo info=new MemoryInfo();
        info.length=(uint)Marshal.SizeOf(info);
        return GlobalMemoryStatusEx(ref info)?(int)info.load:-1;
    }
    void StartMonitor(){
        runtimeTimer.Tick+=delegate {CheckResources();};
        FormClosed+=delegate {runtimeTimer.Dispose();};
        runtimeTimer.Start();
    }
    internal bool Configure(string input) {
        string[] parts=(input??"").Split(',');
        int max,warm,minutes;
        if(parts.Length!=3||!Int32.TryParse(parts[0],out max)||!Int32.TryParse(parts[1],out warm)||
            !Int32.TryParse(parts[2],out minutes)||max<1||warm<0||warm>max||minutes<0||minutes>1440)return false;
        maxWindows=max;warmCount=warm;idleMinutes=minutes;
        CheckResources();
        return true;
    }
    void CheckResources(){
        if(IsDisposed||Disposing)return;
        int load=SystemLoad();
        Report("runtime","memory",load.ToString());
        int index=0;
        foreach(var w in windows.Values.Where(x=>x.Eligible).OrderByDescending(x=>x.BackgroundSince).ToArray()){
            var age=(DateTime.UtcNow-w.BackgroundSince).TotalSeconds;
            if((index++>=warmCount && age>=10) || (idleMinutes>0 && age>=60.0*idleMinutes))
                w.Pause();
        }
    }
}

internal sealed partial class AccountWindow {
    internal DateTime BackgroundSince=DateTime.UtcNow;
    bool pausing,asleep;
    string previousMessage;
    readonly Button wakeButton=new Button{Dock=DockStyle.Fill,Text="已休眠 · 点击唤醒",Visible=false};
    internal bool Eligible {get{return !IsDisposed&&!Disposing&&!failed&&!asleep&&!pausing&&
        !ContainsFocus&&ActiveForm!=this&&(Status=="open"||Status=="verified");}}
    internal string DisplayStatus {get{return asleep?"sleeping":Status;}}
    void PrepareSleep(){
        Controls.Add(wakeButton);
        wakeButton.Click+=delegate {Wake();};
        Activated+=delegate {Wake();};
        Deactivate+=delegate {BackgroundSince=DateTime.UtcNow;};
    }
    internal async void Pause(){
        if(!Eligible)return;
        pausing=true;
        try{
            var w=view.CoreWebView2;
            view.Visible=false;
            w.MemoryUsageTargetLevel=CoreWebView2MemoryUsageTargetLevel.Low;
            bool ok=await w.TrySuspendAsync();
            if(IsDisposed||Disposing||failed)return;
            if(!ok||ContainsFocus||ActiveForm==this){
                w.Resume();w.MemoryUsageTargetLevel=CoreWebView2MemoryUsageTargetLevel.Normal;
                view.Visible=true;return;
            }
            asleep=true;
            previousMessage=notice.Text;
            notice.Text="后台休眠 · 网页计时和通知可能暂停";
            confirm.Enabled=false;wakeButton.Visible=true;
            report("sleeping");
        }catch(Exception){
            if(!IsDisposed&&!Disposing&&!failed){
                try{view.CoreWebView2.Resume();view.Visible=true;}
                catch(Exception){StopSession("休眠未完成，请关闭后重开。");}
            }
        }finally{pausing=false;}
    }
    internal void Wake(){
        BackgroundSince=DateTime.UtcNow;
        if(IsDisposed||Disposing||!asleep||failed)return;
        try{
            var w=view.CoreWebView2;
            w.Resume();w.MemoryUsageTargetLevel=CoreWebView2MemoryUsageTargetLevel.Normal;
            asleep=false;wakeButton.Visible=false;view.Visible=true;
            confirm.Enabled=true;notice.Text=previousMessage;
            report(Status);
        }catch(Exception){StopSession("唤醒失败，请关闭后重开。");}
    }
}
