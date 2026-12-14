const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
 const p=await b.newPage({viewport:{width:1280,height:820},reducedMotion:'reduce'});
 p.setDefaultTimeout(4500);
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 const url='https://muse-glass.example/Muse-Glass.html';
 await p.route('**/*',r=>r.request().url()===url?r.fulfill({path:'app/Muse-Glass.html'}):r.abort());
 await p.goto(url);
 const open=()=>p.getByRole('button',{name:'网站空间',exact:true}).click();
 await open();
 for(let name of ['资料甲','资料乙']){
 if(name==='资料乙')await p.click('[data-cmd=split]');
 await p.click('.sdEmpty [data-cmd=new]');await p.fill('#sdName',name);await p.fill('#sdGroup',name==='资料甲'?'设计':'资料');await p.fill('#sdUrl','https://one.example/');
 await p.click('#sdEdit .primary');await p.waitForSelector('dialog[open]',{state:'hidden'});
 }
 await p.click('[data-cmd=scene]');await p.fill('#sdTitle','选材对比');await p.click('#sdScene .primary');
 await p.waitForSelector('dialog[open]',{state:'hidden'});await p.reload();await open();
 await p.selectOption('#sdSwitch',{label:'选材对比'});
 await p.waitForSelector('.sdPane');assert.equal(await p.locator('.sdPane').count(),2);
 await p.selectOption('#sdFilter',{label:'设计'});
 assert.equal(await p.locator('[data-key] [data-cmd=edit]:visible').count(),1);
 await p.locator('.sdTab [data-cmd=pin]').first().click();
 p.once('dialog',d=>d.accept());
 await p.locator('.sdTab [data-cmd=tabClose]').last().click();
 assert.equal(await p.locator('.sdTab').count(),1);
 await p.selectOption('#sdRecent',{index:1});
 assert.equal(await p.locator('.sdTab').count(),2);
 await p.keyboard.press('Control+k');await p.fill('#zyQuery','诊断');assert.match(await p.innerText('#zyResults'),/诊断/);
 assert.deepEqual(errors,[]);console.log('PASS scene, group, pin, close, restore and Ctrl+K');
 } finally{await b.close()}
})();
