const knowledgeUI = (() => {
 let records=[], revision=0, draft='', mode='auto', focus='all', query='', category='', limit=36, saving=false;
 const pending=r=>r.status!=='ready'||!r.category||r.category==='待整理';
 const message=text=>{if($('#kbMessage'))$('#kbMessage').textContent=text};
 const error=e=>message(e?.message||'操作未完成，请重试。');
 const filters=[
  ['all','全部',()=>true],['star','收藏',r=>r.favorite],['todo','待整理',pending],
  ['link','网址',r=>!!r.url],['note','笔记',r=>!r.url]
 ];
 function categories(){
  return [...new Set(records.map(r=>r.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
 }
 function reset(){
  category=query='';focus='all';limit=36;
  if($('#kbSearch'))$('#kbSearch').value='';
 }
 async function refresh(){
  if(!$('#kbList'))return;
  const token=++revision;
  try{
   const result=await KnowledgeStore.list();
   if(token!==revision||!$('#kbList'))return;
   records=result.slice().sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
   draw();
  }catch(e){if(token===revision)error(e)}
 }
 function collectInput(){
  const raw=draft.trim();
  if(!raw)throw Error('请先输入网址或笔记。');
  const lines=raw.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(mode==='note'||(mode==='auto'&&!lines.some(line=>/^https?:\/\//i.test(line))))return [{url:'',note:raw}];
  return lines.map((line,i)=>{
   if(!/^https?:\/\/\S+$/i.test(line))throw Error('第 '+(i+1)+' 行请填写完整的 http 或 https 网址，或切换为整段笔记。');
   return {url:line,note:''};
  });
 }
 function syncDraft(){
  if(!$('#kbInput'))return;
  $('#kbInput').disabled=saving;
  $('#kbMode').disabled=saving;
  $('#kbSave').disabled=saving||!draft.trim();
  $('#kbSave').textContent=saving?'保存中…':'保存';
  let label='支持多行网址，每行一个。Ctrl + Enter 保存';
  if(draft.trim())try{const rows=collectInput();label=rows[0].url?rows.length+' 个网址':'1 条文字笔记'}catch{label='请检查网址格式，或切换为整段笔记'}
  $('#kbHint').textContent=label;
 }
 async function submit(){
  if(saving)return;
  try{
   const items=collectInput();saving=true;syncDraft();
   const {added,skipped}=await KnowledgeStore.addMany(items);
   draft='';reset();
   if($('#kbInput'))$('#kbInput').value='';
   message('已保存 '+added.length+' 条'+(skipped?'，跳过 '+skipped+' 条重复资料':'')+'。');
   refresh();
   if(added.length)Promise.resolve().then(()=>queueKnowledge(added)).catch(error);
  }catch(e){error(e)}finally{saving=false;syncDraft()}
 }
 function edit(btn,row){
  popup(btn,'资料详情','<form id="kbForm"><label>标题<input id="kbTitle" required></label><label id="kbSourceLabel">原网址<input readonly id="kbSource"></label><label>分类<input id="kbGroup" list="kbGroups" placeholder="选择或输入分类"><datalist id="kbGroups"></datalist></label><label>标签<input id="kbTags" placeholder="用逗号分隔"></label><label>用途与摘要<textarea id="kbSummary" rows="3"></textarea></label><label>我的笔记<textarea id="kbNote" rows="4"></textarea></label><small id="kbFault" role="status"></small><footer><button class="danger" id="kbDelete" type="button">删除</button><button class="primary">保存修改</button></footer></form>');
  $('#kbTitle').value=row.title||row.url?.slice(0,500)||row.note.slice(0,60);
  $('#kbSourceLabel').hidden=!row.url;
  $('#kbSource').value=row.url||'';
  $('#kbGroup').value=row.category||'';
  for(const name of categories())$('#kbGroups').append(new Option(name,name));
  $('#kbTags').value=(row.tags||[]).join('，');
  $('#kbSummary').value=row.summary||'';
  $('#kbNote').value=row.note||'';
  for(const [id,max] of Object.entries({kbTitle:500,kbSummary:8000,kbNote:50000,kbGroup:80}))document.getElementById(id).maxLength=max;
  const form=$('#kbForm'),fault=$('#kbFault');
  let busy=false,dirty=false;
  form.oninput=()=>dirty=true;
  dialogGuard=()=>!busy&&(!dirty||confirm('放弃尚未保存的修改？'));
  async function commit(remove){
   if(busy)return;
   if(remove&&!confirm('确认删除这条本地资料？此操作无法撤销。'))return;
   busy=true;form.inert=true;
   try{
    if(remove)await KnowledgeStore.remove(row.id);
    else{
     const title=$('#kbTitle').value.trim(),note=$('#kbNote').value.trim();
     if(!title||(!row.url&&!note))throw Error('请保留标题和文字笔记内容。');
     const tags=[...new Set($('#kbTags').value.split(/[,，、;；\n]/).map(s=>s.trim().replace(/^#/,'')).filter(Boolean))];
     await KnowledgeStore.update(row.id,{title,note,category:$('#kbGroup').value.trim(),tags,summary:$('#kbSummary').value.trim(),status:'ready'},row.updatedAt);
    }
    busy=dirty=false;
    await dismiss(()=>{message(remove?'资料已删除。':'修改已保存。');refresh()});
   }catch(e){fault.textContent=e.message||'操作失败，请重试。'}
   finally{busy=false;form.inert=false}
  }
  form.onsubmit=e=>{e.preventDefault();commit(false)};
  $('#kbDelete').onclick=()=>commit(true);
 }
 function card(r){
  const el=document.createElement('article');
  el.className='kbCard glass';
  el.innerHTML='<div class="kbHead"><span class="kbGlyph"></span><small></small><button class="kbStar" type="button">★</button></div><button class="kbTitle"></button><p class="kbSummary"></p><div class="kbTags"></div><div class="kbBottom"><small></small><button class="link kbRetry">重新识别</button><button class="link kbEdit">编辑</button><button class="link kbOpen">打开'+svg('arrow-up-right')+'</button></div>';
  const find=s=>el.querySelector(s);
  let host='';
  if(r.url)try{host=new URL(r.url).hostname}catch{}
  find('.kbGlyph').innerHTML=svg(host?'bookmark':'pen-tool');
  find('.kbHead small').textContent=(host||'文字笔记')+' · '+new Date(r.createdAt).toLocaleDateString('zh-CN');
  const star=find('.kbStar');
  star.setAttribute('aria-label',r.favorite?'取消收藏':'设为收藏');star.setAttribute('aria-pressed',!!r.favorite);
  star.onclick=async()=>{star.disabled=true;try{await KnowledgeStore.update(r.id,{favorite:!r.favorite},r.updatedAt);await refresh()}catch(e){error(e)}finally{star.disabled=false}};
  const title=find('.kbTitle');
  title.textContent=r.title||r.url||r.note;title.title=title.textContent;
  title.onclick=find('.kbEdit').onclick=()=>edit(title,r);
  const preview=r.summary||r.note||r.url;
  find('.kbSummary').textContent=preview===r.title?'':preview;
  const tags=find('.kbTags');
  for(const name of (r.tags||[]).slice(0,5)){
   const b=document.createElement('button');b.textContent='#'+name;
   b.onclick=()=>{reset();query=name;$('#kbSearch').value=query;draw()};
   tags.append(b);
  }
  const label=find('.kbBottom small');
  label.textContent=r.status==='failed'?'识别失败':r.status==='pending'?'等待后台识别':r.category||'待整理';
  label.classList.toggle('kbPending',pending(r));
  const retry=find('.kbRetry');retry.hidden=!r.url&&!pending(r);
  retry.onclick=async()=>{retry.disabled=true;try{if(!pending(r)&&!confirm('将重新识别标题、摘要和分类，保留笔记和已有标签。继续吗？'))return;message('已请求重新识别。');await queueKnowledge([r],true)}catch(e){error(e)}finally{retry.disabled=false}};
  const open=find('.kbOpen');open.hidden=!host;
  open.onclick=async()=>{try{await openKnowledgeUrl(r.url)}catch(e){error(e)}};
  return el;
 }
 function draw(){
  const list=$('#kbList');if(!list)return;
  const groups=$('#kbCategory'),bar=$('#kbFilters');
  groups.replaceChildren(new Option('全部分类',''));
  for(const c of categories())groups.add(new Option(c,c));
  groups.value=category;if(groups.selectedIndex<0)groups.value=category='';
  bar.replaceChildren();
  const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const base=records.filter(r=>{
   if(category&&r.category!==category)return false;
   const hay=[r.title,r.summary,r.url,r.note,r.category,...(r.tags||[])].join(' ').toLowerCase();
   return terms.every(t=>hay.includes(t));
  });
  let result=[];
  for(const [id,name,match] of filters){
   const subset=base.filter(match),b=document.createElement('button');
   b.textContent=name+' '+subset.length;b.setAttribute('aria-pressed',focus===id);
   b.onclick=()=>{focus=id;limit=36;draw()};bar.append(b);
   if(id===focus)result=subset;
  }
  list.replaceChildren(...result.slice(0,limit).map(card));
  if(!result.length){
   const empty=document.createElement('div');empty.className='kbEmpty glass';
   empty.innerHTML=svg(records.length?'scan-search':'bookmark')+'<h2></h2><p></p><button class="link"></button>';
   empty.querySelector('h2').textContent=records.length?'没有匹配的资料':'从第一个网址或一段笔记开始';
   empty.querySelector('p').textContent=records.length?'试试更短的关键词或其他分类。':'先保存在本机。之后可以按用途、标题或标签查找。';
   const btn=empty.querySelector('button');btn.textContent=records.length?'清除筛选':'开始收集';
   btn.onclick=()=>{if(records.length){reset();draw()}else $('#kbInput').focus()};
   list.append(empty);
  }
  $('#kbMore').hidden=result.length<=limit;
 }
 function render(){
  const add=$('#add');add.innerHTML=svg('plus')+'收集资料';add.onclick=()=>$('#kbInput').focus();
  $('#content').innerHTML='<section class="glass kbCollector"><div class="row"><h2>'+svg('sparkles')+'快速收集</h2><button id="kbSettings" class="link">'+svg('sliders-horizontal')+'整理设置</button></div><textarea id="kbInput" rows="3" aria-label="收集网址或笔记" placeholder="粘贴 https:// 开头的网址，或写一段笔记…"></textarea><div class="kbActions"><select id="kbMode" aria-label="收集格式"><option value="auto">自动判断</option><option value="link">批量网址</option><option value="note">整段笔记</option></select><small id="kbHint"></small><button id="kbSave" class="primary">保存</button></div></section><div id="kbMessage" role="status"></div><div class="kbSearchBox"><label>'+svg('scan-search')+'<input type="search" id="kbSearch" placeholder="搜索用途、标题、网址、笔记或标签" aria-label="搜索资料"></label><select id="kbCategory" aria-label="筛选分类"></select></div><div id="kbFilters"></div><div id="kbList"></div><button hidden id="kbMore" class="link">加载更多</button>';
  $('#kbSettings').onclick=e=>knowledgeSettings(e.currentTarget);
  const state=document.createElement('span');state.id='kbReadState';
  $('#kbSettings').before(state);kbShowMode();
  $('#kbInput').value=draft;$('#kbMode').value=mode;$('#kbSearch').value=query;
  $('#kbInput').oninput=e=>{draft=e.target.value;syncDraft()};
  $('#kbInput').onkeydown=e=>{if(e.ctrlKey&&e.key==='Enter'&&!e.isComposing){e.preventDefault();submit()}};
  $('#kbMode').onchange=e=>{mode=e.target.value;syncDraft()};
  $('#kbSave').onclick=submit;
  $('#kbSearch').oninput=e=>{query=e.target.value;limit=36;draw()};
  $('#kbCategory').onchange=e=>{category=e.target.value;limit=36;draw()};
  $('#kbMore').onclick=()=>{limit+=36;draw()};
  syncDraft();refresh();
 }
 window.addEventListener('knowledge-changed',refresh);
 window.knowledgeHasDraft=()=>!!draft.trim()||saving;
 return {render,getCategory:()=>category,setCategory:name=>{reset();category=name||'';if($('#kbList'))refresh()},find:q=>{reset();query=q;$('#kbSearch').value=q;refresh()}};
})();
function renderKnowledge(){knowledgeUI.render()}

