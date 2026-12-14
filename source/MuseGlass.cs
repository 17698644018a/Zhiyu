using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]
[assembly: System.Reflection.AssemblyTitle("知屿")]
[assembly: System.Reflection.AssemblyDescription("知屿 本地工作台")]
[assembly: System.Reflection.AssemblyProduct("知屿")]
[assembly: System.Reflection.AssemblyVersion("1.7.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.7.0.0")]

internal sealed partial class GlassWindow : Form {
    private readonly string profile = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MuseGlassDesktop", "WebView2");
    private readonly Panel cover = new Panel { Dock = DockStyle.Fill, BackColor = Color.FromArgb(24, 27, 42) };
    private readonly Label notice = new Label {
        Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, ForeColor = Color.White, Padding = new Padding(24)
    };
    private readonly Button retry = new Button { Text = "重试", AutoSize = true, Visible = false };
    private readonly Button close = new Button { Text = "关闭", AutoSize = true };
    private WebView2 web;
    private bool starting, exporting, checkingExit, exitApproved;

    [DataContract]
    private sealed class ExportRequest {
        [DataMember] public string url { get; set; }
        [DataMember] public string kind { get; set; }
        [DataMember] public string id { get; set; }
        [DataMember] public string payload { get; set; }
    }

    [STAThread]
    private static void Main() {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool first;
        using (var singleton = new Mutex(true, @"Local\MuseGlassDesktop-1", out first)) {
            if (!first) {
                MessageBox.Show("知屿 已打开，请从任务栏切换。", "知屿", MessageBoxButtons.OK);
                return;
            }
            try {
                using (var window = new GlassWindow()) Application.Run(window);
            } catch (Exception e) {
                MessageBox.Show("知屿 未能启动。请完整解压文件并确认已安装 .NET Framework 4.8 与 WebView2 Runtime。\n\n" +
                    e.GetType().Name + " (0x" + e.HResult.ToString("X8") + ")", "知屿", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }

    private GlassWindow() {
        Text = "知屿 1.7 · Windows 工作台";
        var icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        if (icon != null) Icon = icon;
        AutoScaleMode = AutoScaleMode.Dpi;
        Font = SystemFonts.MessageBoxFont;
        StartPosition = FormStartPosition.CenterScreen;
        var display = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(1220, display.Width), Math.Min(820, display.Height));
        MinimumSize = new Size(Math.Min(540, display.Width), Math.Min(420, display.Height));
        var actions = new FlowLayoutPanel {
            Dock = DockStyle.Bottom, Height = 54, FlowDirection = FlowDirection.RightToLeft, Padding = new Padding(8)
        };
        actions.Controls.Add(close);
        actions.Controls.Add(retry);
        cover.Controls.Add(notice);
        cover.Controls.Add(actions);
        Controls.Add(cover);
        close.Click += delegate { Close(); };
        retry.Click += delegate { StartBoard(); };
        Shown += delegate { StartBoard(); };
        FormClosing += ConfirmClose;
        StartMonitor();
        FormClosed+=delegate {DisposeSites();};
    }

    private async void ConfirmClose(object sender, FormClosingEventArgs e) {
        if (e.CloseReason != CloseReason.UserClosing || exitApproved || cover.Visible || web == null) return;
        e.Cancel = true;
        if (checkingExit || exporting) return;
        checkingExit = true;
        try {
            bool hasDialog = true;
            try {
                var check = web.ExecuteScriptAsync("Boolean(document.querySelector('dialog[open]') || window.knowledgeHasDraft?.() || window.helperHasDraft?.() || window.siteUnsaved?.())");
                if (await System.Threading.Tasks.Task.WhenAny(check, System.Threading.Tasks.Task.Delay(2000)) == check)
                    hasDialog = await check != "false";
            } catch (Exception) { }
            if (IsDisposed || Disposing || exporting) return;
            if (hasDialog && MessageBox.Show(this,
                "可能有未保存的输入。确定退出？",
                "知屿", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
            exitApproved = true;
            BeginInvoke(new Action(Close));
        } finally { checkingExit = false; }
    }

    private void ShowStatus(string text, bool allowRetry) {
        if (IsDisposed) return;
        notice.Text = text;
        retry.Visible = allowRetry;
        if (web != null && !web.IsDisposed) web.Visible = false;
        cover.Visible = true;
        cover.BringToFront();
    }

    private async void StartBoard() {
        if (starting || IsDisposed) return;
        starting = true;
        ShowStatus("正在加载 知屿 本地工作台…", false);
        if (web != null) { DisposeSites();Controls.Remove(web); web.Dispose(); web = null; }
        try {
            var assets = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
            if (!File.Exists(Path.Combine(assets, "Muse-Glass.html"))) {
                ShowStatus("缺少工作台文件。请完整解压压缩包，不要只复制 exe。", true);
                return;
            }
            Directory.CreateDirectory(profile);
            var options = new CoreWebView2EnvironmentOptions();
            var env = await CoreWebView2Environment.CreateAsync(null, profile, options);
            if (IsDisposed || Disposing) return;
            web = new WebView2 { Dock = DockStyle.Fill, Visible = true };
            Controls.Add(web);
            cover.BringToFront();
            if(!AccountWindow.SameFolder(env.UserDataFolder,profile)) throw new IOException();
            await web.EnsureCoreWebView2Async(env);
            if (IsDisposed || Disposing) return;
            var w = web.CoreWebView2;
            w.Settings.AreHostObjectsAllowed = false;
            w.Settings.AreDevToolsEnabled = false;
            w.Settings.AreDefaultContextMenusEnabled = false;
            w.Settings.AreBrowserAcceleratorKeysEnabled = false;
            w.Settings.IsStatusBarEnabled = false;
            w.Settings.IsZoomControlEnabled = true;
            w.Settings.IsWebMessageEnabled = true;
            w.SetVirtualHostNameToFolderMapping(DesktopPolicy.Host, assets, CoreWebView2HostResourceAccessKind.Deny);
            w.NavigationStarting += (s, e) => { if (!DesktopPolicy.IsAppDocument(e.Uri)) e.Cancel = true; };
            w.FrameNavigationStarting += (s, e) => { e.Cancel = true; };
            w.PermissionRequested += (s, e) => { e.State = CoreWebView2PermissionState.Deny; };
            w.NewWindowRequested += (s, e) => {
                e.Handled = true;
                if (e.IsUserInitiated && DesktopPolicy.IsMuseLink(e.Uri)) {
                    string url = e.Uri;
                    BeginInvoke(new Action(() => {
                        try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
                        catch (Exception) { MessageBox.Show(this, "无法打开系统默认浏览器。", "知屿"); }
                    }));
                }
            };
            w.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
            w.WebResourceRequested += (s, e) => {
                if (!DesktopPolicy.IsAppResource(e.Request.Uri))
                    e.Response = env.CreateWebResourceResponse(new MemoryStream(), 403, "Blocked", "Content-Type: text/plain");
            };
            w.DownloadStarting += (s, e) => { e.Cancel = true; };
            w.WebMessageReceived += (s, e) => ReceiveBackup(w, e);
            w.NavigationCompleted += (s, e) => {
                if (IsDisposed || Disposing) return;
                if (!e.IsSuccess || !DesktopPolicy.IsAppDocument(w.Source)) {
                    ShowStatus("本地工作台没有打开。可重试，原数据未被改动。\n" + e.WebErrorStatus, true);
                    return;
                }
                cover.Visible = false;
                web.Visible = true;
                web.Focus();
            };
            w.ProcessFailed += (s, e) => {
                if (IsDisposed || Disposing) return;
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                    e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                    e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive) {
                    ShowStatus("工作台进程没有正常响应。可重试或关闭后重新打开。\n未保存的编辑可能丢失。", true);
                }
            };
            await w.AddScriptToExecuteOnDocumentCreatedAsync("Object.defineProperty(window,'museGlassDesktop',{value:true});");
            if (!IsDisposed && !Disposing) w.Navigate(DesktopPolicy.Page);
        } catch (WebView2RuntimeNotFoundException) {
            ShowStatus("未找到 Microsoft Edge WebView2 Runtime。\n请从 Microsoft 安装 Evergreen Runtime，再点重试。", true);
        } catch (Exception e) {
            if (!IsDisposed && !Disposing)
                ShowStatus("WebView2 没能启动。请检查运行时及用户文件夹权限，然后重试。\n" +
                    e.GetType().Name + " (0x" + e.HResult.ToString("X8") + ")", true);
        } finally {
            starting = false;
        }
    }

    private void ReceiveBackup(CoreWebView2 w, CoreWebView2WebMessageReceivedEventArgs e) {
        if (!DesktopPolicy.IsAppDocument(e.Source) || !DesktopPolicy.IsAppDocument(w.Source)) return;
        ExportRequest request;
        try {
            var json = e.WebMessageAsJson;
            if (json.Length > DesktopPolicy.BackupMax * 2 + 512) return;
            using (var stream = new MemoryStream(DesktopPolicy.Utf8.GetBytes(json)))
                request = (ExportRequest)new DataContractJsonSerializer(typeof(ExportRequest)).ReadObject(stream);
        } catch (Exception) { return; }
        if (request == null || !DesktopPolicy.IsRequestId(request.id)) return;
        if(request.kind=="siteLayout"||request.kind=="siteAction") {
            BeginInvoke(new Action(()=>{if(!IsDisposed&&web!=null&&web.CoreWebView2==w)SiteCommand(request);}));return;
        }
        if(request.kind=="kbChat"){BeginInvoke(new Action(()=>ChatCommand(request)));return;}
        if(request.kind=="kbDiagnostics"){BeginInvoke(new Action(()=>Diagnostics(request)));return;}
        if(request.kind!=null && request.kind.StartsWith("kb", StringComparison.Ordinal)){
            BeginInvoke(new Action(()=>KnowledgeCommand(request)));return;
        }
        if(request.kind!="backup") { BeginInvoke(new Action(()=>HandleAccount(request)));return; }
        if (exporting) { Ack(w, request.id, "error"); return; }
        exporting = true;
        // Show modal UI outside the WebView2 event callback.
        BeginInvoke(new Action(() => {
            string status = "error";
            try {
                var bytes = DesktopPolicy.BackupBytes(request.payload);
                using (var dialog = new SaveFileDialog {
                    Title = "保存 知屿 任务备份", Filter = "JSON 备份 (*.json)|*.json", DefaultExt = "json",
                    FileName = "Zhiyu-Tasks-1.7.json", AddExtension = true, OverwritePrompt = true, RestoreDirectory = true
                }) {
                    if (dialog.ShowDialog(this) == DialogResult.OK) {
                        DesktopPolicy.WriteBackup(dialog.FileName, bytes);
                        status = "saved";
                    } else status = "cancelled";
                }
            } catch (Exception) { }
            finally {
                exporting = false;
                Ack(w, request.id, status);
            }
        }));
    }

    private void Ack(CoreWebView2 w, string id, string status) {
        try {
            if (!IsDisposed && !Disposing && DesktopPolicy.IsAppDocument(w.Source))
                w.PostWebMessageAsJson("{\"kind\":\"backupAck\",\"id\":\"" + id + "\",\"status\":\"" + status + "\"}");
        } catch (Exception) { }
    }
}
