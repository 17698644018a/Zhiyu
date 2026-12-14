@echo off
setlocal
cd /d "%~dp0"
set "csc=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%csc%" exit /b 2
if not exist "..\Microsoft.Web.WebView2.Core.dll" exit /b 3
"%csc%" /nologo /codepage:65001 /platform:x64 /target:winexe /optimize+ /out:Zhiyu.rebuilt.exe /win32manifest:desktop.manifest /win32icon:MuseGlass.ico /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Runtime.Serialization.dll /r:System.Xml.dll /r:"..\Microsoft.Web.WebView2.Core.dll" /r:"..\Microsoft.Web.WebView2.WinForms.dll" /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:"..\ExcelDataReader.dll" MuseGlass.cs DesktopPolicy.cs Accounts.cs Runtime.cs PublicPage.cs Knowledge.cs Shell.cs Sites.cs Chat.cs /r:System.Net.Http.dll /r:System.Web.Extensions.dll
exit /b %ERRORLEVEL%
