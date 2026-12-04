const { chromium } = require('E:/WorkBuddy_Workspace/english-studio-v0.2.1/node_modules/playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'evidence', 'visual-closeout');
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  const file = path.join(root, pathname === '/' ? 'index.html' : pathname);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.writeHead(404); response.end(); return;
  }
  response.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.html') ? 'text/html' : 'text/plain');
  fs.createReadStream(file).pipe(response);
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'msedge', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const results = [];
  try {
    for (const [width, height] of [[390,844], [768,1024], [820,1180], [1024,768], [1180,820], [1440,900]]) {
      const context = await browser.newContext({ viewport: { width, height }, permissions: ['microphone'], acceptDownloads: true, serviceWorkers: 'block' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(String(error)));
      await page.addInitScript(() => {
        window.shareCalls = [];
        Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
        Object.defineProperty(navigator, 'share', { value: async ({ files }) => {
          window.shareCalls.push({ name: files[0].name, size: files[0].size, type: files[0].type });
        }, configurable: true });
      });
      await page.goto('http://127.0.0.1:' + server.address().port + '/index.html');
      for (const theme of ['a', 'b']) {
        await page.locator('button[data-skin="' + theme + '"]:visible').first().click();
        await page.waitForTimeout(500);
        assert.equal(await page.locator('html').getAttribute('data-skin'), theme);
        const buttons = await page.locator('button[data-skin]:visible').evaluateAll(nodes => nodes.map(node => {
          const box = node.getBoundingClientRect();
          return { label: node.textContent.trim(), width: box.width, height: box.height, pressed: node.getAttribute('aria-pressed') };
        }));
        assert.equal(buttons.length, 3);
        for (const button of buttons) { assert.ok(button.width >= 44); assert.ok(button.height >= 44); }
        assert.equal(buttons.filter(button => button.pressed === 'true').length, 1);
        const overlap = await page.locator('button[data-skin]:visible').evaluateAll(nodes => {
          const rects = nodes.map(node => node.getBoundingClientRect());
          return rects.some((rect, index) => rects.slice(index + 1).some(other => rect.left < other.right && rect.right > other.left && rect.top < other.bottom && rect.bottom > other.top));
        });
        assert.equal(overlap, false);
        await page.screenshot({ path: path.join(output, width + 'x' + height + '-' + theme + '-today.png'), fullPage: true });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
        const todayClipped = await page.locator('button:visible').evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1).map(node => node.textContent.trim()));
        assert.deepEqual(todayClipped, []);
        await page.locator('.tab[data-page="data"]').click();
        await page.waitForTimeout(500);
        assert.equal(await page.locator('#packShare').innerText(), '系统分享');
        assert.equal(await page.locator('#packCancel').isDisabled(), true);
        const disabledOpacity = await page.locator('#packCancel').evaluate(element => Number(getComputedStyle(element).opacity));
        assert.ok(disabledOpacity > 0.4 && disabledOpacity < 1);
        await page.screenshot({ path: path.join(output, width + 'x' + height + '-' + theme + '-data.png'), fullPage: true });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
        const clipped = await page.locator('button:visible').evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1).map(node => node.textContent.trim()));
        assert.deepEqual(clipped, []);
        results.push({ width, height, theme, buttons, disabledOpacity, overflow: 0, clipped });
        await page.locator('.tab[data-page="today"]').click();
      }
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.locator('button[data-skin="auto"]:visible').first().click();
      assert.equal(await page.locator('html').getAttribute('data-skin'), 'b');
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForFunction(() => document.documentElement.dataset.skin === 'a');
      await page.locator('.tab[data-page="data"]').click();
      await page.locator('#packMonth').fill('2026-10');
      await page.locator('#packBtn').click();
      await page.locator('#packDownload').waitFor({ state: 'visible' });
      if (width === 1180) {
        for (const theme of ['a', 'b']) {
          await page.locator('button[data-skin="' + theme + '"]:visible').first().click();
          await page.waitForTimeout(500);
          await page.screenshot({ path: path.join(output, '1180x820-' + theme + '-backup-ready.png'), fullPage: true });
        }
      }
      await page.locator('#packShare').click();
      assert.match(await page.locator('#packStatus').innerText(), /分享操作已完成/);
      const shares = await page.evaluate(() => window.shareCalls);
      assert.equal(shares.length, 1);
      assert.match(shares[0].name, /\.zip$/);
      assert.ok(shares[0].size > 0);
      const download = page.waitForEvent('download');
      await page.locator('#packDownload').click();
      const file = await download;
      assert.equal(await file.failure(), null);
      assert.match(file.suggestedFilename(), /\.zip$/);
      const header = fs.readFileSync(await file.path()).subarray(0, 4);
      assert.deepEqual([...header], [0x50, 0x4b, 0x03, 0x04]);
      if (width === 1180) {
        await page.locator('.tab[data-page="today"]').click();
        await page.locator('#start').click();
        await page.waitForFunction(() => document.querySelector('#recordingState').dataset.tone === 'recording');
        await page.waitForTimeout(1200);
        await page.locator('#stop').click();
        await page.waitForFunction(() => document.querySelector('#recordingState').dataset.tone === 'saved');
        assert.equal(await page.locator('#downloadAudio').innerText(), '系统分享');
        await page.locator('#downloadAudio').click();
        const audioShares = await page.evaluate(() => window.shareCalls);
        assert.equal(audioShares.length, 2);
        assert.ok(audioShares[1].size > 0);
        assert.match(audioShares[1].type, /^audio\//);
        await page.locator('#backToday').click();
        await page.evaluate(() => {
          window.originalPut = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function(...args) {
            if (this.name === 'recordingsV2') throw Error('synthetic save failure');
            return window.originalPut.apply(this, args);
          };
        });
        await page.locator('#start').click();
        await page.waitForFunction(() => document.querySelector('#recordingState').dataset.tone === 'recording');
        await page.waitForTimeout(1200);
        await page.locator('#stop').click();
        await page.locator('#retryAudio').waitFor({ state: 'visible' });
        assert.equal(await page.locator('#backToday').isDisabled(), true);
        assert.match(await page.locator('#completeSaved').innerText(), /请勿关闭或刷新/);
        assert.equal(await page.locator('#downloadAudio').innerText(), '系统分享');
        for (const theme of ['a', 'b']) {
          await page.locator('button[data-skin="' + theme + '"]:visible').first().click();
          await page.waitForTimeout(500);
          await page.screenshot({ path: path.join(output, '1180x820-' + theme + '-failed.png'), fullPage: true });
        }
        await page.evaluate(() => { IDBObjectStore.prototype.put = window.originalPut; });
        await page.locator('#retryAudio').click();
        await page.waitForFunction(() => document.querySelector('#recordingState').dataset.tone === 'saved');
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
    console.log(JSON.stringify({ viewports: results.length, shareAndDownload: 'passed', results }));
  } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
