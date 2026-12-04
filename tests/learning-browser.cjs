const { chromium } = require('C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const files = {'/index.html':'index.html','/app.js':'app.js','/service-worker.js':'service-worker.js','/manifest.webmanifest':'manifest.webmanifest','/icons/icon.svg':'icons/icon.svg'};
const server = http.createServer((req,res)=>{const url=new URL(req.url,'http://127.0.0.1').pathname;if(url==='/seed'){res.end('<title>seed</title>');return}const file=files[url];if(!file){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript':'text/html','Cache-Control':'no-store'});fs.createReadStream(path.join(root,file)).pipe(res)});
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  try {
    const ctx=await browser.newContext({serviceWorkers:'block'}),page=await ctx.newPage();await page.goto(origin+'/seed');
    const key=await page.evaluate(()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`});
    await page.evaluate(async k=>{localStorage.setItem('englishRecorderOfflineMetaV1',JSON.stringify({[k]:{seconds:900,done:true,audioFilename:'synthetic.m4a',audioFormat:'audio/mp4',note:'old',lessonProgress:'old progress',readCount:2,other:'preserve'}}));const req=indexedDB.open('EnglishRecorderOfflineDB',2);req.onupgradeneeded=()=>req.result.createObjectStore('recordingsV2',{keyPath:'id'});const db=await new Promise(r=>req.onsuccess=()=>r(req.result));const tx=db.transaction('recordingsV2','readwrite');tx.objectStore('recordingsV2').put({id:'original',date:k,seconds:900,filename:'synthetic.m4a',mime:'audio/mp4',blob:new Blob(['synthetic'],{type:'audio/mp4'})});await new Promise(r=>tx.oncomplete=r);db.close()},key);
    await page.goto(origin+'/index.html'); const save=async()=>{const dialog=page.waitForEvent('dialog').then(d=>d.accept());await page.locator('#saveRecord').click();await dialog};
    const meta=()=>page.evaluate(k=>JSON.parse(localStorage.getItem('englishRecorderOfflineMetaV1'))[k],key);
    const mode=process.argv[2]||'all';
    if(mode==='data03'||mode==='all') {await page.locator('#note').fill('new');await page.locator('#lessonProgress').fill('new progress');await page.locator('#readCount').fill('4');await save();let m=await meta();assert.equal(m.note,'new');assert.equal(m.lessonProgress,'new progress');assert.equal(m.readCount,4);}
    if(mode==='data02'||mode==='all') {await save();const m=await meta();assert.equal(m.seconds,900);assert.equal(m.done,true);assert.equal(m.audioFilename,'synthetic.m4a');assert.equal(m.other,'preserve');}
    if(mode==='all') {
      const audio=()=>page.evaluate(async()=>{const req=indexedDB.open('EnglishRecorderOfflineDB');const db=await new Promise(r=>req.onsuccess=()=>r(req.result));const get=db.transaction('recordingsV2').objectStore('recordingsV2').getAll();const rows=await new Promise(r=>get.onsuccess=()=>r(get.result));const x=rows[0];const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await x.blob.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');db.close();return {...x,blob:undefined,sha}});
      const initial=await audio();
      await page.locator('#note').fill('');await save();assert.equal((await meta()).note,'');
      await page.locator('#note').fill('unsaved');await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});document.dispatchEvent(new Event('visibilitychange'))});assert.equal(await page.locator('#note').inputValue(),'unsaved');await save();
      await page.reload();assert.equal(await page.locator('#note').inputValue(),'unsaved');await save();await save();assert.deepEqual(await audio(),initial);let m=await meta();assert.equal(m.seconds,900);assert.equal(m.done,true);assert.equal(m.audioFormat,'audio/mp4');assert.equal(m.other,'preserve');
      await page.evaluate(k=>{const all=JSON.parse(localStorage.getItem('englishRecorderOfflineMetaV1'));all[k].seconds=42;all[k].done=false;localStorage.setItem('englishRecorderOfflineMetaV1',JSON.stringify(all))},key);await page.reload();await page.locator('#note').fill('short');await save();m=await meta();assert.equal(m.seconds,42);assert.equal(m.done,false);
      const empty=await browser.newContext({serviceWorkers:'block'}), p=await empty.newPage();await p.goto(origin+'/index.html');await p.locator('#note').fill('first');const emptyDialog=p.waitForEvent('dialog').then(d=>d.accept());await p.locator('#saveRecord').click();await emptyDialog;assert.equal(await p.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('englishRecorderOfflineMetaV1')))[0].note),'first');await p.reload();assert.equal(await p.locator('#note').inputValue(),'first');await empty.close();
      fs.mkdirSync(path.join(root,'evidence'),{recursive:true});fs.writeFileSync(path.join(root,'evidence','learning-browser.json'),JSON.stringify({browser:browser.version(),completed:['first-save','edit','clear','progress-and-count','900-seconds','42-seconds','no-recording','visibility-event','reload','repeated-save','audio-sha256'],initialAudio:initial,finalAudio:await audio()},null,2));
    }
    await ctx.close();console.log(`${mode} passed`);
  }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
