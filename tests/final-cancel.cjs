// Reproduce the cancellation between ZIP's last progress notification and publication.
const { chromium } = require('C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const files = { '/index.html': 'index.html', '/app.js': 'app.js', '/service-worker.js': 'service-worker.js', '/manifest.webmanifest': 'manifest.webmanifest', '/icons/icon.svg': 'icons/icon.svg' };
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (pathname === '/seed') { res.end('seed'); return; }
  const file = files[pathname]; if (!file) { res.writeHead(404); res.end(); return; }
  res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : 'text/html'); fs.createReadStream(path.join(root, file)).pipe(res);
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' }), page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/seed`);
    await page.evaluate(async () => {
      const req = indexedDB.open('EnglishRecorderOfflineDB', 2);
      req.onupgradeneeded = () => req.result.createObjectStore('recordingsV2', { keyPath: 'id' });
      const db = await new Promise(resolve => { req.onsuccess = () => resolve(req.result); });
      const tx = db.transaction('recordingsV2', 'readwrite');
      tx.objectStore('recordingsV2').put({ id: 'synthetic', date: '2026-10-01', filename: 'synthetic.m4a', mime: 'audio/mp4', seconds: 1, blob: new Blob(['synthetic']) });
      await new Promise(resolve => { tx.oncomplete = resolve; }); db.close();
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
    await page.locator('.tab[data-page="data"]').click();await page.locator('#packMonth').fill('2026-10');
    await page.evaluate(() => {
      const OriginalBlob = window.Blob; window.finalCancelTriggered = false;
      window.Blob = class extends OriginalBlob {
        constructor(parts, options) {
          super(parts, options);
          if (options?.type === 'application/zip') queueMicrotask(() => {
            window.finalCancelTriggered = true; document.querySelector('#packCancel').click();
          });
        }
      };
    });
    await page.locator('#packBtn').click();
    await page.waitForFunction(() => window.finalCancelTriggered && !document.querySelector('#packBtn').disabled);
    assert.equal(await page.locator('#packDownload').isVisible(), false);
    assert.equal(await page.locator('#packShare').isEnabled(), false);
    assert.match(await page.locator('#packStatus').innerText(), /已取消/);
    await context.close(); console.log('final cancellation prevents ZIP publication');
  } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
