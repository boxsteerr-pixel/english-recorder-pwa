const {chromium} = require('E:/WorkBuddy_Workspace/english-studio-v0.2.1/node_modules/playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const server = http.createServer((req,res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/seed') { res.end('seed'); return; }
  const file = path.join(root, pathname === '/' ? 'index.html' : pathname);
  if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : 'text/html');
  fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const browser = await chromium.launch({channel:'msedge',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  try {
    const context = await browser.newContext({timezoneId:'UTC',permissions:['microphone'],serviceWorkers:'block'});
    const page = await context.newPage(), origin = 'http://127.0.0.1:' + server.address().port;
    await page.clock.install({time:new Date('2026-12-02T23:59:00Z')});
    await page.goto(origin + '/seed');
    await page.evaluate(() => localStorage.setItem('englishRecorderOfflineMetaV1',JSON.stringify({'2026-12-02':{note:'old'},'2026-12-03':{note:'next'}})));
    await page.evaluate(async () => {
      const request = indexedDB.open('EnglishRecorderOfflineDB',2);
      request.onupgradeneeded = () => request.result.createObjectStore('recordingsV2',{keyPath:'id'});
      const db = await new Promise((resolve,reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      const tx = db.transaction('recordingsV2','readwrite');
      for (let day=1; day<=7; day++) { const date = '2026-12-' + String(day).padStart(2,'0'); tx.objectStore('recordingsV2').put({id:date,date,filename:date+'.webm',seconds:10,blob:new Blob(['synthetic-'+date],{type:'audio/webm'})}); }
      await new Promise((resolve,reject) => { tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error); }); db.close();
    });
    await page.goto(origin + '/index.html');
    await page.locator('#inc').click(); assert.equal(await page.locator('#readCount').inputValue(),'1');
    await page.locator('#note').fill('draft');
    await page.clock.setFixedTime(new Date('2026-12-03T00:01:00Z'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('#inc').click(); assert.equal(await page.locator('#readCount').inputValue(),'1');
    assert.match(await page.locator('#editDateStatus').innerText(),/2026-12-02/);
    page.once('dialog',dialog => dialog.accept());
    await page.locator('#saveRecord').click();
    const meta = await page.evaluate(() => JSON.parse(localStorage.getItem('englishRecorderOfflineMetaV1')));
    assert.equal(meta['2026-12-02'].note,'draft'); assert.equal(meta['2026-12-02'].readCount,1); assert.equal(meta['2026-12-03'].note,'next');
    await page.locator('.tab[data-page="history"]').click(); assert.ok(await page.locator('#calendar .day').count() >= 28);
    await page.locator('#more').waitFor({state:'visible'}); await page.locator('#more').click(); await page.waitForFunction(() => document.querySelectorAll('#monthList audio').length === 7); assert.equal(await page.locator('#monthList audio').count(),7); await page.locator('#more').click();
    await page.locator('#prevMonth').click(); assert.match(await page.locator('#monthTitle').innerText(),/2026 年 11 月/);
    await page.locator('#nextMonth').click(); await page.locator('.tab[data-page="data"]').click(); assert.equal(await page.locator('#packMonth').isVisible(),true);
    await page.locator('button[data-skin="b"]:visible').first().click(); assert.equal(await page.locator('html').getAttribute('data-skin'),'b');
    await page.locator('button[data-skin="a"]:visible').first().click(); assert.equal(await page.locator('html').getAttribute('data-skin'),'a');
    const audio = await page.evaluate(async () => {
      const req=indexedDB.open('EnglishRecorderOfflineDB'); const db=await new Promise(resolve=>{req.onsuccess=()=>resolve(req.result)});
      const get=db.transaction('recordingsV2').objectStore('recordingsV2').getAll(); const records=await new Promise(resolve=>{get.onsuccess=()=>resolve(get.result)});
      const hashes=await Promise.all(records.map(async record=>({date:record.date,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await record.blob.arrayBuffer())))}))); db.close(); return hashes;
    });
    assert.equal(audio.length,7);
    for (const entry of audio) { const expected = require('node:crypto').createHash('sha256').update('synthetic-'+entry.date).digest(); assert.deepEqual(entry.hash,[...expected]); }
    await context.close(); console.log('studio controls and midnight draft passed');
  } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error); server.close(); process.exitCode=1; });
