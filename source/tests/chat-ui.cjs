const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
 const p=await b.newPage({viewport:{width:1380,height:850},offline:true});
 p.setDefaultTimeout(5000);
 const url='https://muse-glass.example/Muse-Glass.html';
 await p.route('**/*',r=>r.request().url()===url?r.fulfill({path:'app/Muse-Glass.html'}):r.abort());
 await p.addInitScript(()=>{
   window.museGlassDesktop=true;
   const bus=new EventTarget();
   window.reply=data=>bus.dispatchEvent(new MessageEvent('message',{data}));
   window.chrome.webview={addEventListener:bus.addEventListener.bind(bus),removeEventListener:bus.removeEventListener.bind(bus),postMessage:r=>{
    const id=r.id;
    if(r.kind==='kbKeyState')queueMicrotask(()=>reply({id,kind:'kbAck',status:'ok',value:true}));
    if(r.kind==='kbChat'){
     window.requestId=id;
     if(r.url==='stop')queueMicrotask(()=>reply({id,kind:'kbAck',status:'cancel'}));
     else queueMicrotask(()=>reply({id,kind:'chatDelta',part:'第一段'}));
    }
   }};
 });
 await p.goto(url);await p.fill('#hpInput','测试问题');await p.click('#hpSend');
 await p.waitForFunction(()=>document.querySelector('#hpLog').textContent.includes('第一段'));
 await p.click('#hpSend');await p.waitForFunction(()=>document.querySelector('#hpInput').value==='测试问题');
 await p.click('#hpSend');await p.waitForFunction(()=>document.querySelector('#hpSend').textContent==='停止');
 await p.evaluate(()=>reply({id:requestId,kind:'kbAck',status:'ok',value:'第一段第二段'}));
 await p.waitForFunction(()=>document.querySelector('#hpLog').textContent.includes('第一段第二段'));
 assert.equal(await p.inputValue('#hpInput'),'');console.log('PASS simulated streaming, cancel, restore draft and retry');
 }finally{await b.close()}
})();
