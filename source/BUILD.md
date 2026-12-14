# 知屿 1.7 Windows 构建记录

从完整包解压后的 source 目录执行以下命令。

    python -B prepare_app.py workbench/Muse-Glass.html ../app/Muse-Glass.html
    .\BUILD-WINDOWS.cmd
    node tests/reliability.test.cjs

prepare_app.py 合并账号页面、知识中心 knowledge-store.js、knowledge-service.js、knowledge-ui.js、knowledge-ui.css 和桌面桥接，生成 CSP 脚本哈希。请用生成后的 app 页面。Windows 编译结果为 source\Zhiyu.rebuilt.exe。复制到独立发布目录并改名为 Zhiyu.exe，并将 MuseGlass.exe.config 复制为 Zhiyu.exe.config，保留原 EXE 配置、四个 DLL、app、账号模板和许可证，重新生成 SHA256.txt。build.sh 是备用交叉编译路径，本轮仅验证 Windows。

依赖沿用 WebView2 SDK 1.0.2903.40。新增 ExcelDataReader 3.8.0 的 net462 库处理 CSV、XLSX，随附 MIT 许可。来源为 https://www.nuget.org/packages/ExcelDataReader/3.8.0 。账号目录和启动校验参考 https://github.com/ldjx7/multi-agent-account-manager/tree/cd2d41165c2dd83b6fcb87db03d0a1d5c0167174 的设计，在 WinForms 上独立实现。

## 验证

界面测试使用 Node.js、Playwright 1.65.1，设置 CHROMIUM_PATH 为测试浏览器路径，从客户端根目录运行 node source/tests/desktop-smoke.cjs . 。测试脚本使用离线页面和独立临时资料，模拟原生保存与清单选择。
Windows 原生测试在解压副本根目录、PowerShell 中执行以下命令，最后一个参数使用专用临时目录。LOCAL_SMOKE 只对测试程序生效，拦截模拟账号窗口的网页请求并返回本地测试页。不要给发布程序添加此编译符号。

    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /platform:x64 /target:exe /define:LOCAL_SMOKE /main:LocalSmoke /out:NativeCheck.exe /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Runtime.Serialization.dll /r:System.Xml.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:ExcelDataReader.dll /r:Microsoft.Web.WebView2.Core.dll /r:Microsoft.Web.WebView2.WinForms.dll source\MuseGlass.cs source\DesktopPolicy.cs source\Accounts.cs source\Runtime.cs source\PublicPage.cs source\Knowledge.cs /r:System.Net.Http.dll /r:System.Web.Extensions.dll source\tests\NativeSmoke.cs
    .\NativeCheck.exe .\test-data

未验证真实网站登录、站外身份提供商、真实保存窗口或长时间压力运行。切回 1.3 可能丢失新增账号索引。账号隔离不涵盖操作系统级用户、设备和网络隔离。

Runtime.cs 管理后台窗口及系统内存监测。NativeSmoke.cs 以内部模拟网页测试 10 个窗口、第 11 个受限、后台保活数量、模拟超时、挂起与唤醒。测试环境有 16 GB 内存，主动在系统内存使用率达到 86% 时停止继续增加窗口。测试程序退出时曾输出一行未指明文件的写入警告，退出码 0，未定位来源。

## 1.5 知识中心

入口在 workbench/Muse-Glass.html 的导航。IndexedDB 使用 muse-glass-knowledge，独立于原工作台。编译入口声明 .NET Framework 4.8 目标以使 HTTPS 默认协议正确工作。PublicPage.cs 只读取经验证的公开 HTTPS 静态网页，超时及受限站点保留本地内容。Knowledge.cs 负责消息校验后的网页读取、按需模型请求和备份写入。模型选用 deepseek-flash 和 JSON 输出，参考 https://api-docs.deepseek.com/ 与 https://api-docs.deepseek.com/guides/json_mode 。按用户勾选调用，密钥仅存进程内存。没有新增运行库。收藏整理借鉴 Karakeep 的工作方式，没有引入它的服务或代码。

从完整包根目录使用上文的 Node 环境运行 node source/tests/knowledge-store.cjs 与 node source/tests/knowledge-smoke.cjs。后者验证了批量导入、去重、收藏、编辑、搜索、刷新、备份恢复、网络失败及 540px 窄窗口。模型接口、文件对话框及联网读页响应使用模拟消息。原生离线测试已覆盖实际页面加载、笔记归类、读取密钥配置状态和多窗口测试。未使用真实 API 密钥。独立网页读取实测 example.com 成功，GitHub 仓库有过成功及多次超时。原生测试退出曾有写入及图像解码警告，断言及测试退出码均通过。

## 1.6 网站空间与助手
Sites.cs 管理独立浏览器，Chat.cs 负责助手请求，Shell.cs 处理网站事件和诊断。网页入口合并 sites、helper 和 shell 的脚本与样式。保留历史内部文件名、虚拟域名和数据路径以兼容旧版。分屏与侧栏交互参考 https://github.com/F1re-03/kamo-releases/releases 的产品思路，未使用其程序或代码。
在客户端根目录运行 node source/tests/workspace-smoke.cjs 测试场景和搜索。NativeSmoke.cs 需以 LOCAL_SMOKE 宏和 LocalSmoke 入口独立构建，传入独立临时目录，测试程序不可分发。

## 1.7 升级与测试
保留 zhiyu.sites.16 存储键、Sites16 数据目录和旧版页面来源。参考用户提供的 Kamo 1.0.28 标签管理思路，独立实现。未引入 Kamo 程序或叠号同步服务，未增加第三方运行库。
网站测试 node source/tests/workspace-smoke.cjs 从客户端根目录运行。NativeSmoke 只允许使用临时测试目录，测试会清理其创建的网站数据，禁止指向真实配置。检查分屏、草稿、休眠及同域入口隔离。
参考 https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/user-data-folder 与 https://api-docs.deepseek.com/api/create-chat-completion 。
