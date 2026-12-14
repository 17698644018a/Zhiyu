const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
 const ctx=await b.newContext({offline:true,viewport:{width:1220,height:820},reducedMotion:'reduce',colorScheme:'light'});
 const entry='https://muse-glass.example/Muse-Glass.html';
 await ctx.route('**/*',route=>route.request().url()===entry?route.fulfill({path:path.resolve('app/Muse-Glass.html'),contentType:'text/html;charset=utf-8'}):route.abort());
 await ctx.addInitScript(()=>{
  window.museGlassDesktop=true;window.calls=[];
  const bus=new EventTarget();window.chrome=window.chrome||{};
  window.chrome.webview={addEventListener:bus.addEventListener.bind(bus),removeEventListener:bus.removeEventListener.bind(bus),
   postMessage:r=>{
    if(!r.kind.startsWith('kb'))return;
    window.calls.push(r);
    let value=true,status='ok';
    if(r.kind==='kbKeyState')value=false;
    if(r.kind==='kbRead'){
     if(r.url.includes('failed'))status='error';
     value={fields:['图纸下载','本地页面介绍','样例'],ai:JSON.stringify({title:'施工图集',category:'室内设计',summary:'用于查找家具尺寸和收口节点',tags:['家具','节点']})};
    }
    if(r.kind==='kbBackup')window.backup=r.payload;
    setTimeout(()=>bus.dispatchEvent(new MessageEvent('message',{data:{kind:'kbAck',id:r.id,status,value}})),10);
   }
  };
 });
 const p=await ctx.newPage(),errors=[];
 p.setDefaultTimeout(6000);p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(entry);
 const go=async()=>{await p.locator('#add:enabled').waitFor();await p.getByRole('button',{name:'知识中心',exact:true}).click();await p.locator('#kbInput').waitFor()};
 const save=async(text,n)=>{await p.fill('#kbInput',text);await p.click('#kbSave');await p.waitForFunction(async n=>{const a=await KnowledgeStore.list();return a.length===n&&!a.some(r=>r.status==='pending')},n)};
 await go();
 await save('https://github.com/ldjx7/multi-agent-account-manager\nhttps://www.autodesk.com/\nhttps://www.autodesk.com/',2);
 await save('储能逆变器选型\n记录电池容量和输出功率。',3);
 assert.equal(await p.evaluate(()=>calls.length),0);
 await p.fill('#kbSearch','电池');assert.equal(await p.locator('.kbCard').count(),1);
 await p.click('.kbStar');await p.waitForSelector('.kbStar[aria-pressed=true]');
 await p.click('.kbEdit');await p.fill('#kbTitle','储能设备选型');await p.click('#kbForm .primary');await p.waitForSelector('dialog',{state:'hidden'});
 await p.fill('#kbSearch','');
 await p.click('#kbSettings');await p.check('#kbNetwork');
 await p.click('#kbKey');await p.check('#kbUseAI');p.once('dialog',d=>d.accept());await p.click('#kbApply');
 await save('https://example.org/catalog',4);
 await save('室内设计课程\n周五复习平面布局与动线。',5);
 assert.equal(await p.evaluate(()=>calls.filter(r=>r.kind==='kbRead').length),1);
 assert.equal(await p.evaluate(()=>calls.some(r=>JSON.stringify(r).includes('周五复习'))),false);
 await p.fill('#kbSearch','收口');assert.equal(await p.locator('.kbCard').count(),1);
 await p.fill('#kbSearch','');
 await p.click('#kbSettings');await p.click('#kbExport');await p.waitForFunction(()=>window.backup&&document.querySelector('#kbCfgNote').textContent.includes('已保存'));
 const raw=await p.evaluate(()=>window.backup);
 assert.equal(JSON.parse(raw).items.length,5);
 await p.click('#kbApply');
 await p.reload();await go();await p.waitForSelector('.kbCard');assert.equal(await p.locator('.kbCard').count(),5);
 assert.equal(await p.locator('.kbStar[aria-pressed=true]').count(),1);
 await p.locator('.kbEdit').first().click();p.once('dialog',d=>d.accept());await p.click('#kbDelete');await p.waitForFunction(()=>document.querySelectorAll('.kbCard').length===4);
 await p.click('#kbSettings');p.once('dialog',d=>d.accept());await p.setInputFiles('#kbFile',{name:'restore.json',mimeType:'application/json',buffer:Buffer.from(raw)});
 await p.waitForFunction(()=>document.querySelector('#kbCfgNote').textContent.includes('跳过 4'));
 await p.click('#kbApply');await p.waitForFunction(()=>document.querySelectorAll('.kbCard').length===5);
 for(const width of [1220,540]){
  await p.setViewportSize({width,height:width===1220?1010:820});await p.waitForTimeout(180);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.MUSE_PREVIEW)await p.screenshot({path:path.join(process.env.MUSE_PREVIEW,'preview'+width+'.png')});
 }
 await save('https://example.org/failed',6);
 await p.waitForFunction(async()=> (await KnowledgeStore.list()).some(x=>x.status==='failed'));
 assert.deepEqual(errors,[]);console.log('PASS batch, notes, deduplication, privacy, mocked AI, search, edit, favorite, reload, JSON restore, narrow layout and failed request.');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
