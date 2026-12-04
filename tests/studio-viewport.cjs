const {chromium} = require('E:/WorkBuddy_Workspace/english-studio-v0.2.1/node_modules/playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'evidence', 'studio-ui');
fs.mkdirSync(output, {recursive:true});
const server = http.createServer((req,res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  const file = path.join(root, pathname === '/' ? 'index.html' : pathname);
  if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.html') ? 'text/html' : 'text/plain');
  fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({channel:'msedge', args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  try {
    const results = [];
    for (const [width,height] of [[390,844],[768,1024],[820,1180],[1024,768],[1180,820],[1440,900]]) {
      const context = await browser.newContext({viewport:{width,height}, permissions:['microphone'], serviceWorkers:'block'});
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(String(error)));
      await page.goto('http://127.0.0.1:' + server.address().port + '/index.html');
      for (const theme of ['a','b']) {
        await page.locator('button[data-skin="' + theme + '"]:visible').first().click();
        await page.waitForTimeout(600);
        await page.screenshot({path:path.join(output, width + 'x' + height + '-' + theme + '.png'), fullPage:true});
        const metrics = await page.evaluate(() => ({overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth, startVisible:!!document.querySelector('#start').getClientRects().length}));
        assert.equal(metrics.overflow, 0); assert.ok(metrics.startVisible);
        results.push({width,height,theme,...metrics});
        for (const destination of ['history','data']) {
          await page.locator('.tab[data-page="' + destination + '"]').click();
          await page.waitForTimeout(500);
          await page.screenshot({path:path.join(output, width + 'x' + height + '-' + theme + '-' + destination + '.png'), fullPage:true});
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth-document.documentElement.clientWidth), 0);
        }
        await page.locator('.tab[data-page="today"]').click();
        await page.locator('#start').click();
        await page.waitForFunction(() => document.querySelector('#recordingState').dataset.tone === 'recording');
        await page.locator('#stop').click();
        await page.waitForFunction(() => document.querySelector('#recordingState').dataset.tone === 'saved');
        await page.waitForTimeout(500);
        await page.screenshot({path:path.join(output, width + 'x' + height + '-' + theme + '-saved.png'), fullPage:true});
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth-document.documentElement.clientWidth), 0);
        await page.locator('#backToday').click();
        await page.evaluate(() => { window.originalPut = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function(...args) { if (this.name === 'recordingsV2') throw Error('synthetic failure'); return window.originalPut.apply(this,args); }; });
        await page.locator('#start').click();
        await page.waitForFunction(() => document.querySelector('#recordingState').dataset.tone === 'recording');
        await page.locator('#stop').click();
        await page.locator('#retryAudio').waitFor({state:'visible'});
        await page.waitForTimeout(500);
        await page.screenshot({path:path.join(output, width + 'x' + height + '-' + theme + '-failed.png'), fullPage:true});
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth-document.documentElement.clientWidth), 0);
        await page.evaluate(() => { IDBObjectStore.prototype.put = window.originalPut; });
        await page.locator('#retryAudio').click();
        await page.waitForFunction(() => document.querySelector('#recordingState').dataset.tone === 'saved');
        await page.locator('#backToday').click();
      }
      assert.deepEqual(errors, []); await context.close();
    }
    fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(results,null,2)); console.log(JSON.stringify(results));
  } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error); server.close(); process.exitCode=1; });
