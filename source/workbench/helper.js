(()=>{
 const roles=[
  ['general','通用助手','先给出结论，再列出可执行的建议。'],
  ['design','设计顾问','作为室内设计顾问，从动线、尺度、材料和预算分析，列出待核实条件。'],
  ['summary','总结助手','提炼核心结论、关键依据和行动清单，忠于原文，不添加未知信息。']
 ];
 const threads=new Map();
 let active='general',panel,busy=false;
 const el=id=>panel.querySelector('#hp'+id);
 const thread=()=>threads.get(active);
 const role=()=>roles.find(r=>r[0]===active);
 function button(label,fn){
  const b=document.createElement('button');b.textContent=label;b.onclick=()=>fn(b);return b;
 }
 function draw(){
  const t=thread(),log=el('Log');log.replaceChildren();
  if(!t.history.length&&!t.pending){
   const welcome=document.createElement('div');welcome.className='hpIntro';
   welcome.innerHTML='<b>✧</b><strong></strong><p></p>';
   welcome.querySelector('strong').textContent=role()[1];
   welcome.querySelector('p').textContent=role()[2];
   log.append(welcome);
  }
  for(const m of t.history){
   const item=document.createElement('div');item.className='hpLine '+m.role;item.textContent=m.content;
   log.append(item);
   if(m.role==='assistant'){
    const actions=document.createElement('div');
    actions.append(button('复制',async b=>{
     try{await navigator.clipboard.writeText(m.content);b.textContent='已复制'}catch{b.textContent='请手动复制'}
    }),button('收藏为笔记',async b=>{
     b.disabled=true;
     try{
      const result=await KnowledgeStore.addMany([{title:m.content.slice(0,50),note:m.content,favorite:true,category:'助手笔记',status:'ready'}],true);
      b.textContent=result.added.length?'已收藏':'笔记已存在';
      kbChanged();
     }catch{b.textContent='重试收藏';b.disabled=false}
    }));log.append(actions);
   }
  }
  if(t.pending||t.partial){
   const q=document.createElement('div');q.className='hpLine user';q.textContent=t.pending||t.partial;log.append(q);
   const a=document.createElement('div');a.id='hpStream';a.className='hpLine assistant';
   a.textContent=t.reply||'正在等待回复…';log.append(a);
  }
  el('State').textContent=t.notice||'对话仅本次有效 · API 按用量计费';
  el('Send').disabled=busy&&(!t.request||t.stopping);
  el('Send').textContent=t.request?(t.stopping?'停止中…':'停止'):'发送 ↑';
  el('Clear').disabled=!!t.pending;el('Key').disabled=busy;
  log.scrollTop=log.scrollHeight;
 }
 function choose(id){
  if(!panel)init();
  if(!roles.some(r=>r[0]===id))return false;
  active=id;
  if(!threads.has(id))threads.set(id,{history:[],draft:'',model:'deepseek-flash'});
  el('Role').value=id;el('Input').value=thread().draft;el('Model').value=thread().model;
  el('Custom').hidden=true;draw();return true;
 }
 function stop(t){
  if(!t.request||t.stopping)return;
  window.chrome.webview.postMessage({kind:'kbChat',id:t.request,url:'stop',payload:''});
  t.stopping=true;draw();
 }
 function streamChat(t,payload){
  const bridge=window.chrome.webview,id=crypto.randomUUID().replaceAll('-','');
  return new Promise((resolve,reject)=>{
   const done=()=>{
    bridge.removeEventListener('message',receive);clearTimeout(timer);t.request='';
   };
   function receive({data}){
    if(data?.id!==id)return;
    if(data.kind==='chatDelta'&&!t.stopping){
     t.reply+=data.part;
     if(thread()===t){
      const log=el('Log'),follow=log.scrollHeight-log.scrollTop-log.clientHeight<40;
      el('Stream').textContent=t.reply;
      if(follow)log.scrollTop=log.scrollHeight;
     }
    }
    if(data.kind==='kbAck'){
     done();
     if(t.stopping||data.status==='cancel'){
      t.notice=t.stopping?'已停止，已生成内容可能计费。':'已取消或超时。';resolve(null);
     }else if(data.status==='ok')resolve(data.value);
     else{t.notice=data.reason;reject(Error())}
    }
   }
   const timer=setTimeout(()=>{try{stop(t)}finally{done();reject(Error())}},600000);
   bridge.addEventListener('message',receive);
   t.request=id;draw();
   try{bridge.postMessage({kind:'kbChat',id,url:'',payload})}catch(e){done();reject(e)}
  });
 }
 async function send(){
  const t=thread(),content=t.draft.trim();
  if(!content||busy)return;
  if(content.length>16000){t.notice='本次输入超过 16000 字，请分段发送。';draw();return}
  const msg={role:'user',content},messages=[{role:'system',content:role()[2]},...t.history.slice(-16),msg];
  while(messages.length>2&&JSON.stringify(messages).length>50000)messages.splice(1,2);
  const payload=JSON.stringify({model:t.model,messages});
  busy=true;t.reply=t.partial="";t.stopping=false;t.pending=content;t.notice='';t.draft='';el('Input').value='';draw();
  try{
   if(!await kbCall('kbKeyState')&&!await kbCall('kbSetKey'))return;
   const answer=await streamChat(t,payload);
   if(answer){t.history.push(msg,{role:'assistant',content:answer});t.pending=''}
  }catch{t.notice=t.notice||'发送失败，请检查网络、密钥、余额和模型。'}
  finally{
   if(t.pending){if(t.reply)t.partial=content;t.draft=content+(t.draft?'\n'+t.draft:'');if(t===thread())el('Input').value=t.draft}
   t.pending='';busy=false;draw();
  }
 }
 function init(){
  if(panel&&panel.isConnected)return;
  panel=document.getElementById('helperPanel');
  panel.innerHTML=`<div class="hpBox">
   <div class="hpBar"><strong>✧ 智能助手</strong><button id="hpKey">密钥</button><button id="hpClear">清空</button></div>
   <div class="hpBar"><select id="hpRole" aria-label="选择助手"></select><button id="hpNew">＋ 自定义</button></div>
   <div id="hpCustom" hidden><input id="hpName" placeholder="助手名称" maxlength="24"><textarea id="hpPrompt" maxlength="4000" placeholder="角色提示词"></textarea><button id="hpAdd">创建并使用</button></div>
   <div id="hpLog" role="log"></div>
   <div class="hpCompose"><textarea id="hpInput" placeholder="输入问题或粘贴资料…"></textarea>
   <div class="hpBar"><select id="hpModel" aria-label="选择模型"><option value="deepseek-flash">DeepSeek Flash</option><option value="deepseek-v4-pro">DeepSeek V4 Pro</option></select><button id="hpSend" title="Ctrl + Enter">发送 ↑</button></div></div>
   <small id="hpState" role="status"></small></div>`;
  try{
   const saved=JSON.parse(localStorage.getItem('zy.helper.roles')||'[]');
   for(const r of saved)if(Array.isArray(r)&&r.length===3&&r.every(v=>typeof v==='string'&&v.trim())&&r[0].startsWith('custom-')&&!roles.some(a=>a[0]===r[0]))roles.push(r);
  }catch{}
  for(const [id,name] of roles)el('Role').add(new Option(name,id));
  el('Role').onchange=e=>choose(e.target.value);
  el('Model').onchange=e=>thread().model=e.target.value;
  el('New').onclick=()=>el('Custom').hidden=!el('Custom').hidden;
  el('Add').onclick=()=>{
   const name=el('Name').value.trim(),prompt=el('Prompt').value.trim();
   if(!name||!prompt||roles.some(r=>r[1]===name)){el('State').textContent='请填写未使用的名称和提示词。';return}
   const id='custom-'+crypto.randomUUID();
   roles.push([id,name,prompt]);el('Role').add(new Option(name,id));choose(id);
   el('Name').value=el('Prompt').value='';
   try{localStorage.setItem('zy.helper.roles',JSON.stringify(roles.slice(3)))}catch{el('State').textContent='保存失败，此角色仅本次可用。'}
  };
  el('Clear').onclick=()=>{thread().history=[];thread().partial=thread().reply='';thread().notice='';draw()};
  el('Key').onclick=async()=>{try{if(await kbCall('kbSetKey'))el('State').textContent='密钥已载入，仅本次启动有效。'}catch{el('State').textContent='无法设置密钥。'}};
  el('Input').oninput=e=>thread().draft=e.target.value;
  el('Input').onkeydown=e=>{if(e.ctrlKey&&e.key==='Enter'&&!e.isComposing){e.preventDefault();send()}};
  el('Send').onclick=()=>thread().request?stop(thread()):send();choose(active);
 }
 window.helperHasDraft=()=>Array.from(threads.values()).some(t=>t.pending||t.draft.trim());
 window.initHelper=init;window.helperActive=()=>active;window.helperChoose=choose;
 window.helperSelection=(text,title)=>{
  init();const t=thread();t.draft=[t.draft,title,text].filter(Boolean).join('\n');
  el('Input').value=t.draft;el('Input').focus();el('State').textContent='已放入草稿，请核对内容后发送。';
 };
})();
