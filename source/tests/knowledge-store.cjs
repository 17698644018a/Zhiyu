const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const ctx=await browser.newContext({offline:true});
  const src=fs.readFileSync(path.join(__dirname,'../workbench/knowledge-store.js'),'utf8');
  await ctx.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Offline test</title>'}));
  await ctx.addInitScript({content:src+'\nwindow.K=KnowledgeStore;'});
  const p=await ctx.newPage(),q=await ctx.newPage();
  for(const page of [p,q])await page.goto('https://kb-test.invalid/');
  const batch=await p.evaluate(()=>K.addMany([{url:'HTTPS://EXAMPLE.ORG:443'},{url:'https://example.org/'},{note:'note\nsecond line'}]));
  assert.equal(batch.skipped,1);
  const [link,note]=batch.added;
  assert.equal(link.title,'example.org');
  assert.equal(note.title,'note');
  assert.equal(link.status,'pending');
  assert.equal(note.category,'待整理');
  assert.equal(await p.evaluate(()=>K.remove(IDBKeyRange.lowerBound('')).catch(e=>e.code)),'INVALID');
  assert.equal(await p.evaluate(id=>K.update(id,{tags:Array(33).fill('x')}).catch(e=>e.code),note.id),'INVALID');
  assert.equal(await p.evaluate(id=>K.update(id,{note:'x'.repeat(50001)}).catch(e=>e.code),note.id),'INVALID');
  const outcomes=await Promise.all([p,q].map(page=>page.evaluate(()=>K.addMany([{note:'same'}]))));
  assert.equal(outcomes[0].skipped+outcomes[1].skipped,1);
  const changed=await p.evaluate(id=>K.update(id,{title:'manual',favorite:true,tags:['tag','tag']}),link.id);
  assert.deepEqual(changed.tags,['tag']);
  assert(changed.updatedAt>link.updatedAt);
  assert.equal(await q.evaluate(r=>K.update(r.id,{title:'background'},r.updatedAt).catch(e=>e.code),link),'CONFLICT');
  assert.equal(await p.evaluate(id=>K.update(id,{url:'https://example.org/'}).catch(e=>e.code),note.id),'DUPLICATE');
  for(const url of ['javascript:alert(1)','https://username:pw@example.org','file:///tmp/x','https://bad domain/']){
   assert.equal(await p.evaluate(url=>K.addMany([{note:'rollback'},{url}]).catch(e=>e.code),url),'INVALID');
  }
  await q.reload();
  const rows=await q.evaluate(()=>K.list());
  assert.equal(rows.length,3);
  assert.deepEqual(rows.find(x=>x.id===link.id),changed);
  await p.evaluate(id=>K.remove(id),link.id);
  assert.equal(await q.evaluate(id=>K.update(id,{title:'late'}).catch(e=>e.code),link.id),'NOT_FOUND');
  assert.deepEqual(await p.evaluate(async()=>(await indexedDB.databases()).map(x=>x.name)),['muse-glass-knowledge']);
  console.log('PASS isolated IndexedDB, duplicates, concurrent writers, stale edits, input validation, reload, deletion.');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
