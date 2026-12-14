// Only public page URLs reach the native reader. Private notes never enter these requests.
const kbRequests=new Map();
if(isDesktop)window.chrome?.webview?.addEventListener('message',({data})=>{
 if(data?.kind==='kbAck')kbRequests.get(data.id)?.(data);
});
function kbCall(kind,url='',payload=''){
 const bridge=window.chrome?.webview;
 if(!bridge||!isDesktop)return Promise.reject(Error('请从 Windows 客户端使用此功能。'));
 const id=crypto.randomUUID().replaceAll('-','');
 return new Promise((resolve,reject)=>{
  const clear=()=>{clearTimeout(timer);kbRequests.delete(id)};
  const timer=setTimeout(()=>{clear();reject(Error('操作超时，请稍后重试。'))},kind==='kbRead'?62000:600000);
  kbRequests.set(id,r=>{
   clear();
   if(r.status==='ok')resolve(r.value);
   else if(r.status==='cancel')resolve(null);
   else reject(Error(kind==='kbOpen'?'无法打开此链接。请检查地址是否含私密参数或使用了受限站点。':'操作未完成，请检查设置后再试。'));
  });
  try{bridge.postMessage({kind,id,url,payload})}catch(e){clear();reject(e)}
 });
}
function openKnowledgeUrl(url){return kbCall('kbOpen',url)}
const kbRules=[
 ['室内设计',/CAD|室内|家具|装修|户型|酷家乐|autodesk|sketchup|dwg|dxf|图纸|建材/i,'图纸与设计'],
 ['光伏储能',/储能|光伏|逆变器|电池|solar|inverter|growatt/i,'能源设备'],
 ['自媒体',/小红书|xiaohongshu|抖音|douyin|视频剪辑|短视频|文案|bilibili|youtube/i,'内容创作'],
 ['AI 工具',/人工智能|大模型|多账号|智能体|多智能体|chatgpt|openai|deepseek|claude|ollama|muse\.ai|agent|\bAI\b/i,'AI 工具'],
 ['软件开发',/github|gitlab|编程|开发者|开源|python|docker|api\.|云服务器|javascript/i,'开发参考'],
 ['学习资料',/教程|课程|考试|大学|论文|教育|学习|\.edu\b|wikipedia/i,'学习参考'],
 ['生活服务',/购物|出行|旅行|地图|生活服务|天气|订票/i,'日常工具']
];
function kbLocal(row,fields=[]){
 const domain=row.url?new URL(row.url).hostname:'';
 const path=row.url?new URL(row.url).pathname:'';
 let decoded=path;try{decoded=decodeURIComponent(path)}catch{}
 const text=[domain,decoded,...fields,row.url?'':row.note].join(' ');
 const matches=kbRules.filter(r=>r[1].test(text));
 const repo=/^github\.com$/i.test(domain)&&/^\/[^/]+\/[^/]+/.test(path);
 const tags=[...new Set([...(repo?['GitHub','代码仓库']:[]),...matches.map(x=>x[2]),...(!row.url?['笔记']:[])])];
 const title=fields[0]||(repo?path.split('/').slice(1,3).join(' / '):row.title);
 let summary=fields[1]||fields[2]?.slice(0,220)||'';
 if(!summary&&repo)summary='GitHub 项目，可查看源码、使用说明与版本记录。';
 if(!summary&&!row.url)summary=row.note.slice(0,180);
 return {title:title.slice(0,500),category:matches[0]?.[0]||'待整理',summary,tags,status:'ready'};
}
function kbAI(raw){
 const v=JSON.parse(raw);
 if(!v||!Array.isArray(v.tags)||!['title','category','summary'].every(k=>typeof v[k]==='string'&&v[k].trim()))throw Error('无效的模型结果');
 if(![...kbRules.map(x=>x[0]),'其他资源','待整理'].includes(v.category))throw Error('分类不在列表内');
 return {title:v.title.slice(0,160),category:v.category,summary:v.summary.slice(0,600),
  tags:v.tags.filter(t=>typeof t==='string').slice(0,5).map(t=>t.slice(0,48)),status:'ready'};
}
let kbReadWeb=false,kbUseAI=false,kbTail=Promise.resolve();
try{kbReadWeb=localStorage.getItem('kbPublic15')==='1'}catch{}
function kbChanged(){window.dispatchEvent(new Event('knowledge-changed'))}
function kbAlert(t){const el=$('#kbMessage');if(el)el.textContent=t}
function queueKnowledge(rows,manual=false){
 const online=kbReadWeb,ai=kbUseAI;
 kbTail=kbTail.then(async()=>{
  for(const row of rows){
   try{
    let patch=kbLocal(row);
    if(row.url&&online&&kbReadWeb){
     const useAI=ai&&kbUseAI;
     try{
      const result=await kbCall('kbRead',row.url,useAI?'ai':'');
      patch=kbLocal(row,result.fields);
      if(useAI){
       try{patch=kbAI(result.ai)}
       catch{patch.status='failed';kbAlert('DeepSeek 暂未返回有效结果，已保留网页信息，可稍后重试。')}
      }
     }catch{
      patch.status='failed';kbAlert('部分网页无法读取，原网址已保存在本机。');
     }
    }
    if(manual){
     if(!patch.summary)patch.summary=row.summary;
     if(patch.category==='待整理')patch.category=row.category;
     if(row.url&&patch.title===new URL(row.url).hostname)patch.title=row.title;
     patch.tags=[...new Set([...row.tags,...patch.tags])].slice(0,32);
    }
    await KnowledgeStore.update(row.id,patch,row.updatedAt);
   }catch(err){if(!['CONFLICT','NOT_FOUND'].includes(err.code))kbAlert('已保留原资料，暂时无法整理。')}
   finally{kbChanged()}
  }
 });
 return kbTail;
}
function kbShowMode(){
 const label=$('#kbReadState');if(label)label.textContent=kbUseAI?'公开网页 + DeepSeek':kbReadWeb?'读取公开网页':'仅在本机整理';
}
function knowledgeSettings(btn){
 popup(btn,'整理设置','<div id="kbConfig"><label class="kbOpt"><input type="checkbox" id="kbNetwork">自动读取公开网页</label><small>默认仅按网址和笔记文字在本机分类。开启后访问新收藏的公开 HTTPS 页面，不使用账号登录信息。带查询参数、登录限制或内网地址的网页可能无法读取。</small><hr><b>DeepSeek · 可选</b><div class="kbSettingsRow"><button id="kbKey" class="flat">输入本次密钥</button><button id="kbForget" class="link" hidden>清除密钥</button></div><label class="kbOpt"><input type="checkbox" id="kbUseAI">用 DeepSeek 提取用途和标签</label><small>会将网页标题、介绍和正文摘录发送给 DeepSeek，按调用计费。私人笔记不发送。密钥和 AI 开关仅本次启动有效。已有网址可在卡片上重新识别。</small><hr><b>知识库备份</b><small>本地明文 JSON，不含任务、账号或密钥。导入只追加新资料，重复项跳过。</small><div class="kbSettingsRow"><button id="kbExport" class="flat">导出备份</button><button id="kbImport" class="flat">导入备份</button><input type="file" accept=".json" id="kbFile" hidden></div><small id="kbCfgNote" role="status"></small><footer><button class="primary" id="kbApply">保存设置</button></footer></div>');
 const net=$('#kbNetwork'),ai=$('#kbUseAI'),msg=$('#kbCfgNote'),file=$('#kbFile');
 let hasKey=kbUseAI,busy=false;
 net.checked=kbReadWeb;ai.checked=kbUseAI;
 const sync=()=>{
  if(!msg.isConnected)return;
  $('#kbKey').textContent=hasKey?'更换本次密钥':'输入本次密钥';
  $('#kbForget').hidden=!hasKey;
  ai.disabled=!net.checked||!hasKey;
  if(ai.disabled)ai.checked=false;
 };
 dialogGuard=()=>!busy;
 function run(fn){
  if(busy)return;
  busy=true;$('#kbConfig').inert=true;
  Promise.resolve().then(fn).catch(e=>msg.textContent=e.message).finally(()=>{busy=false;if(msg.isConnected)$('#kbConfig').inert=false});
 }
 sync();net.onchange=sync;
 kbCall('kbKeyState').then(v=>{if(!busy){hasKey=!!v;sync()}}).catch(()=>{});
 $('#kbKey').onclick=()=>run(async()=>{const ok=await kbCall('kbSetKey');if(ok){hasKey=true;sync();msg.textContent='密钥已在本次启动中载入，尚未发起请求。'}});
 $('#kbForget').onclick=()=>run(async()=>{await kbCall('kbForgetKey');kbUseAI=hasKey=false;kbShowMode();sync();msg.textContent='已清除本次密钥。'});
 $('#kbApply').onclick=()=>{
  if(ai.checked&&!kbUseAI&&!confirm('每个可读取的新网址将向 DeepSeek 发送公开网页摘录，可能产生 API 费用。仅本次启动启用？'))return;
  try{localStorage.setItem('kbPublic15',net.checked?'1':'0')}catch{msg.textContent='无法保存读取偏好。';return}
  kbReadWeb=net.checked;kbUseAI=kbReadWeb&&ai.checked&&hasKey;kbShowMode();dismiss();
 };
 $('#kbExport').onclick=()=>run(async()=>{
  const items=await KnowledgeStore.list();
  const raw=JSON.stringify({schema:'MuseKnowledge1',items});
  if(new TextEncoder().encode(raw).length>20000000)throw Error('超过 20 MB 备份限制。');
  const ok=await kbCall('kbBackup','',raw);
  msg.textContent=ok===null?'已取消导出。':'已保存 '+items.length+' 条资料。';
 });
 $('#kbImport').onclick=()=>{file.value='';file.click()};
 file.onchange=()=>run(async()=>{
  const f=file.files[0];if(!f)return;
  if(f.size>20000000)throw Error('备份文件超过 20 MB。');
  let data;try{data=JSON.parse(await f.text())}catch{throw Error('无法读取备份。')}
  if(data?.schema!=='MuseKnowledge1'||!Array.isArray(data.items)||!data.items.every(x=>x&&typeof x.title==='string'&&typeof x.url==='string'&&typeof x.note==='string'))throw Error('请使用知屿知识库备份文件。');
  if(!confirm('备份共有 '+data.items.length+' 条，确认追加导入？不会调用模型。'))return;
  const result=await KnowledgeStore.addMany(data.items,true);
  kbAlert('知识库导入完成。');msg.textContent='已新增 '+result.added.length+' 条，跳过 '+result.skipped+' 条。';kbChanged();
 });
}
