"""Build the release HTML from the checked 1.7 workbench and add only desktop IO."""
from pathlib import Path
import base64, hashlib, re, sys

source, output = map(Path, sys.argv[1:3])
html = source.read_text(encoding="utf-8")
def change(old, new):
    global html
    if html.count(old) != 1: raise ValueError("Expected one patch point")
    html = html.replace(old, new)

change("const reduce=matchMedia", """const isDesktop=window.museGlassDesktop===true;
function saveDesktopBackup(payload){
 const bridge=window.chrome?.webview;
 if(!bridge)return Promise.reject(Error('客户端保存接口不可用。'));
 const id=crypto.randomUUID().replaceAll('-','');
 return new Promise((resolve,reject)=>{
  const clean=()=>{clearTimeout(timer);bridge.removeEventListener('message',receive)};
  const receive=({data})=>{
   if(data?.kind!=='backupAck'||data.id!==id)return;
   clean();
   if(data.status==='saved'||data.status==='cancelled')resolve(data.status);
   else reject(Error('没能写入文件，请检查文件夹权限和可用空间后重试。'));
  };
  const timer=setTimeout(()=>{clean();reject(Error('未收到保存确认，请检查目标文件后再试。'))},600000);
  bridge.addEventListener('message',receive);
  try{bridge.postMessage({kind:'backup',id,payload})}catch(err){clean();reject(err)}
 });
}
const reduce=matchMedia""")
change("'1.7 本地工作台 · 登录由本人核对'", "(isDesktop?'1.7 Windows 客户端 · 登录由本人核对':'1.7 本地工作台 · 登录由本人核对')")
change("'本地数据未改动。'+(err.message||'请用本地预览地址打开。')", "'本地数据未改动。'+(err.message||(isDesktop?'请重开客户端。':'请用本地预览地址打开。'))")
change("   const data=backupText(saved),url=URL.createObjectURL", """   const data=backupText(saved);
   if(isDesktop){
    const state=await saveDesktopBackup(data);
    result.textContent=state==='saved'?'备份已保存。文件是明文，请妥善保管。':'已取消导出，任务未改动。';
    return;
   }
   const url=URL.createObjectURL""")
assets=Path(__file__).parent
change("/* accounts-css */",(assets/"workbench/accounts.css").read_text(encoding="utf-8"))
change("// accounts-js",(assets/"workbench/accounts.js").read_text(encoding="utf-8"))
change("/* knowledge-css */",(assets/"workbench/knowledge-ui.css").read_text(encoding="utf-8"))
change("// knowledge-js","\n".join((assets/"workbench"/name).read_text(encoding="utf-8") for name in ("knowledge-store.js","knowledge-service.js","knowledge-ui.js")))
for suffix,files in (("css",["sites","helper","shell"]),("js",["sites","helper","shell"])):
    change("/* shell-"+suffix+" */","\n".join((assets/"workbench"/(name+"."+suffix)).read_text(encoding="utf-8-sig") for name in files))
start=html.index("<script>")+len("<script>")
end=html.index("</script>",start)
digest=base64.b64encode(hashlib.sha256(html[start:end].encode()).digest()).decode()
csp="default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-src 'none'; script-src 'sha256-"+digest+"'"
change('<meta charset="utf-8">', '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><link rel="icon" href="favicon.ico">')
change('<title>Muse · 岗位工作台</title>', '<title>知屿 1.7 · Windows 工作台</title>')
output.write_bytes(html.encode("utf-8"))
