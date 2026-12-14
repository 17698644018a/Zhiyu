const siteDesk=(()=>{
 const key='zhiyu.sites.16', live=new Map();
 const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
 const uid=()=>crypto.randomUUID().replaceAll('-','');
 function address(raw){
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.username||u.password)throw Error();
  return u.href
 }
 const tabs=new Set();
 let recent=[],filter='*';
 const groups=()=>[...new Set(sites.map(s=>s.group).filter(Boolean))];
 const visible=()=>sites.filter(s=>filter==='*'||(s.group||'')===filter);
 let sites=[], scenes=[], slots=['',''], split=false, active='';
 try{
  const data=JSON.parse(localStorage.getItem(key)||'{}');
  sites=(data.sites||[]).filter(s=>/^[a-f0-9]{32}$/.test(s.id)&&address(s.url)&&s.name);
  scenes=data.scenes||[];
  if(Array.isArray(data.recent))recent=data.recent.filter(id=>sites.some(s=>s.id===id)).slice(0,10);
 }catch{}
 const item=id=>sites.find(s=>s.id===id);
 function save(){
  try{localStorage.setItem(key,JSON.stringify({sites,scenes,recent}))}
  catch{alert('本机存储不可用，更改仅在本次运行有效。')}
 }
 function forget(id){
  tabs.delete(id);live.delete(id);
  slots=slots.map(x=>x===id?'':x);
  recent=recent.filter(x=>x!==id)
 }
 function closeTab(id){
  forget(id);recent.unshift(id);recent=recent.slice(0,10);
  siteAction(id,'close')
 }
 function open(id,i=0){
  if(!item(id))return;
  if(i)split=true;
  if(slots[1-i]===id)slots[1-i]=slots[i];
  slots[i]=id;active='';render()
 }
 function edit(btn,id='',target=0){
  const old=item(id);
  popup(btn,old?'编辑网站':'添加网站','<form id="sdEdit"><label>网站别名<input required maxlength="32" id="sdName" placeholder="例如 设计资料" value="'+esc(old?.name)+'"></label><label>首页地址<input required id="sdUrl" placeholder="https://example.com" value="'+esc(old?.url)+'"></label><label>网站分组<input id="sdGroup" list="sdGroups" maxlength="24" placeholder="选择或输入新分组" value="'+esc(old?.group??(filter==='*'?'':filter))+'"></label><datalist id="sdGroups">'+groups().map(g=>'<option value="'+esc(g)+'"></option>').join('')+'</datalist><small>支持同一网站使用不同别名。请勿保存含登录令牌的链接。</small><p id="sdError" role="alert"></p><footer>'+(old?'<button type="button" class="flat" id="sdLogout">退出登录</button><button type="button" class="flat" id="sdDel">删除入口及数据</button>':'')+'<button class="primary">'+(old?'保存':'添加并打开')+'</button></footer></form>');
  if(old){
   async function clear(mode){
    if(!await window.manageSiteData(id,mode,old.name))return;
    forget(id);active='';
    if(mode==='delete'){
     sites=sites.filter(s=>s!==old);
     scenes.forEach(s=>s.slots=s.slots.map(x=>x===id?'':x))
    }
    save();dismiss(render)
   }
   $('#sdDel').onclick=()=>clear('delete');
   $('#sdLogout').onclick=()=>clear('logout')
  }
  $('#sdEdit').onsubmit=e=>{
   e.preventDefault();
   const name=$('#sdName').value.trim(),raw=$('#sdUrl').value.trim();
   let url;
   try{url=address(raw.includes(':')?raw:'https://'+raw)}
   catch{return $('#sdError').textContent='请填写有效的 HTTPS 地址，不能包含用户名或密码。'}
   if(!name||sites.some(s=>s!==old&&s.name===name))return $('#sdError').textContent='请填写未使用的别名。';
   const group=$('#sdGroup').value.trim();
   if(group==='*')return $('#sdError').textContent='请换一个分组名称。';
   if(filter!=='*')filter=group;
   if(old){
    if(old.url!==url){live.delete(id);siteAction(id,'close')}
    Object.assign(old,{name,url,group})
   }else{ id=uid();sites.push({name,url,id,group}) }
   save();dismiss(()=>old?render():open(id,target))
  }
 }
 const options=(arr,id)=>arr.map(s=>'<option value="'+esc(s.id)+'" '+(s.id===id?'selected':'')+'>'+esc(s.name)+'</option>').join('');
 function scene(btn){
  const current=scenes.find(s=>s.id===active),extras=sceneExtras();
  popup(btn,'保存工作场景','<form id="sdScene"><label>场景名称<input id="sdTitle" maxlength="32" required value="'+esc(current?.name)+'" placeholder="例如 选材对比"></label><label>关联岗位账号<select id="sdAccount"><option value="">不关联</option>'+options(poolRows().filter(a=>people[a.owner]),current?.account)+'</select></label><p>保存当前网站布局、助手和知识分类。切换场景后可手动打开账号窗口，不自动发送内容。</p><footer>'+(current?'<button id="sdRemove" class="flat" type="button">删除场景</button>':'')+'<button class="primary">保存场景</button></footer></form>');
  if(current)$('#sdRemove').onclick=()=>{
   if(!confirm('删除当前场景？'))return;
   scenes=scenes.filter(s=>s!==current);active='';save();dismiss(render)
  };
  $('#sdScene').onsubmit=e=>{
   e.preventDefault();
   const name=$('#sdTitle').value.trim();
   if(!name)return;
   const prev=scenes.find(s=>s.name===name);
   if(prev&&!confirm('更新同名场景？'))return;
   const s=prev||{id:uid()};
   Object.assign(s,{name,slots:[...slots],split,extras,account:$('#sdAccount').value});
   if(!prev)scenes.push(s);
   active=s.id;save();dismiss(render)
  }
 }
 const button=(cmd,label,title=label)=>'<button data-cmd="'+cmd+'" title="'+esc(title)+'" aria-label="'+esc(title)+'">'+label+'</button>';
 function pane(id,i){
  const s=item(id);
  if(!s)return '<section class="sdEmpty" data-side="'+i+'"><h2>'+(i?'选择对照网站':'打开常用网站')+'</h2><p>'+(sites.length?'选择下方入口，或添加新网站':'添加 HTTPS 地址，建立你的常用网站栏')+'</p><div>'+visible().filter(x=>x.id!==slots[1-i]).map(x=>button('pick'+x.id,esc(x.name),x.name)).join('')+button('new','＋ 添加网站')+'</div></section>';
  return '<section class="sdPane" data-side="'+i+'"><div class="sdTools">'+button('back','←','后退')+button('forward','→','前进')+button('reload','↻','刷新')+button('home','⌂','返回首页')+'<span class="sdIdentity"><b>'+esc(s.name)+'</b><small></small></span>'+button('info',svg('bookmark'),'收藏当前页')+button('select','划词 AI','将选中文字交给助手')+button('hide','−','收起网页，保留会话')+button('release','×','关闭网页，释放内存')+'</div><div data-site-pinned="'+!!s.pinned+'" data-site-slot="'+s.id+'" data-site-label="'+esc(s.name)+'" data-site-url="'+esc(s.url)+'"></div></section>'
 }
 function status(){
  document.querySelectorAll('.sdPane').forEach(p=>{
   const s=item(p.lastElementChild.dataset.siteSlot);if(!s)return;
   const v=live.get(s.id),el=p.querySelector('small');
   let host='';
   try{host=new URL(v?.url||s.url).host}catch{}
   el.textContent=(v?.state==='loading'?'加载中 · ':v?.state==='error'?'加载失败 · ':'')+host;
   el.title=v?.title||host
  })
 }
 window.addEventListener('site-state',e=>{
  const v=e.detail;if(!item(v.id))return;
  live.set(v.id,{state:v.state,url:v.url,title:v.title});status()
 });
 function tabBar(shown){
  const list=[...tabs].map(item).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned));
  if(!list.length&&!recent.length)return '';
  return '<div class="sdRow"><div class="sdTabs" aria-label="已打开的网站">'+list.map(s=>
   '<div data-tab="'+s.id+'" class="sdChip sdTab '+(shown.includes(s.id)?'sdOn':'')+'">'+
   button('tabOpen',esc(s.name),s.name)+button('pin',s.pinned?'已固定':'固定',s.pinned?'取消固定，允许休眠':'固定标签，防止休眠')+
   button('tabClose','×','关闭 '+s.name)+'</div>').join('')+
   '</div><select id="sdRecent" aria-label="最近关闭" title="重新打开网站首页" '+(recent.length?'':'disabled')+'><option value="">最近关闭</option>'+options(recent.map(item))+'</select></div>'
 }
 function render(){
  if(page!==7)return;
  const shown=slots.slice(0,split?2:1).filter(item);
  shown.forEach(id=>tabs.add(id));
  if(recent.some(id=>tabs.has(id))){recent=recent.filter(id=>!tabs.has(id));save()}
  if(filter&&filter!=='*'&&!groups().includes(filter))filter='*';
  const filters=[{id:'*',name:'全部分组'},{id:'',name:'未分组'},...groups().map(id=>({id,name:id}))];
  const bound=scenes.find(s=>s.id===active)?.account,a=poolRows().find(x=>x.id===bound);
  $('#content').innerHTML='<div class="glass sdDesk"><div class="sdRow"><select aria-label="工作场景" id="sdSwitch"><option value="">工作场景</option>'+options(scenes,active)+'</select>'+button('scene','保存场景')+(bound?button('account',a?'打开 '+esc(a.name):'账号已失效','打开独立账号窗口'):'')+'<span style="flex:1"></span>'+button('releaseAll','关闭全部','关闭包括已收起的全部网页，释放内存')+button('split',split?'恢复单屏':'双页分屏')+'</div><div class="sdRow"><select id="sdFilter" aria-label="网站分组">'+options(filters,filter)+'</select><div class="sdStrip">'+visible().map(s=>'<div draggable="true" data-key="'+s.id+'" class="sdChip '+(slots.slice(0,split?2:1).includes(s.id)?'sdOn':'')+'">'+button('open',esc(s.name),s.name+' · '+new URL(s.url).host)+(split?button('right','⇥','在副屏打开'):'')+button('edit','⋯','编辑或删除')+'</div>').join('')+'</div>'+button('new','＋ 网站')+'</div>'+tabBar(shown)+'<div class="sdGrid">'+pane(slots[0],0)+(split?pane(slots[1],1):'')+'</div></div>';
  const root=$('.sdDesk');
  status();
  $('#sdFilter').onchange=e=>{filter=e.target.value;render()};
  if($('#sdRecent'))$('#sdRecent').onchange=e=>open(e.target.value);
  root.querySelector('.sdTab.sdOn')?.scrollIntoView({inline:'nearest',block:'nearest'});
  $('#sdSwitch').onchange=e=>{
   active=e.target.value;
   const s=scenes.find(x=>x.id===active);
   if(s){slots=[...s.slots];split=s.split;applySceneExtras(s.extras)}
   render()
  };
  root.onclick=e=>{
   const b=e.target.closest('[data-cmd]');if(!b)return;
   const cmd=b.dataset.cmd,i=Number(b.closest('[data-side]')?.dataset.side||0),id=b.closest('[data-key]')?.dataset.key||b.closest('[data-tab]')?.dataset.tab;
   if(cmd.startsWith('pick'))return open(cmd.slice(4),i);
   switch(cmd){
    case 'pin':{
     const s=item(id);s.pinned=!s.pinned;save();siteAction(id,s.pinned?'pin':'unpin');return render()
    }
    case 'tabOpen':
    case 'open':return open(id);
    case 'right':return open(id,1);
    case 'edit':return edit(b,id);
    case 'new':return edit(b,'',i);
    case 'scene':return scene(b);
    case 'account':{
     const role=a&&people[a.owner];
     if(!role)return alert('请重新关联岗位账号。');
     return accountMessage('accountOpen',a.id,a.name+' · '+role.n,role.url||'https://muse.ai/')
    }
    case 'split':split=!split;break;
    case 'hide':slots[i]='';break;
    case 'tabClose':
    case 'release':
     if(!confirm('关闭此网页并释放内存？未保存的内容可能丢失。'))return;
     closeTab(id||slots[i]);save();break;
    case 'releaseAll':
     if(!confirm('关闭全部网页（含已收起的网页）并释放内存？未保存的内容可能丢失。'))return;
     [...tabs].forEach(closeTab);save();live.clear();slots=['',''];split=false;break;
    default:return siteAction(slots[i],cmd)
   }
   active='';render()
  };
  const strip=root.querySelector('.sdStrip');
  strip.ondragstart=e=>e.dataTransfer.setData('application/x-site-id',e.target.dataset.key);
  strip.ondragover=e=>e.preventDefault();
  strip.ondrop=e=>{
   e.preventDefault();
   const s=item(e.dataTransfer.getData('application/x-site-id')),to=item(e.target.closest('[data-key]')?.dataset.key);
   if(!s||!to||s===to)return;
   const index=sites.indexOf(to);
   sites.splice(sites.indexOf(s),1);sites.splice(index,0,s);save();render()
  }
 }
 return {render,edit,open,items:()=>sites.map(s=>({...s}))}
})();
function renderSites(){siteDesk.render()}
function siteItems(){return siteDesk.items()}
function openSiteById(id){siteDesk.open(id)}
function siteAdd(btn){siteDesk.edit(btn)}

