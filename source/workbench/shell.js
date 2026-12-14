// The local board owns the UI. Only native child views ever load external sites.
const zyLayout=(()=>{
 let data={};
 try{data=JSON.parse(localStorage.getItem('zhiyu-layout')||'{}')||{}}catch{}
 const panel=$('#helperPanel'),toggle=$('#helperToggle'),thin=matchMedia('(max-width:950px)');
 const save=()=>{try{localStorage.setItem('zhiyu-layout',JSON.stringify(data))}catch{zyToast('本次布局未能保存')}};
 if(typeof data.helper!=='boolean')data.helper=innerWidth>=1160;
 let mobile=false;
 function update(){
  const visible=thin.matches?mobile:data.helper;
  document.body.classList.toggle('zyNarrow',!!data.collapsed);
  document.body.classList.toggle('zyHelp',visible);
  panel.hidden=!visible;
  toggle.setAttribute('aria-pressed',visible);
  $('#foldNav').title=$('#foldNav').ariaLabel=data.collapsed?'展开导航':'收起导航';
  requestAnimationFrame(()=>{lenses.forEach(l=>l.settle());zyAlign()});
 }
 function show(v){
  if(thin.matches)mobile=v;else {data.helper=v;save()}
  update();
 }
 $('#foldNav').onclick=()=>{data.collapsed=!data.collapsed;save();update()};
 toggle.onclick=()=>show(panel.hidden);
 thin.addEventListener('change',()=>{mobile=false;update()});
 initHelper();
 const close=document.createElement('button');close.type='button';close.title='收起助手';close.ariaLabel=close.title;close.innerHTML=svg('x');
 close.onclick=()=>show(false);panel.querySelector('.hpBar').append(close);
 return {show,update,thin};
})();
let zyNoticeTimer;
function zyToast(message){
 const el=$('#zyToast');el.hidden=false;el.textContent=message;
 clearTimeout(zyNoticeTimer);zyNoticeTimer=setTimeout(()=>el.hidden=true,3800);
}
let lastRects='[]',alignJob=0;
function zyAlign(){
 if(!isDesktop||!window.chrome?.webview||alignJob)return;
 alignJob=requestAnimationFrame(()=>{
  alignJob=0;
  const rects=[];
  if(page===7&&!dialog.open&&!(zyLayout.thin.matches&&!$('#helperPanel').hidden)){
   for(const el of document.querySelectorAll('[data-site-slot]')){
    const b=el.getBoundingClientRect(),x=Math.max(0,b.left),y=Math.max(0,b.top);
    const w=Math.min(innerWidth,b.right)-x,h=Math.min(innerHeight,b.bottom)-y;
    if(w<10||h<10)continue;
    rects.push({pinned:el.dataset.sitePinned==='true',id:el.dataset.siteSlot,url:el.dataset.siteUrl,label:el.dataset.siteLabel,
     x:x/innerWidth,y:y/innerHeight,w:w/innerWidth,h:h/innerHeight});
   }
  }
  const body=JSON.stringify(rects);if(body===lastRects)return;
  lastRects=body;accountMessage('siteLayout',undefined,body);
 });
}
const zySizer=new ResizeObserver(zyAlign);
for(const el of [$('.shell'),$('main'),$('#content')])zySizer.observe(el);
new MutationObserver(zyAlign).observe($('#content'),{subtree:true,childList:true});
new MutationObserver(zyAlign).observe(dialog,{attributes:true,attributeFilter:['open']});
window.addEventListener('resize',zyAlign);
window.addEventListener('scroll',zyAlign,true);
zyLayout.update();
function siteAction(id,action){
 if(!isDesktop)return zyToast('请使用 Windows 客户端');
 accountMessage('siteAction',undefined,id,action);
}
function sceneExtras(){return {assistant:helperActive(),category:knowledgeUI.getCategory(),show:!$('#helperPanel').hidden}}
function applySceneExtras(d){
 if(!d)return;
 helperChoose(d.assistant);knowledgeUI.setCategory(d.category||'');
 if(!zyLayout.thin.matches)zyLayout.show(!!d.show);
}
const zyOpened=new Set();
let siteClear=null;
window.manageSiteData=async(id,mode,name)=>{
 if(siteClear||!['logout','delete'].includes(mode)||!siteItems().some(s=>s.id===id))return false;
 if(!isDesktop){alert('请使用 Windows 客户端管理本机网站数据。');return false}
 const removing=mode==='delete';
 const warning=removing?'永久删除此网站入口、场景中的引用和该入口的本地浏览数据？此操作无法撤销。':'清除此入口的本机登录状态和网站数据？保留入口和工作场景。';
 if(!confirm('「'+name+'」\n'+warning+'\n该标签将关闭，未保存的输入会丢失。其他入口不受影响。'))return false;
 const msg=$('#sdError');
 if(msg)msg.textContent='正在清理，请稍候…';
 const controls=[...dialog.querySelectorAll('button:enabled,input:enabled,select:enabled')];
 controls.forEach(c=>c.disabled=true);
 dialog.dataset.clearing='true';
 let timer;
 try{
  const reply=await new Promise(resolve=>{
   siteClear={id,resolve};
   timer=setTimeout(()=>resolve({text:'清理超时，尚未确认结果。请稍后重试。'}),60000);
   siteAction(id,mode);
  });
  if(reply.state!=='cleared'){
   if(msg)msg.textContent=reply.text||'清理未完成，请重试。';
   return false;
  }
  zyOpened.delete(id);
  if(msg)msg.textContent='';
  zyToast(removing?'该入口的浏览数据已清理':'本机登录状态已清除');
  return true;
 }finally{
  clearTimeout(timer);siteClear=null;delete dialog.dataset.clearing;
  controls.forEach(c=>c.disabled=false);
 }
};
window.siteUnsaved=()=>zyOpened.size>0;
if(isDesktop)window.chrome?.webview?.addEventListener('message',async({data:d})=>{
 if(d?.kind!=='siteEvent')return;
 if(d.state==='cleared'||d.state==='clearFailed'){if(siteClear?.id===d.id)siteClear.resolve(d);return}
 if(d.state==='shortcut'){zySearch();return}
 if(d.state==='closed'){zyOpened.delete(d.id);return}
 if(!siteItems().some(s=>s.id===d.id))return;
 if(d.state==='selection'){
  if(!d.text?.trim())return zyToast('请先在网站正文中选中文字。');
  zyLayout.show(true);helperSelection(d.text,d.title?.slice(0,140)||'网页摘录');return;
 }
 if(d.state==='info'){
  try{
   const u=new URL(d.url);
   if(u.protocol!=='https:'||u.username||u.password)throw Error();
   if(u.search||u.hash){
    if(!confirm('当前网址含有参数或片段。为避免保存私密信息，只收藏不含参数和片段的地址？'))return;
    u.search='';u.hash='';
   }
   const title=String(d.title||u.hostname).slice(0,300);
   const {added}=await KnowledgeStore.addMany([{url:u.href,title}]);
   if(!added.length)return zyToast('此网址已在知识中心');
   kbChanged();zyToast('已收藏到知识中心');
   queueKnowledge(added);
  }catch{zyToast('暂时无法收藏，请等待网页加载完成。')}
  return;
 }
 if(['loading','ready'].includes(d.state))zyOpened.add(d.id);
 if(d.state==='error'&&d.text)zyToast(d.text);
 window.dispatchEvent(new CustomEvent('site-state',{detail:d}));
});
function zySearch(){
 if(dialog.open||!board)return;
 const trigger=zyLayout.thin.matches?$('#mobileFind'):$('#quickFind');
 popup(trigger,'搜索与命令','<input id="zyQuery" type="search" autocomplete="off" aria-label="搜索与命令" placeholder="输入网站、任务、知识或设置名称"><div id="zyResults"></div><small>↑ ↓ 选择　Enter 打开　Esc 关闭</small>');
 const q=$('#zyQuery'),box=$('#zyResults');let cursor=0,rows=[];
 const entries=[],add=(label,kind,go,more='')=>entries.push({label,kind,go,hay:(label+' '+kind+' '+more).toLowerCase()});
 for(const i of navOrder)add(pages[i][0],'页面',()=>jump(i));
 add('外观设置','设置',()=>$('#style').click(),'主题 玻璃 深色 浅色 动画');
 add('账号运行设置','设置',()=>{jump(5);$('#configRuntime').click()},'内存 休眠 窗口 保活');
 add('知识整理设置','设置',()=>{jump(6);$('#kbSettings').click()},'联网 密钥 备份');
 add('添加网站','操作',()=>{jump(7);siteAdd($('#add'))});
 add('切换 AI 助手','操作',()=>zyLayout.show($('#helperPanel').hidden));
 add('导出诊断信息','设置',async()=>{
  if(!confirm('只导出软件与系统版本、内存占用率、窗口数量和休眠设置。确认保存为 JSON？'))return;
  try{if(await kbCall('kbDiagnostics'))zyToast('诊断信息已保存')}catch{zyToast('诊断文件未能保存')}
 },'日志 报错 故障');
 for(const s of siteItems())add(s.name,s.group?'网站 · '+s.group:'网站',()=>{jump(7);openSiteById(s.id)},s.url);
 for(const r of $('#hpRole').options)add(r.textContent,'助手',()=>{zyLayout.show(true);helperChoose(r.value)});
 for(const t of tasks)if(!t.deleted)add(t.title,'任务',()=>{jump(1);editor($('#add'),t)},t.note||'');
 for(const a of poolRows())add(a.name,'账号',()=>{poolFilter='all';poolQuery=a.name;jump(5);renderPool()},a.group);
 function move(i){
  cursor=(i+rows.length)%Math.max(1,rows.length);
  [...box.children].forEach((el,j)=>el.classList.toggle('zySelected',j===cursor));
  box.children[cursor]?.scrollIntoView({block:'nearest'});
 }
 function draw(){
  const terms=q.value.toLowerCase().trim().split(/\s+/);
  rows=entries.filter(r=>terms.every(t=>r.hay.includes(t))).slice(0,70);
  box.replaceChildren();
  for(const r of rows){
   const b=document.createElement('button'),label=document.createElement('span'),k=document.createElement('small');
   label.textContent=r.label;k.textContent=r.kind;b.append(label,k);b.onclick=()=>dismiss(r.go);box.append(b)
  }
  if(!rows.length)box.textContent='没有找到匹配内容。';
  move(0);
 }
 q.oninput=draw;q.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Enter'){e.preventDefault();box.children[cursor]?.click()}
  if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();move(cursor+(e.key==='ArrowUp'?-1:1))}
 };
 draw();q.focus();
 KnowledgeStore.list().then(items=>{
  if(!q.isConnected||!dialog.open)return;
  for(const r of items)add(r.title,'知识',()=>{jump(6);knowledgeUI.find(r.title)},[r.note,r.summary,r.url,r.category,...r.tags].join(' '));
  draw();
 }).catch(()=>{});
}
$('#quickFind').onclick=$('#mobileFind').onclick=zySearch;
window.addEventListener('keydown',e=>{
 if(e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='k'){e.preventDefault();zySearch()}
 if(e.key==='Escape'&&zyLayout.thin.matches&&!dialog.open)zyLayout.show(false);
});
