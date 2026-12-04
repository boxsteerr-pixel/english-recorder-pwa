// DATA-01: isolated synthetic browser contexts only. No real sites or user profiles.
const { chromium } = require('C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const assets = { '/index.html': 'index.html', '/app.js': 'app.js', '/manifest.webmanifest': 'manifest.webmanifest', '/service-worker.js': 'service-worker.js', '/icons/icon.svg': 'icons/icon.svg' };
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (pathname === '/seed') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>synthetic seed</title>'); return; }
  const name = assets[pathname === '/' ? '/index.html' : pathname];
  if (!name) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': name.endsWith('.js') ? 'text/javascript' : name.endsWith('.html') ? 'text/html' : 'text/plain', 'cache-control': 'no-store' });
  fs.createReadStream(path.join(root, name)).pipe(res);
});
const scenarios = [
  { id:'A', marker:true, records:['2026-10-01'] },
  { id:'B', records:['2026-10-01'] },
  { id:'C', records:['2026-10-01','2026-11-02','2026-12-03'] },
  { id:'D', records:['2026-10-01'], old:['2026-11-02'] },
  { id:'E', records:['2026-10-01'], old:['2026-10-01'], sameId:true },
  { id:'F', records:[], meta:['2026-10-01'] },
  { id:'G', records:['2026-10-01'], meta:[] },
  { id:'H', records:['2026-10-01'], interrupt:true },
  { id:'I', records:['2026-10-01'], restarts:3 },
  { id:'J', records:['2026-10-01'], priorCopy:true },
  { id:'K', records:['2026-10-01'], old:['2026-10-01'], sameId:true, oldDifferent:true },
  { id:'L', records:[], old:['2026-10-01'], meta:['2026-10-01'], v1:true }
];
async function seed(page, s) {
  await page.evaluate(async s => {
    const req = indexedDB.open('EnglishRecorderOfflineDB', s.v1 ? 1 : 2);
    req.onupgradeneeded = () => { if (!s.v1) req.result.createObjectStore('recordingsV2', { keyPath:'id' }); if (s.old) req.result.createObjectStore('recordings', { keyPath:'date' }); };
    const db = await new Promise((resolve,reject) => { req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error); });
    const make = (date, old=false) => ({ id:s.sameId ? `${date}-${date}_英语15分钟.m4a` : `normal-${date}`, date, filename:`${date}_英语15分钟.m4a`, mime:'audio/mp4', seconds:900, blob:new Blob([`${old && s.oldDifferent ? 'different-old' : 'synthetic'}-${date}`],{type:'audio/mp4'}) });
    const tx = db.transaction([...db.objectStoreNames], 'readwrite');
    for (const date of s.records) tx.objectStore('recordingsV2').put(make(date));
    if (s.priorCopy) tx.objectStore('recordingsV2').put({ ...make(s.records[0]), id:'2026-09-04-legacy-1', date:'2026-09-04', filename:'2026-09-04_英语15分钟.m4a' });
    for (const date of s.old || []) { const rec = make(date,true); if (!s.sameId) delete rec.id; tx.objectStore('recordings').put(rec); }
    await new Promise((resolve,reject) => { tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error); }); db.close();
    const meta = {}; for (const date of s.meta ?? s.records) meta[date]={ done:true,seconds:900,note:`synthetic-${date}` };
    localStorage.setItem('englishRecorderOfflineMetaV1', JSON.stringify(meta));
    if (s.marker) localStorage.setItem('englishRecorderLegacyRepairV1','done');
  },s);
}
async function snapshot(page) {
  return await page.evaluate(async () => {
    const req=indexedDB.open('EnglishRecorderOfflineDB'); const db=await new Promise((r,j)=>{req.onsuccess=()=>r(req.result);req.onerror=()=>j(req.error)});
    const stores={};
    for (const name of db.objectStoreNames) {
      const tx=db.transaction(name,'readonly'), store=tx.objectStore(name), request=store.getAll();
      const rows=await new Promise((r,j)=>{request.onsuccess=()=>r(request.result);request.onerror=()=>j(request.error)});
      stores[name]={keyPath:store.keyPath,rows:await Promise.all(rows.map(async row=>{ const b=row.blob; const digest=b ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer())), x=>x.toString(16).padStart(2,'0')).join('') : null; const {blob,...rest}=row; return {...rest,sha256:digest,blobType:b?.type,blobSize:b?.size}; }))};
    }
    const out={version:db.version,stores,localStorage:Object.fromEntries(Object.entries(localStorage))};db.close();return out;
  });
}
function diff(before,after) {
  const result={};
  for (const name of new Set([...Object.keys(before.stores),...Object.keys(after.stores)])) {
    const a=new Map((before.stores[name]?.rows||[]).map(r=>[r.id ?? r.date,r])),b=new Map((after.stores[name]?.rows||[]).map(r=>[r.id ?? r.date,r]));
    result[name]={added:[...b.keys()].filter(k=>!a.has(k)),deleted:[...a.keys()].filter(k=>!b.has(k)),modified:[...a.keys()].filter(k=>b.has(k)&&JSON.stringify(a.get(k))!==JSON.stringify(b.get(k)))};
  } return result;
}
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  const results=[];
  try {
    for(const s of scenarios){
      const ctx=await browser.newContext({serviceWorkers:'block'}), page=await ctx.newPage(), errors=[];
      page.on('pageerror', e=>errors.push(String(e))); await page.goto(origin+'/seed');await seed(page,s);const before=await snapshot(page);
      if(s.interrupt) await page.addInitScript(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='englishRecorderOfflineMetaV1')throw new Error('synthetic interruption before metadata write');return original.call(this,k,v)}});
      await page.goto(origin+'/index.html'); await page.waitForTimeout(800); const after=await snapshot(page);
      const stages=[{label:s.interrupt?'interrupted':'first-start',snapshot:after,diff:diff(before,after)}];
      if(s.interrupt){await page.close();const resumed=await ctx.newPage();resumed.on('pageerror',e=>errors.push(String(e)));await resumed.goto(origin+'/index.html');await resumed.waitForTimeout(800);const snap=await snapshot(resumed);stages.push({label:'restart',snapshot:snap,diff:diff(before,snap)});}
      for(let i=0;i<(s.restarts||0);i++){await page.reload();await page.waitForTimeout(500);const snap=await snapshot(page);stages.push({label:`restart-${i+1}`,snapshot:snap,diff:diff(before,snap)});}
      results.push({scenario:s.id,setup:s,before,stages,errors}); await ctx.close();
    }
    const byId = Object.fromEntries(results.map(r=>[r.scenario,r]));
    const final = id => byId[id].stages.at(-1).snapshot;
    assert.equal(final('A').stores.recordingsV2.rows.length,1);
    assert.equal(final('B').stores.recordingsV2.rows.length,2);
    assert.equal(final('C').stores.recordingsV2.rows.length,6);
    assert.equal(final('D').stores.recordingsV2.rows.length,4);
    assert.equal(final('E').stores.recordingsV2.rows.length,2);
    assert.equal(final('F').stores.recordingsV2.rows.length,0);
    assert.equal(final('G').stores.recordingsV2.rows.length,2);
    assert.equal(byId.H.stages[0].snapshot.localStorage.englishRecorderLegacyRepairV1,undefined);
    assert.equal(final('H').localStorage.englishRecorderLegacyRepairV1,'done');
    assert.equal(byId.I.stages.length,4);
    assert.equal(final('J').stores.recordingsV2.rows.length,2);
    const key='2026-10-01-2026-10-01_英语15分钟.m4a';
    assert.notEqual(byId.K.before.stores.recordingsV2.rows.find(r=>r.id===key).sha256, final('K').stores.recordingsV2.rows.find(r=>r.id===key).sha256);
    assert.equal(byId.L.before.version,1); assert.equal(final('L').version,2);
    const evidence={origin, browser:browser.version(), headless:true, isolatedContexts:true, serviceWorkers:'blocked', appCommit:'5fcf03411bc073aecb78c2ce5d3bde005062f417', results};
    fs.mkdirSync(path.join(root,'evidence'),{recursive:true});fs.writeFileSync(path.join(root,'evidence','data01-browser.json'),JSON.stringify(evidence,null,2));
    console.log(JSON.stringify(results.map(x=>({scenario:x.scenario,stages:x.stages.map(z=>({label:z.label,diff:z.diff})),errors:x.errors}))));
  } finally {await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
