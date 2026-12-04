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
    await page.evaluate(k=>localStorage.setItem('englishRecorderOfflineMetaV1',JSON.stringify({[k]:{seconds:900,done:true,audioFilename:'synthetic.m4a',audioFormat:'audio/mp4',note:'old',lessonProgress:'old progress',readCount:2,other:'preserve'}})),key);
    await page.goto(origin+'/index.html'); const save=async()=>{page.once('dialog',d=>d.accept());await page.locator('#saveRecord').click()};
    const meta=()=>page.evaluate(k=>JSON.parse(localStorage.getItem('englishRecorderOfflineMetaV1'))[k],key);
    const mode=process.argv[2]||'all';
    if(mode==='data03'||mode==='all') {await page.locator('#note').fill('new');await page.locator('#lessonProgress').fill('new progress');await page.locator('#readCount').fill('4');await save();let m=await meta();assert.equal(m.note,'new');assert.equal(m.lessonProgress,'new progress');assert.equal(m.readCount,4);}
    if(mode==='data02'||mode==='all') {await save();const m=await meta();assert.equal(m.seconds,900);assert.equal(m.done,true);assert.equal(m.audioFilename,'synthetic.m4a');assert.equal(m.other,'preserve');}
    await ctx.close();console.log(`${mode} passed`);
  }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
