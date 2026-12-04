const { chromium } = require('E:/WorkBuddy_Workspace/english-studio-v0.2.1/node_modules/playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), crypto = require('node:crypto'), cp = require('node:child_process');
const root = process.cwd(), key = 'englishRecorderOfflineMetaV1';
const server = http.createServer((request,response) => {
  const pathname = new URL(request.url,'http://127.0.0.1').pathname;
  if (pathname === '/seed') { response.end('synthetic seed'); return; }
  const file = path.join(root, pathname === '/' ? 'index.html' : pathname);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404); response.end(); return; }
  response.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.html') ? 'text/html' : 'text/plain');
  fs.createReadStream(file).pipe(response);
});
const snapshot = page => page.evaluate(async key => {
  const q=indexedDB.open('EnglishRecorderOfflineDB'); const db=await new Promise((r,j)=>{q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
  const stores={};
  for(const name of db.objectStoreNames) {
    const req=db.transaction(name).objectStore(name).getAll();
    const rows=await new Promise((r,j)=>{req.onsuccess=()=>r(req.result);req.onerror=()=>j(req.error)});
    stores[name]=await Promise.all(rows.map(async row=>{const {blob,...data}=row;return {...data,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')};}));
  }
  const raw=localStorage.getItem(key);db.close();return {raw,stores};
},key);
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'msedge',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const results=[];
  try {
    for(const scenario of [
      {name:'invalid-json-v2',raw:'{broken 中文',stores:['recordingsV2']},
      {name:'wrong-top-level-legacy',raw:'[1,2]',stores:['recordings']},
      {name:'invalid-record-conflict',raw:'{"2026-10-01":null}',stores:['recordings','recordingsV2']}
    ]) {
      const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:true}), page=await context.newPage(), errors=[];
      page.on('pageerror',error=>errors.push(String(error)));
      await page.goto(origin+'/seed');
      await page.evaluate(({scenario,key})=>new Promise((resolve,reject)=>{
        localStorage.setItem(key,scenario.raw);
        const req=indexedDB.open('EnglishRecorderOfflineDB',2);
        req.onupgradeneeded=()=>{for(const name of scenario.stores)req.result.createObjectStore(name,{keyPath:name==='recordings'?'date':'id'})};
        req.onerror=()=>reject(req.error);
        req.onsuccess=()=>{
          const db=req.result,tx=db.transaction(scenario.stores,'readwrite');
          for(const name of scenario.stores) {
            const row={date:'2026-10-01',filename:'same.m4a',mime:'audio/mp4',seconds:900,blob:new Blob(['synthetic-'+name],{type:'audio/mp4'})};
            if(name==='recordingsV2')row.id='2026-10-01-same.m4a';
            tx.objectStore(name).put(row);
          }
          tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error);
        };
      }),{scenario,key});
      const before=await snapshot(page);
      await page.goto(origin+'/index.html');
      assert.equal(await page.locator('#metadataWarn').isVisible(),true);
      assert.equal(await page.locator('#start').isDisabled(),true);
      assert.equal(await page.locator('#saveRecord').isDisabled(),true);
      await page.evaluate(()=>document.querySelector('#saveRecord').click());
      const rawDownload=page.waitForEvent('download');await page.locator('#metadataExport').click();const rawFile=await rawDownload;
      assert.deepEqual(fs.readFileSync(await rawFile.path()),Buffer.from(scenario.raw,'utf8'));
      await page.locator('.tab[data-page="history"]').click();
      await page.locator('#prevMonth').click();
      while(!(await page.locator('#monthTitle').innerText()).includes('2026 年 10 月')) await page.locator('#prevMonth').click();
      await page.waitForFunction(count=>document.querySelectorAll('#monthList audio').length===count,scenario.stores.length);
      await page.locator('.tab[data-page="data"]').click();await page.locator('#packMonth').fill('2026-10');
      for(const segment of ['0','1']) {
        await page.locator('#packWeek').selectOption(segment);await page.locator('#packBtn').click();await page.locator('#packDownload').waitFor({state:'visible'});
        const download=page.waitForEvent('download');await page.locator('#packDownload').click();const file=await download;
        const bytes=fs.readFileSync(await file.path()).toString('base64');
        const script="import sys,json,base64,zipfile,io,hashlib; z=zipfile.ZipFile(io.BytesIO(base64.b64decode(sys.stdin.read()))); m=json.loads(z.read('recordings-manifest.json')); print(json.dumps({'names':z.namelist(),'raw':z.read('metadata-original.txt').decode('utf-8'),'status':json.loads(z.read('metadata-status.json')),'audio':[{'store':x['sourceStore'],'date':x['date'],'sha':hashlib.sha256(z.read(x['path'])).hexdigest(),'declared':x['sha256']} for x in m]}))";
        const result=cp.spawnSync('python',['-c',script],{input:bytes,encoding:'utf8',maxBuffer:4*1024*1024});
        assert.equal(result.status,0,result.stderr);const zip=JSON.parse(result.stdout);
        assert.equal(zip.raw,scenario.raw);assert.equal(zip.status.status,'invalid');assert.ok(!zip.names.includes('record.csv')&&!zip.names.includes('record.json'));
        assert.equal(zip.audio.length,scenario.stores.length);
        for(const item of zip.audio){assert.equal(item.date,'2026-10-01');assert.equal(item.sha,item.declared);assert.equal(item.sha,crypto.createHash('sha256').update('synthetic-'+item.store).digest('hex'));}
      }
      for(let i=0;i<3;i++){await page.reload();assert.equal(await page.locator('#metadataWarn').isVisible(),true);assert.deepEqual(await snapshot(page),before);}
      assert.deepEqual(errors,[]);results.push({scenario:scenario.name,before,after:await snapshot(page),result:'pass'});await context.close();
    }
    const context=await browser.newContext({serviceWorkers:'block'}), first=await context.newPage(), second=await context.newPage();
    await first.goto(origin+'/index.html');await second.goto(origin+'/index.html');
    await first.locator('#note').fill('synthetic draft');
    await second.evaluate(key=>localStorage.setItem(key,'{runtime broken'),key);
    await first.locator('#metadataWarn').waitFor({state:'visible'});
    assert.equal(await first.locator('#note').inputValue(),'synthetic draft');
    assert.equal(await first.locator('#saveRecord').isDisabled(),true);
    assert.equal(await first.evaluate(key=>localStorage.getItem(key),key),'{runtime broken');
    await context.close();
    results.push({scenario:'runtime-corruption-preserves-draft',result:'pass'});
    const evidence=path.join(root,'evidence','data-init-01');fs.mkdirSync(evidence,{recursive:true});fs.writeFileSync(path.join(evidence,'results.json'),JSON.stringify(results,null,2));
    console.log(JSON.stringify(results));
  } finally {await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1});
