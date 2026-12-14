const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {chromium} = require('playwright');

const root = process.argv[2] || 'dist/MuseGlass-1.3-Windows-x64';
const base = 'https://muse-glass.example';
const entry = base + '/Muse-Glass.html';
const task = '桌面流程验收';
const errors = [];
let ctx, profile, importedProfile;
let lastBackup, archiveResult = 'saved';
const csp = [];
const chromiumPath = process.env.CHROMIUM_PATH || '/usr/bin/chromium';

async function openAt(directory) {
  const browser = await chromium.launchPersistentContext(directory, {
    executablePath:chromiumPath, headless:true, viewport:{width:1220,height:820},
    reducedMotion:'reduce', offline:true, args:['--no-proxy-server']
  });
  await browser.route(base + '/*', route => {
    if(route.request().url()===entry) return route.fulfill({path:path.join(root,'app','Muse-Glass.html'),contentType:'text/html; charset=utf-8'});
    return route.fulfill({path:path.join(root,'app','favicon.ico')});
  });
  await browser.exposeBinding('recordNativeBackup', async ({page}, x) => {
    if(x.kind==='accountList'||x.kind==='runtime')return;
    if(x.kind==='accountOpen'){
      assert.equal(x.url,'https://muse.ai/');
      return page.evaluate(id=>window.fakeWebViewAck({kind:'accountEvent',id,status:'open'}),x.id);
    }
    if(x.kind==='accountImport'){
      return page.evaluate(id=>window.fakeWebViewAck({kind:'accountEvent',id,status:'preview',payload:JSON.stringify([['账号别名','分组'],['设计一号','设计组'],['设计二号','设计组'],['设计一号','设计组']])}),x.id);
    }
    assert.equal(x.kind,'backup');
    assert.match(x.id,/^[a-f0-9]{32}$/);
    const json=JSON.parse(x.payload);
    assert.equal(json.schema,'MuseTasks3');
    assert.deepEqual(Object.keys(json),['schema','jobs']);
    lastBackup=x.payload;
    await page.evaluate(({id,status})=>window.fakeWebViewAck({kind:'backupAck',id,status}),{id:x.id,status:archiveResult});
  });
  await browser.addInitScript(() => {
    window.museGlassDesktop=true;
    const bus=new EventTarget();
    window.fakeWebViewAck=data=>bus.dispatchEvent(new MessageEvent('message',{data}));
    if(!window.chrome) window.chrome={};
    window.chrome.webview={
      addEventListener:bus.addEventListener.bind(bus),
      removeEventListener:bus.removeEventListener.bind(bus),
      postMessage:x=>window.recordNativeBackup(x)
    };
    window.policyViolations=[];
    window.addEventListener('securitypolicyviolation', e=>window.policyViolations.push(e.violatedDirective+' '+e.blockedURI));
  });
  const p=browser.pages()[0]||await browser.newPage();
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(entry);
  await p.getByRole('button',{name:'新建任务'}).waitFor();
  assert.match(await p.locator('#notice').innerText(),/Windows 客户端/);
  return [browser,p];
}
function findTask(p) { return p.locator('button.entry').filter({hasText:task}); }
function invisible(p) { return p.locator('dialog').waitFor({state:'hidden'}); }
(async()=>{
  profile=await fs.mkdtemp(path.join(os.tmpdir(),'muse-profile-'));
  importedProfile=await fs.mkdtemp(path.join(os.tmpdir(),'muse-import-'));
  let p;
  [ctx,p]=await openAt(profile);
  const pool=()=>p.getByRole('button',{name:'账号池',exact:true}).click();
  await pool();
  await p.locator('#configRuntime').click();
  assert.equal(await p.locator('#maxOpen').inputValue(),'10');
  await p.locator('#maxOpen').fill('2');
  await p.locator('#limitForm .primary').click();
  assert.match(await p.locator('#limitError').innerText(),/不能超过/);
  await p.locator('#maxOpen').fill('12');await p.locator('#idle').fill('0');
  await p.locator('#limitForm .primary').click(); await invisible(p);
  await p.evaluate(()=>window.fakeWebViewAck({kind:'accountEvent',id:'runtime',status:'memory',payload:'80'}));
  assert(await p.locator('#memoryWarning').isVisible());
  await p.evaluate(()=>window.fakeWebViewAck({kind:'accountEvent',id:'runtime',status:'memory',payload:'79'}));
  assert(!await p.locator('#memoryWarning').isVisible());
  await p.locator('#batchAdd').click();
  await p.waitForSelector('#acceptAccounts');
  assert.match(await p.locator('#importSummary').innerText(),/新增 2 个，跳过 1/);
  assert.equal(await p.locator('.poolRow').count(),0);
  await p.locator('#acceptAccounts').click();await invisible(p);
  assert.equal(await p.locator('.poolRow').count(),2);
  assert.equal(await p.evaluate(()=>{try{rosterPlan('[{"name":"test","cookie":"x"}]');return false}catch{return true}}),true);
  await p.locator('#allPool').check();await p.locator('#assignOwner').selectOption('1');await p.locator('#setOwner').click();
  await p.waitForFunction(()=>poolRows().every(a=>a.owner===1));
  const ids=await p.evaluate(()=>poolRows().map(a=>a.id));
  p.once('dialog',d=>d.accept());
  await p.locator('.poolRow').first().dragTo(p.locator('#dropRoles button').nth(3));
  await p.waitForFunction(()=>poolRows()[0].owner===2);
  await p.locator('.poolButtons button.flat').first().click();
  await p.waitForFunction(()=>document.querySelector('.poolStatus').textContent.includes('已隔离'));
  await p.getByRole('button',{name:'工作台',exact:true}).click();
  await p.locator('#add').click();
  await p.locator('#title').fill(task);
  await p.locator('#who').selectOption('2');
  await p.locator('#taskBrief').fill('请核对桌面工作台流程');
  await p.getByRole('button',{name:'分配任务'}).click();
  await invisible(p);
  await findTask(p).click();
  assert.equal(await p.locator('#taskAccount').inputValue(),ids[0]);
  await p.locator('#openTaskAccount').click();
  await p.waitForFunction(()=>document.querySelector('#accountNote').textContent.includes('已隔离'));
  await p.locator('#taskResult').fill('重启后仍在的草稿');
  await p.getByRole('button',{name:'保存草稿'}).click();
  await invisible(p);
  assert.match(await findTask(p).innerText(),/待开始/);
  csp.push(...await p.evaluate(()=>window.policyViolations));
  await ctx.close();

  [ctx,p]=await openAt(profile);
  await findTask(p).click();
  assert.deepEqual(await p.evaluate(()=>limits),[12,4,0]);
  assert.deepEqual(await p.evaluate(()=>poolRows().map(a=>a.id)),ids);
  assert.deepEqual(await p.evaluate(()=>poolRows().map(a=>a.owner)),[2,1]);
  assert.equal(await p.locator('#taskResult').inputValue(),'重启后仍在的草稿');
  await p.getByRole('button',{name:'开始处理'}).click();
  await invisible(p);
  await findTask(p).click();
  assert.equal(await p.locator('#taskResult').inputValue(),'重启后仍在的草稿');
  await p.getByRole('button',{name:'提交审核'}).click();
  await invisible(p);
  await findTask(p).click();
  await p.locator('#reviewNote').fill('补上尺寸');
  await p.getByRole('button',{name:'退回修改'}).click();
  await invisible(p);
  await p.getByRole('button',{name:'待修改',exact:true}).click();
  await findTask(p).click();
  assert.match(await p.locator('#returnReason').innerText(),/补上尺寸/);
  await p.locator('#taskResult').fill('已补尺寸，完成');
  await p.getByRole('button',{name:'提交审核'}).click();
  await invisible(p);
  await p.getByRole('button',{name:'全部',exact:true}).click();
  await findTask(p).click();
  await p.locator('#reviewNote').fill('已核对');
  await p.getByRole('button',{name:'审核通过'}).click();
  await invisible(p);
  await p.getByRole('button',{name:'任务迁移'}).click();
  archiveResult='error';
  await p.locator('#out').click();
  await p.waitForFunction(()=>document.querySelector('#result').textContent.includes('未导出备份'));
  archiveResult='cancelled';
  await p.locator('#out').click();
  await p.waitForFunction(()=>document.querySelector('#result').textContent.includes('已取消导出'));
  archiveResult='saved';
  await p.locator('#out').click();
  await p.waitForFunction(()=>document.querySelector('#result').textContent.includes('备份已保存'));
  assert(!lastBackup.includes(ids[0])&&!lastBackup.includes('设计一号'));
  const [job]=JSON.parse(lastBackup).jobs;
  assert.equal(job.title,task);
  assert.equal(job.state,3);
  assert.equal(job.result,'已补尺寸，完成');
  assert.equal(job.rounds.length,2);
  assert.equal(job.rounds[0].review.note,'补上尺寸');
  assert.equal(job.rounds[1].review.note,'已核对');
  csp.push(...await p.evaluate(()=>window.policyViolations));
  await ctx.close();

  [ctx,p]=await openAt(importedProfile);
  await p.getByRole('button',{name:'任务迁移'}).click();
  await p.locator('#infile').setInputFiles({name:'桌面测试.json',mimeType:'application/json',buffer:Buffer.from(lastBackup)});
  await p.waitForFunction(()=>document.querySelector('#result').textContent.includes('预计新增 1'));
  await p.locator('#merge').click();
  await p.waitForFunction(()=>document.querySelector('#result').textContent.includes('已新增 1'));
  await p.getByRole('button',{name:'关闭',exact:true}).click();
  await invisible(p);
  assert.equal(await findTask(p).count(),1);
  await findTask(p).click();
  assert.equal(await p.locator('#taskResult').inputValue(),'已补尺寸，完成');
  await p.locator("#roundVersions").locator("..").locator(":scope > summary").click();
  assert.match(await p.locator('#roundVersions').textContent({timeout:1000}),/第 2 版|已通过/);
  csp.push(...await p.evaluate(()=>window.policyViolations));
  assert.deepEqual(errors,[]);
  assert.deepEqual(csp,[]);
  console.log('PASS packaged HTML: cold start offline, draft after full restart, return/resubmit/approve, correlated desktop export (error/cancel/success mock), real JSON import on fresh profile.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
  if(ctx)await ctx.close();
  for(const p of [profile,importedProfile])if(p)await fs.rm(p,{recursive:true,force:true});
});
