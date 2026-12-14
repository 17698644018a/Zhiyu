// Account labels live on the board. Browser sessions only live in the native host.
const poolRows=()=>board?.accounts||[];
const sessions=new Map(), selectedAccounts=new Set();
let poolFilter='all',poolQuery='',importRequest='',poolBusy=false;
const accountStatus={sleeping:'已休眠',starting:'检查中',loading:'独立环境 · 加载中',open:'已隔离 · 待核对',verified:'已隔离 · 本人已核对',blocked:'页面未加载',error:'环境异常'};
function accountMessage(kind,id=uid().replaceAll('-',''),payload='',url=''){
 if(!isDesktop||!window.chrome?.webview)throw Error('请在 Windows 客户端操作');
 window.chrome.webview.postMessage({kind,id,payload,url});
}
function labelText(s,n=48){
 if(typeof s!=='string'||!s.trim()||s.trim().length>n||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069=;<>]/u.test(s))throw Error('别名或分组无效，请使用简短文字，不要填写登录凭据。');
 return s.trim();
}
function rosterPlan(raw){
 const rows=JSON.parse(raw);
 if(!Array.isArray(rows)||!rows.length||rows.length>1001)throw Error('请使用 1 至 1000 行清单。');
 let cols=null;
 if(Array.isArray(rows[0])){
  cols=rows.shift().map(x=>({账号:'name',别名:'name',账号别名:'name',分组:'group',name:'name',group:'group'})[x]);
  if(!cols.includes('name')||cols.some(k=>k!=='name'&&k!=='group')||new Set(cols).size!==cols.length)throw Error('表头仅允许「账号别名」和可选的「分组」。');
 }
 if(!rows.length||rows.length>1000)throw Error('请导入 1 至 1000 条账号别名。');
 const norm=s=>s.normalize('NFKC').toLowerCase(),known=new Set(poolRows().map(a=>norm(a.name))),items=[];
 for(const row of rows){
  if(!row||typeof row!=='object'||(!!cols!==Array.isArray(row))||(cols&&row.length>cols.length))throw Error('行格式不一致，请核对模板。');
  const data=cols?Object.fromEntries(cols.map((k,i)=>[k,row[i]])):row;
  if(Object.keys(data).some(k=>!['name','group'].includes(k)))throw Error('只接收 name 和 group，不接收密码、Cookie 或其他字段。');
  const name=labelText(data.name),group=data.group==null||data.group===''?'':labelText(data.group,24);
  if(known.has(norm(name)))continue;
  known.add(norm(name));items.push({id:uid().replaceAll('-',''),name,group,owner:null});
 }
 return {items,skip:rows.length-items.length};
}
async function saveAccounts(next,rev,feedback,done){
 if(poolBusy)return;
 poolBusy=true;
 try{
  await commitBoard(tasks,people,rev,next);
  selectedAccounts.clear();
  poolBusy=false;
  if(done)await done();else render();
 }catch(err){feedback.textContent=err.message||'保存失败，请重试。'}
 finally{poolBusy=false}
}
function previewAccounts(plan,trigger,rev){
 popup(trigger,'导入预览','<p id="importSummary"></p><ol id="accountPreview"></ol><small class="muted">新账号进入待分配区，首次打开时创建独立目录。请逐个登录。</small><p id="importFault" role="status"></p><footer><button class="primary" id="acceptAccounts">确认导入</button></footer>');
 dialogGuard=()=>!poolBusy;
 $('#importSummary').textContent='新增 '+plan.items.length+' 个，跳过 '+plan.skip+' 个同名账号';
 for(const a of plan.items){const li=document.createElement('li');li.textContent=a.name+' · '+(a.group||'未分组');$('#accountPreview').append(li)}
 $('#acceptAccounts').disabled=!plan.items.length;
 $('#acceptAccounts').onclick=()=>saveAccounts([...poolRows(),...plan.items],rev,$('#importFault'),()=>{poolFilter='all';poolQuery='';return dismiss(()=>render())});
}
function editAccount(btn,a){
 const rev=board.rev;
 popup(btn,a?'编辑账号':'添加账号','<form id="accountEntry"><label>账号别名<input required id="aliasName" maxlength="48" placeholder="例如 设计一组 01"></label><label>分组（可选）<input id="aliasGroup" maxlength="24"></label><p class="muted">仅填写识别用的别名。请勿填写密码、Cookie 或登录令牌。修改别名不会切换网站账号。</p><p id="entryFault" role="status"></p><footer><button class="primary">保存账号</button></footer></form>');
 $('#aliasName').value=a?.name||'';$('#aliasGroup').value=a?.group||'';
 dialogGuard=()=>!poolBusy;
 $('#accountEntry').onsubmit=e=>{
  e.preventDefault();
  try{
   const data={name:$('#aliasName').value,group:$('#aliasGroup').value};
   const name=labelText(data.name),group=data.group.trim()?labelText(data.group,24):'';
   if(poolRows().some(b=>b.id!==a?.id&&b.name.normalize('NFKC').toLowerCase()===name.normalize('NFKC').toLowerCase()))throw Error('此账号别名已存在。');
   if(a&&sessions.has(a.id))throw Error('请先关闭该账号窗口。');
   const next=a?poolRows().map(b=>b===a?{...a,name,group}:b):[...poolRows(),{id:uid().replaceAll('-',''),name,group,owner:null}];
   saveAccounts(next,rev,$('#entryFault'),()=>{poolFilter='all';poolQuery='';return dismiss(()=>render())});
  }catch(err){$('#entryFault').textContent=err.message}
 };
}
function poolNotice(msg){
 const dest=$('dialog[open] #accountNote')||$('#poolMsg');
 if(dest)dest.textContent=msg;
}
function taskAccounts(t){
 const matches=poolRows().filter(a=>a.owner===t.owner);
 if(!matches.length)return;
 const box=document.createElement('div');
 box.innerHTML='<label>岗位账号<select id="taskAccount"></select></label><button type="button" class="flat" id="openTaskAccount">打开隔离窗口</button> <small id="accountNote" role="status">仅打开网页，不发送任务。</small>';
 $('#taskBrief').parentNode.after(box);
 for(const a of matches)$('#taskAccount').add(new Option(a.name+' · '+a.id.slice(0,8),a.id));
 $('#openTaskAccount').onclick=()=>{
  if(stale||Number($('#who').value)!==t.owner)return poolNotice('请先保存岗位变更或载入最新任务。');
  const a=matches.find(row=>row.id===$('#taskAccount').value);
  const owner=people[t.owner];
  try{accountMessage('accountOpen',a.id,a.name+' · '+owner.n,owner.url||'https://muse.ai/')}
  catch(err){poolNotice(err.message)}
 };
}
function assignAccounts(ids,patch){
 if(poolBusy||!ids.size)return;
 if([...ids].some(id=>sessions.has(id)))return poolNotice('请先关闭所选账号的工作窗口，再调整归属。');
 if(patch.owner!=null&&!people[patch.owner])return;
 const changed=poolRows().filter(a=>ids.has(a.id)&&a.owner!==null&&'owner' in patch&&a.owner!==patch.owner);
 if(changed.length&&!confirm('将调整 '+changed.length+' 个已有岗位的账号。历史任务仍保留在原岗位，继续吗？'))return;
 saveAccounts(poolRows().map(a=>ids.has(a.id)?{...a,...patch}:a),board.rev,$('#poolMsg'));
}
function drawPool(){
 const rows=$('#poolRows');if(!rows)return;
 rows.replaceChildren();
 const accounts=poolRows(),unassigned=accounts.filter(a=>a.owner===null).length;
 $('#poolCount').textContent=accounts.length+' 个账号 · '+unassigned+' 个待分配 · '+sessions.size+' / '+limits[0]+' 个窗口 · '+[...sessions.values()].filter(s=>s==='sleeping').length+' 个休眠';
 const filtered=accounts.filter(a=>(poolFilter==='all'||String(a.owner)===poolFilter)&&[a.name,a.group,people[a.owner]?.n||''].join(' ').toLowerCase().includes(poolQuery.toLowerCase()));
 const counter=()=>{
  $('#poolChecked').textContent='已选 '+selectedAccounts.size;
  $('#allPool').checked=!!filtered.length&&filtered.every(a=>selectedAccounts.has(a.id));
  $('#setGroup').disabled=!selectedAccounts.size;
  $('#setOwner').disabled=!selectedAccounts.size;
 };
 for(const a of filtered){
  const row=document.createElement('div'),state=sessions.get(a.id),role=people[a.owner];
  row.className='poolRow';row.draggable=!state;
  row.ondragstart=e=>{e.dataTransfer.setData('application/x-muse-account',a.id);e.dataTransfer.effectAllowed='move'};
  row.innerHTML='<input type="checkbox"><div class="poolIdentity"><strong></strong><small></small></div><span class="poolOwner"></span><span class="poolStatus"></span><div class="poolButtons"><button class="link">编辑</button><button class="flat">打开登录</button></div>';
  row.querySelector('strong').textContent=a.name;
  row.querySelector('small').textContent=(a.group||'未分组')+' · '+a.id.slice(0,8);
  row.querySelector('.poolOwner').textContent=role?.n||'待分配';
  const status=row.querySelector('.poolStatus');
  status.textContent=accountStatus[state]||'未打开 · 待核对';
  status.style.color=state==='verified'?'var(--green)':state==='error'||state==='blocked'?'var(--gold)':'var(--muted)';
  const check=row.querySelector('input');
  check.setAttribute('aria-label','选择 '+a.name);check.checked=selectedAccounts.has(a.id);
  check.onchange=()=>{if(check.checked)selectedAccounts.add(a.id);else selectedAccounts.delete(a.id);counter()};
  const [edit,open]=row.querySelectorAll('button');
  edit.disabled=!!state;edit.onclick=()=>editAccount(edit,a);
  open.textContent=state==='sleeping'?'唤醒':state?'切到窗口':role?'打开工作区':'打开登录';
  open.onclick=()=>{
   if(stale||poolBusy)return poolNotice('请先载入最新数据或等待保存完成。');
   try{accountMessage('accountOpen',a.id,a.name+' · '+(role?.n||'待分配'),role?.url||'https://muse.ai/');poolNotice('请在独立窗口核对网站账号。岗位分配不会自动发送任务。')}
   catch(err){poolNotice(err.message)}
  };
  rows.append(row);
 }
 if(!filtered.length){const empty=document.createElement('p');empty.className='empty';empty.textContent=accounts.length?'没有匹配的账号':'添加一个账号，或导入清单后逐个登录。';rows.append(empty)}
 $('#allPool').onchange=e=>{for(const a of filtered)if(e.target.checked)selectedAccounts.add(a.id);else selectedAccounts.delete(a.id);drawPool()};
 counter();
}
function renderPool(){
 $('#batchAdd')?.remove();
 const btn=document.createElement('button');btn.id='batchAdd';btn.className='flat';btn.textContent='批量导入';
 $('#add').before(btn);$('#add').innerHTML=svg('plus')+'添加账号';$('#add').onclick=e=>editAccount(e.currentTarget);
 $('#content').innerHTML='<section class="glass pool"><div class="row"><h2>登录环境</h2><button id="configRuntime" class="flat">运行设置</button></div><small id="memoryUsage"></small><p id="poolCount"></p><p class="muted">每个账号独立登录。导入 XLSX、CSV 或 JSON，仅填写账号别名和分组。登录状态由本人核对。</p><div class="poolTools"><input type="search" id="poolSearch" placeholder="搜索别名、分组或岗位" aria-label="搜索账号"><select id="poolFilter" aria-label="筛选岗位"></select></div><div id="dropRoles"></div><div class="poolTools"><label><input id="allPool" type="checkbox"> 全选</label><small id="poolChecked"></small><select id="assignOwner" aria-label="目标岗位"></select><button class="flat" id="setOwner">分配岗位</button><button class="flat" id="setGroup">修改分组</button></div><p id="poolMsg" role="status">先关闭账号窗口，再拖动到上方岗位，或勾选后批量分配。</p><div id="poolRows"></div></section>';
 $('#configRuntime').onclick=e=>editRuntime(e.currentTarget);showMemory();
 $('#poolFilter').add(new Option('全部岗位','all'));
 for(const [i,label] of [['null','待分配'],...people.map((p,i)=>[String(i),num(i)+' · '+p.n])]){
  $('#poolFilter').add(new Option(label,i));$('#assignOwner').add(new Option(label,i));
  const target=document.createElement('button');target.textContent=label;target.className='flat';
  target.ondragover=e=>{e.preventDefault();target.classList.add('over')};
  target.ondragleave=()=>target.classList.remove('over');
  target.ondrop=e=>{e.preventDefault();target.classList.remove('over');const id=e.dataTransfer.getData('application/x-muse-account');if(poolRows().some(a=>a.id===id))assignAccounts(new Set([id]),{owner:i==='null'?null:+i})};
  target.onclick=()=>{if(selectedAccounts.size)assignAccounts(selectedAccounts,{owner:i==='null'?null:+i});else{$('#poolFilter').value=i;$('#poolFilter').onchange()}};
  $('#dropRoles').append(target);
 }
 $('#poolFilter').value=poolFilter;$('#poolSearch').value=poolQuery;
 $('#poolFilter').onchange=()=>{poolFilter=$('#poolFilter').value;selectedAccounts.clear();drawPool()};
 $('#poolSearch').oninput=()=>{poolQuery=$('#poolSearch').value.trim();selectedAccounts.clear();drawPool()};
 $('#setOwner').onclick=()=>{const v=$('#assignOwner').value;assignAccounts(selectedAccounts,{owner:v==='null'?null:+v})};
 $('#setGroup').onclick=()=>{const g=prompt('输入新分组，留空可清除分组');if(g!==null)try{assignAccounts(selectedAccounts,{group:g.trim()?labelText(g,24):''})}catch(err){poolNotice(err.message)}};
 btn.onclick=()=>{try{importRequest=uid().replaceAll('-','');accountMessage('accountImport',importRequest)}catch(err){poolNotice(err.message)}};
 drawPool();
}
let limits=[10,4,15],memoryLoad=-1;
function validLimits(a){
 return Array.isArray(a)&&a.length===3&&a.every(n=>Number.isInteger(n)&&n>=0&&n<=2147483647)&&a[0]>0&&a[1]<=a[0]&&a[2]<=1440;
}
try{const stored=JSON.parse(localStorage.getItem('museRuntime141'));if(validLimits(stored))limits=stored}catch{}
function showMemory(){
 const text=memoryLoad>=0?'系统内存使用率 '+memoryLoad+'%':'正在读取内存使用率';
 if($('#memoryUsage'))$('#memoryUsage').textContent=text;
 const warning=$('#memoryWarning');warning.hidden=memoryLoad<80;
 if(!warning.hidden)warning.textContent=text+'，建议保存工作并关闭暂时不用的账号窗口。';
}
function editRuntime(btn){
 popup(btn,'运行设置','<form id="limitForm"><label>同时打开的窗口上限<input type="number" required min="1" max="2147483647" id="maxOpen"></label><label>后台保活窗口数<input type="number" required min="0" id="warm"></label><label>后台空闲休眠（分钟，0 关闭定时休眠）<input type="number" required min="0" max="1440" id="idle"></label><p class="muted">超过保活数时，较早离开的后台网页会在至少 10 秒后休眠。休眠可能暂停网页任务和通知，窗口仍计入上限。降低上限不会强制关窗。</p><small id="limitError" role="status"></small><footer><button class="flat" type="button" id="defaults">填入默认值</button><button class="primary">保存设置</button></footer></form>');
 const fields=[$('#maxOpen'),$('#warm'),$('#idle')];
 const fill=a=>fields.forEach((el,i)=>el.value=a[i]);fill(limits);
 $('#defaults').onclick=()=>fill([10,4,15]);
 $('#limitForm').onsubmit=e=>{
  e.preventDefault();
  const next=fields.map(x=>x.valueAsNumber);
  if(!validLimits(next)){$('#limitError').textContent='后台保活数不能超过窗口上限。';return}
  try{
   localStorage.setItem('museRuntime141',JSON.stringify(next));
   accountMessage('runtime',undefined,next.join(','));
   limits=next;dismiss(()=>drawPool());
  }catch(err){$('#limitError').textContent='设置未能保存，请检查本地存储。'}
 };
}
if(window.museGlassDesktop&&window.chrome?.webview){
 window.chrome.webview.addEventListener('message',({data:d})=>{
  if(d?.kind!=='accountEvent')return;
  if(d.status==='memory'){memoryLoad=Number(d.payload);showMemory();return;}
  if(d.id===importRequest){
   importRequest='';
   if(!$('#batchAdd')||d.status==='cancel')return;
   try{if(d.status!=='preview')throw Error('无法读取文件，请使用 2 MB 以内的清单。');previewAccounts(rosterPlan(d.payload),$('#batchAdd'),board.rev)}
   catch(err){poolNotice(err instanceof SyntaxError?'请核对 JSON 格式。':err.message)}
   return;
  }
  if(d.status==='openFailed')return poolNotice('账号窗口未能打开。');
  if(d.status==='limit')return poolNotice('已达到 '+limits[0]+' 个窗口的上限。请关闭不用的窗口或调整运行设置。');
  if(d.status==='badLink')return poolNotice('岗位地址无法使用，请检查 Muse 地址。');
  if($('#taskAccount')?.value===d.id)poolNotice(d.status==='closed'?'窗口已关闭':accountStatus[d.status]||'请查看账号窗口');
  if(d.status==='closed')sessions.delete(d.id);else if(Object.hasOwn(accountStatus,d.status))sessions.set(d.id,d.status);
  drawPool();
 });
 accountMessage('runtime',undefined,limits.join(','));
 accountMessage('accountList');
}
