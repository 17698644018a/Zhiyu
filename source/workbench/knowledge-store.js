// Deliberately independent of the board, account profiles and task exports.
const KnowledgeStore=(()=>{
 const table='entries';
 let opening;
 function connect(){
  if(!opening)opening=new Promise((resolve,reject)=>{
   const req=indexedDB.open('muse-glass-knowledge',1);
   req.onupgradeneeded=()=>{
    const entries=req.result.createObjectStore(table,{keyPath:'id'});
    entries.createIndex('identity','identity',{unique:true});
   };
   req.onerror=()=>reject(req.error);
   req.onsuccess=()=>{
    const db=req.result;
    db.onversionchange=()=>{db.close();opening=null};
    db.onclose=()=>{opening=null};
    resolve(db);
   };
  }).catch(err=>{opening=null;throw err});
  return opening;
 }
 // Queue subsequent requests inside IDB callbacks. Never report success before commit.
 async function transact(mode,run){
  const db=await connect();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(table,mode);
   let value,failure;
   tx.oncomplete=()=>resolve(value);
   tx.onabort=()=>reject(failure||tx.error||Error('知识库保存失败，请检查可用空间。'));
   function guard(fn){
    try{fn()}catch(err){failure=err;tx.abort()}
   }
   function read(req,next){req.onsuccess=()=>guard(()=>next(req.result))}
   guard(()=>run(tx.objectStore(table),read,result=>{value=result}));
  });
 }
 function fail(message,code='INVALID'){throw Object.assign(Error(message),{code})}
 function str(value,max,name){
  if(typeof value!=='string'||value.trim().length>max||value.includes('\0'))fail(name+'格式错误或超过 '+max+' 字。');
  return value.trim();
 }
 function format(input){
  let url=str(input.url,8192,'网址'),note=str(input.note,50000,'笔记');
  if(!url&&!note)fail('请填写网址或笔记。');
  let identity='note:'+note.replace(/\r\n?/g,'\n'),fallback=note.split(/\r?\n/)[0].slice(0,80);
  if(url){
   if(!/^https?:\/\/[^\s\\]/i.test(url)||/[\s\\]/.test(url))fail('请输入完整的 HTTP 或 HTTPS 网址。');
   let u;
   try{u=new URL(url)}catch{fail('网址无效，请检查后重试。')}
   if(u.username||u.password)fail('网址不能包含登录凭据。');
   url=str(u.href,8192,'网址');
   fallback=u.hostname;
   // Preserve fragments (including SPA routes) and meaningful query parameters.
   identity='url:'+url;
  }
  const title=str(input.title,500,'标题')||fallback;
  const summary=str(input.summary,8000,'摘要'),category=str(input.category,80,'分类')||'待整理';
  if(!Array.isArray(input.tags)||input.tags.length>32)fail('标签最多 32 个。');
  const tags=[...new Set(input.tags.map(t=>str(t,80,'标签')).filter(Boolean))];
  const {favorite,status}=input;
  if(typeof favorite!=='boolean'||!['pending','ready','failed'].includes(status))fail('收藏状态无效。');
  return {identity,url,title,note,summary,category,tags,favorite,status};
 }
 function record({identity,...item}){return item}
 function object(input){
  if(!input||typeof input!=='object'||Array.isArray(input))fail('知识条目格式无效。');
  return input;
 }
 async function addMany(inputs,restore=false){
  if(!Array.isArray(inputs))fail('请提供条目列表。');
  const candidates=inputs.map(input=>format({url:'',title:'',note:'',summary:'',category:'',tags:[],favorite:false,...object(input),status:restore?(input.status==='pending'?'ready':input.status):'pending'}));
  return transact('readwrite',(store,read,done)=>{
   const index=store.index('identity'),added=[];
   let pos=0;
   function next(){
    if(pos===candidates.length)return done({added,skipped:pos-added.length});
    const source=inputs[pos],fields=candidates[pos++];
    read(index.getKey(fields.identity),found=>{
     if(found===undefined){
      const now=new Date().toISOString();
      const date=restore&&typeof source.createdAt==='string'&&Number.isFinite(Date.parse(source.createdAt))?new Date(source.createdAt).toISOString():now;
      const row={...fields,id:crypto.randomUUID(),createdAt:date,updatedAt:now};
      store.add(row);added.push(record(row));
     }
     next();
    });
   }
   next();
  });
 }
 // IndexedDB also accepts key ranges, which could delete multiple entries.
 function validateId(id){
  if(typeof id!=='string'||!id.trim())fail('条目 ID 无效。');
 }
 async function update(id,patch,expectedUpdatedAt){
  validateId(id);
  const changes={...object(patch)};
  if('tags' in changes&&Array.isArray(changes.tags))changes.tags=changes.tags.slice();
  return transact('readwrite',(store,read,done)=>{
   read(store.get(id),old=>{
    if(!old)fail('该条目已删除。','NOT_FOUND');
    if(expectedUpdatedAt!==undefined&&old.updatedAt!==expectedUpdatedAt)fail('该条目已有新内容，请刷新后再试。','CONFLICT');
    const fields=format({...old,...changes});
    const updatedAt=new Date(Math.max(Date.now(),Date.parse(old.updatedAt)+1)).toISOString();
    const row={...fields,id,createdAt:old.createdAt,updatedAt};
    read(store.index('identity').getKey(row.identity),found=>{
     if(found!==undefined&&found!==id)fail('已有相同网址或笔记。','DUPLICATE');
     store.put(row);done(record(row));
    });
   });
  });
 }
 function list(){
  return transact('readonly',(store,read,done)=>{
   read(store.getAll(),rows=>done(rows.map(record).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))));
  });
 }
 async function remove(id){
  validateId(id);
  return transact('readwrite',store=>store.delete(id));
 }
 return Object.freeze({list,addMany,update,remove});
})();
