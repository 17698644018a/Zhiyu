#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
tc="$(realpath "${1:-../toolchain}")"
workbench="${2:-workbench/Muse-Glass.html}"
release="${3:-../dist/Zhiyu-1.7-Windows-x64}"
sdk="$tc/webview2"
ref="$tc/net48/build/.NETFramework/v4.8"
mkdir -p "$release/app" "$release/licenses"
python3 prepare_app.py "$workbench" "$release/app/Muse-Glass.html"
cp MuseGlass.ico "$release/app/favicon.ico"
"$tc/dotnet/dotnet" "$tc/roslyn/tasks/netcore/bincore/csc.dll" -nologo -langversion:7.3 -deterministic+ \
  -optimize+ -warnaserror+ -target:winexe -platform:x64 -nostdlib+ -out:"$release/Zhiyu.exe" \
  -win32manifest:desktop.manifest -win32icon:MuseGlass.ico \
  -r:"$ref/mscorlib.dll" -r:"$ref/System.dll" -r:"$ref/System.Core.dll" -r:"$ref/System.Drawing.dll" \
  -r:"$ref/System.Windows.Forms.dll" -r:"$ref/System.Runtime.Serialization.dll" -r:"$ref/System.Xml.dll" \
  -r:"$sdk/lib/net462/Microsoft.Web.WebView2.Core.dll" -r:"$sdk/lib/net462/Microsoft.Web.WebView2.WinForms.dll" \
  -r:"$ref/System.IO.Compression.dll" -r:"$ref/System.IO.Compression.FileSystem.dll" -r:../ExcelDataReader.dll \
  MuseGlass.cs DesktopPolicy.cs Accounts.cs Runtime.cs PublicPage.cs Knowledge.cs Shell.cs Sites.cs Chat.cs -r:"$ref/System.Net.Http.dll" -r:"$ref/System.Web.Extensions.dll"
cp ../ExcelDataReader.dll "$release/"
cp ../licenses/ExcelDataReader-LICENSE.txt "$release/licenses/"
cp -R ../账号模板 "$release/"
cp MuseGlass.exe.config "$release/Zhiyu.exe.config"
cp "$sdk/lib/net462/Microsoft.Web.WebView2.Core.dll" "$sdk/lib/net462/Microsoft.Web.WebView2.WinForms.dll" "$sdk/runtimes/win-x64/native/WebView2Loader.dll" "$release/"
cp "$sdk/LICENSE.txt" "$release/licenses/WebView2-LICENSE.txt"
cp "$sdk/NOTICE.txt" "$release/licenses/WebView2-NOTICE.txt"
cp Lucide-LICENSE.txt "$release/licenses/"
