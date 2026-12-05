export function lessonForDate(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weekday = monday.getDay();
  monday.setDate(monday.getDate() + (weekday === 0 ? -6 : 1 - weekday));
  monday.setHours(0, 0, 0, 0);
  const anchor = new Date(2026, 7, 31);
  const number = 79 + Math.floor((monday - anchor) / 604800000);
  const end = new Date(monday);
  end.setDate(end.getDate() + 6);
  return { number, start: monday, end };
}

export function phaseForSeconds(seconds) {
  if (seconds >= 900) return { kind: 'complete', label: '15分钟完成，可以结束录音。' };
  if (seconds >= 600) return { kind: 'newConcept', label: '新概念英语第二册 · 5分钟' };
  return { kind: 'classroom', label: '课内英语 · 10分钟' };
}

export function createRecordingSession(date, lessonNumber) {
  return { date: localDate(date), lessonNumber, seconds: 0 };
}

export function sealRecordingSession(session, seconds) {
  return { ...session, seconds: Math.max(0, Math.floor(seconds)) };
}

export function recordingFilename(date, mime) {
  return `${date}_英语15分钟.${extensionFor(mime)}`;
}

export function dateContext(date) {
  return { key: localDate(date), month: localMonth(date) };
}

export function needsLegacyRepair(record) {
  return record?.date !== '2026-09-04' || !Number(record?.seconds);
}

export function finishRecordingSession(elapsed) {
  return { savedSeconds: elapsed, nextElapsed: 0 };
}

export function recordingStatus(state) {
  return ({
    idle: { text: '准备开始', tone: 'idle' },
    recording: { text: '正在录音', tone: 'recording' },
    paused: { text: '录音已暂停', tone: 'paused' },
    saving: { text: '正在保存录音', tone: 'saving' },
    saved: { text: '已保存，可重新录制', tone: 'saved' }
  })[state] || { text: '准备开始', tone: 'idle' };
}

export function csvCell(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

export class WakeLockController {
  constructor(navigatorLike) {
    this.wakeLock = navigatorLike?.wakeLock;
    this.sentinel = null;
  }

  async acquire() {
    if (this.sentinel) return true;
    if (!this.wakeLock?.request) return false;
    try {
      this.sentinel = await this.wakeLock.request('screen');
      this.sentinel.addEventListener?.('release', () => { this.sentinel = null; });
      return true;
    } catch {
      this.sentinel = null;
      return false;
    }
  }

  async release() {
    if (!this.sentinel) return false;
    const sentinel = this.sentinel;
    this.sentinel = null;
    await sentinel.release();
    return true;
  }
}

const DB_NAME = 'EnglishRecorderOfflineDB';
const STORE_NAME = 'recordingsV2';
const LEGACY_STORE_NAME = 'recordings';
const META_KEY = 'englishRecorderOfflineMetaV1';
const REPLACEMENT_KIND = 'recording-replacement-v1';
const CLEANUP_KIND = 'recording-cleanup-v1';
const validDateKey = value => { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const [year, month, day] = value.split('-').map(Number), date = new Date(year, month - 1, day); return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day; };
const isCleanupMarker = row => row?.kind === CLEANUP_KIND && validDateKey(row.cleanedDate) && row.id === `__cleanup__${row.cleanedDate}` && !Object.prototype.hasOwnProperty.call(row, 'date');
const secondsPerDay = 900;
const pad = (value) => String(value).padStart(2, '0');
const localDate = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const localMonth = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
const formatTime = (seconds) => `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;

async function database() {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return db;
}


async function saveAudio(record) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('录音事务失败'));
    transaction.onabort = () => reject(transaction.error || new Error('录音事务已中止'));
    transaction.objectStore(STORE_NAME).put({ ...record, id: record.id || `${record.date}-${record.filename || 'audio'}` });
  });
}

// Recovery entries have no recording date and never enter history or backup lists.
async function replacementEntries() {
  const db = await database();
  return new Promise((resolve, reject) => {
    const entries = [], request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).openCursor();
    request.onsuccess = () => { const cursor = request.result; if (!cursor) return resolve(entries); if (cursor.value.kind === REPLACEMENT_KIND) entries.push(cursor.value); cursor.continue(); };
    request.onerror = () => reject(request.error);
  });
}

async function readStoredAudio(id) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function cleanupDates() {
  const db = await database();
  if (!db.objectStoreNames.contains(STORE_NAME)) return new Set();
  return new Promise((resolve, reject) => {
    const dates = new Set(), request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).openCursor();
    request.onsuccess = () => { const cursor = request.result; if (!cursor) return resolve(dates); if (isCleanupMarker(cursor.value)) dates.add(cursor.value.cleanedDate); cursor.continue(); };
    request.onerror = () => reject(request.error);
  });
}

async function replacementTransaction(action) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('恢复事务失败'));
    transaction.onabort = () => reject(transaction.error || new Error('恢复事务已中止'));
    try { action(transaction.objectStore(STORE_NAME)); }
    catch (error) { transaction.abort(); reject(error); }
  });
}

async function monthlyAudio(month) {
  const db = await database();
  const stores = [LEGACY_STORE_NAME, STORE_NAME].filter(name => db.objectStoreNames.contains(name));
  const batches = await Promise.all(stores.map(storeName => new Promise((resolve, reject) => {
    const result = [];
    const request = db.transaction(storeName, 'readonly').objectStore(storeName).openCursor();
    request.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        if (cursor.value.kind !== REPLACEMENT_KIND && !isCleanupMarker(cursor.value) && (month === '' || (typeof cursor.value.date === 'string' && cursor.value.date.startsWith(month)))) result.push({ ...cursor.value, sourceStore: storeName, sourceKey: cursor.primaryKey });
        cursor.continue();
      } else resolve(result);
    };
    request.onerror = () => reject(request.error);
  })));
  return batches.flat().sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')) || a.sourceStore.localeCompare(b.sourceStore) || String(a.sourceKey).localeCompare(String(b.sourceKey)));
}

function audioFingerprint(record) {
  return JSON.stringify([record.sourceStore, record.sourceKey, record.date, record.filename ?? null, record.mime ?? null, record.blob?.size ?? null]);
}

async function deleteMonthAudio(month, expected, expectedRaw, guard) {
  const db = await database();
  if (!db.objectStoreNames.contains(STORE_NAME)) throw new Error('缺少现有录音存储，无法安全记录清理状态');
  const stores = [LEGACY_STORE_NAME, STORE_NAME].filter(name => db.objectStoreNames.contains(name));
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite'), actual = [];
    let pending = stores.length, failure = '';
    const abort = message => { failure = message; try { tx.abort(); } catch {} };
    tx.oncomplete = () => resolve({ count: actual.length, bytes: actual.reduce((sum, item) => sum + item.blob.size, 0) });
    tx.onerror = () => reject(tx.error || new Error(failure || '清理事务失败'));
    tx.onabort = () => reject(new Error(failure || tx.error?.message || '清理事务已中止'));
    const finishScan = () => {
      if (--pending) return;
      if (!guard() || localStorage.getItem(META_KEY) !== expectedRaw) return abort('写入权限或学习记录已变化，请重新检查');
      if (JSON.stringify(actual.map(audioFingerprint).sort()) !== JSON.stringify(expected.map(audioFingerprint).sort())) return abort('目标月份录音已变化，请重新确认');
      const v2 = tx.objectStore(STORE_NAME), dates = [...new Set(actual.map(item => item.date))];
      let remaining = dates.length;
      const remove = () => {
        if (!guard() || localStorage.getItem(META_KEY) !== expectedRaw) return abort('写入权限或学习记录已变化，请重新检查');
        for (const item of actual) tx.objectStore(item.sourceStore).delete(item.sourceKey);
        for (const date of dates) v2.put({ id:`__cleanup__${date}`, kind:CLEANUP_KIND, cleanedDate:date });
      };
      if (!remaining) return abort('该月份没有可清理录音');
      for (const date of dates) {
        const request = v2.get(`__cleanup__${date}`);
        request.onsuccess = () => { if (request.result && !isCleanupMarker(request.result)) return abort('清理标识与现有录音键冲突'); if (!--remaining) remove(); };
      }
    };
    for (const name of stores) {
      const request = tx.objectStore(name).openCursor();
      request.onsuccess = () => { const cursor = request.result; if (!cursor) return finishScan(); const row = cursor.value; if (name === STORE_NAME && row.kind === REPLACEMENT_KIND) return abort('发现待恢复录音，请先处理后再清理'); if (!isCleanupMarker(row) && typeof row.date === 'string' && row.date.startsWith(month)) actual.push({ ...row, sourceStore:name, sourceKey:cursor.primaryKey }); cursor.continue(); };
    }
  });
}


function preferredMime() {
  for (const mime of ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']) {
    if (window.MediaRecorder?.isTypeSupported?.(mime)) return mime;
  }
  return '';
}

function extensionFor(mime) {
  return mime.includes('mp4') || mime.includes('aac') ? 'm4a' : 'webm';
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function shareFile(file, navigatorLike, downloadFallback) {
  if (navigatorLike?.share) {
    try {
      await navigatorLike.share({ files: [file], title: file.name });
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
    }
  }
  downloadFallback();
  return 'downloaded';
}

function csvFor(month, meta) {
  const header = ['日期', '是否完成', '录音时长(秒)', '录音文件名', '录音格式', '课次', '朗读进度', '朗读次数', '备注'];
  const records = Object.keys(meta).filter((key) => key.startsWith(month)).sort().map((key) => {
    const record = meta[key];
    return [key, record.done ? '是' : '否', record.seconds || 0, record.audioFilename || '', record.audioFormat || '', record.lessonNumber || '', record.lessonProgress || '', record.readCount || '', record.note || ''];
  });
  return '\ufeff' + [header, ...records].map((row) => row.map(csvCell).join(',')).join('\n');
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) { let value = i; for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? 0xedb88320 ^ (value >>> 1) : value >>> 1; table[i] = value >>> 0; }
  return table;
})();
const u16 = (n) => new Uint8Array([n & 255, (n >>> 8) & 255]);
const u32 = (n) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
const shaK = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
export async function sha256Blob(blob, {signal, onProgress = () => {}} = {}) {
  const h = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]), w = new Uint32Array(64);
  const rotr = (n,b) => (n >>> b) | (n << (32-b));
  const block = (bytes, offset) => {
    for(let i=0;i<16;i++) {const p=offset+i*4;w[i]=((bytes[p]<<24)|(bytes[p+1]<<16)|(bytes[p+2]<<8)|bytes[p+3])>>>0;}
    for(let i=16;i<64;i++){const x=w[i-15],y=w[i-2];w[i]=(w[i-16]+(rotr(x,7)^rotr(x,18)^(x>>>3))+w[i-7]+(rotr(y,17)^rotr(y,19)^(y>>>10)))>>>0;}
    let [a,b,c,d,e,f,g,hh]=h;
    for(let i=0;i<64;i++){const t1=(hh+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^(~e&g))+shaK[i]+w[i])>>>0,t2=((rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c)))>>>0;hh=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
    for(const [i,v] of [a,b,c,d,e,f,g,hh].entries())h[i]=(h[i]+v)>>>0;
  };
  const check = () => {if(signal?.aborted)throw new DOMException('已取消','AbortError')};
  let pos=0; const chunk=1024*1024; check();
  while(pos<blob.size){check();const bytes=new Uint8Array(await blob.slice(pos,pos+chunk).arrayBuffer());check();const full=bytes.length-(bytes.length%64);for(let i=0;i<full;i+=64)block(bytes,i);pos+=full;
    if(full!==bytes.length)break;onProgress(pos);await new Promise(resolve=>setTimeout(resolve,0));}
  check();const tail=new Uint8Array(await blob.slice(pos).arrayBuffer());check();const padding=new Uint8Array(tail.length+1+((55-tail.length%64+64)%64)+8);padding.set(tail);padding[tail.length]=128;const view=new DataView(padding.buffer),bits=blob.size*8;view.setUint32(padding.length-8,Math.floor(bits/0x100000000),false);view.setUint32(padding.length-4,bits>>>0,false);for(let i=0;i<padding.length;i+=64)block(padding,i);onProgress(blob.size);check();return Array.from(h,v=>v.toString(16).padStart(8,'0')).join('');
}
const join = (parts) => { const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0)); let offset = 0; for (const part of parts) { out.set(part, offset); offset += part.length; } return out; };
function dosTime(date = new Date()) { return { time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2), date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate() }; }
export async function zip(files, { onProgress = () => {}, signal } = {}) {
  const encoder = new TextEncoder(), locals = [], central = []; let offset = 0, processed = 0;
  const total = files.reduce((sum, file) => sum + file.blob.size, 0);
  if (new Set(files.map(file => file.name)).size !== files.length) throw new Error('存在重名文件，无法安全打包');
  if (files.length > 65535 || total > 0xffffffff) throw new Error('文件过大，请选择分段备份');
  for (const file of files) {
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    const name = encoder.encode(file.name), size = file.blob.size, time = dosTime();
    if (name.length > 65535 || offset + size + name.length + 30 > 0xffffffff) throw new Error('文件过大，请选择分段备份');
    let crc = 0xffffffff;
    for (let position = 0; position < size; position += 1024 * 1024) {
      if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
      const bytes = new Uint8Array(await file.blob.slice(position, position + 1024 * 1024).arrayBuffer());
      for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
      processed += bytes.length; onProgress({ processed, total });
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    const checksum = (crc ^ 0xffffffff) >>> 0;
    const local = join([u32(0x04034b50), u16(20), u16(0x800), u16(0), u16(time.time), u16(time.date), u32(checksum), u32(size), u32(size), u16(name.length), u16(0), name]);
    locals.push(local, file.blob);
    central.push(join([u32(0x02014b50), u16(20), u16(20), u16(0x800), u16(0), u16(time.time), u16(time.date), u32(checksum), u32(size), u32(size), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name]));
    offset += local.length + size;
  }
  if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
  const centralData = join(central);
  if (offset + centralData.length > 0xffffffff) throw new Error('文件过大，请选择分段备份');
  onProgress({ processed, total });
  return new Blob([...locals, centralData, join([u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(centralData.length), u32(offset), u16(0)])], { type: 'application/zip' });
}

export async function shareBackup(file, navigatorLike) {
  try {
    if (!navigatorLike?.share || !navigatorLike?.canShare?.({ files: [file] })) return 'unsupported';
    await navigatorLike.share({ files: [file], title: file.name });
    return 'shared';
  } catch (error) { return error?.name === 'AbortError' ? 'cancelled' : 'failed'; }
}

function init() {
  const $ = (id) => document.getElementById(id);
  const elements = ['todayText', 'outsideTask', 'lessonNum', 'weekRange', 'timer', 'bar', 'phase', 'status', 'recordingState', 'start', 'pause', 'stop', 'player', 'saveBox', 'audioSaveStatus', 'retryAudio', 'fileInfo', 'downloadAudio', 'lessonProgress', 'readCount', 'note', 'editDateStatus', 'saveRecord', 'calendar', 'monthList', 'packMonth', 'packWeek', 'packBtn', 'packCancel', 'packShare', 'packDownload', 'packStatus', 'exportCsv', 'secureWarn'].reduce((all, id) => ({ ...all, [id]: $(id) }), {});
  let meta = {};
  let metadataFault = false;
  let hasWriteSession = false, sessionRequestPending = false;
  const parseMeta = raw => {
    if (raw === null) return {};
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.values(value).some(record => !record || typeof record !== 'object' || Array.isArray(record))) {
      throw new Error('学习记录数据格式异常');
    }
    return value;
  };
  try { meta = parseMeta(localStorage.getItem(META_KEY)); }
  catch { metadataFault = true; }
  let recorder, stream, chunks = [], elapsed = 0, startedAt = 0, tick, paused = false, audioUrl, latestRecording, activeSession, sealedSession;
  let editDate = dateContext(new Date()).key, editDirty = false;
  const dirtyFields = new Set();
  let savingRecord = false;
  const readLatestMeta = () => {
    return parseMeta(localStorage.getItem(META_KEY));
  };
  const updateMeta = async (date, patch) => {
    if (!hasWriteSession) throw new Error('当前页面没有写入权限');
    if (metadataFault) throw new Error('学习记录异常，已暂停写入；请导出原始数据');
    if (!navigator.locks?.request) throw new Error('浏览器不支持安全并发保存，请使用支持 Web Locks 的浏览器');
    return navigator.locks.request('english-recorder-meta-v1', { mode: 'exclusive' }, () => {
      if (!hasWriteSession) throw new Error('当前页面没有写入权限');
      const latest = readLatestMeta();
      if (Object.prototype.hasOwnProperty.call(latest, date) && (!latest[date] || typeof latest[date] !== 'object' || Array.isArray(latest[date]))) throw new Error('该日期的学习记录格式异常');
      const next = { ...latest, [date]: { ...(latest[date] || {}), ...patch } };
      localStorage.setItem(META_KEY, JSON.stringify(next));
      meta = next;
      return next;
    });
  };
  const ui = Object.fromEntries(['stText','tMin','tSec','timeText','live','ringBox','b1','b2','g1','g2','g3','c1','c2','goalLine','progTxt','banner','doneDate','completeTitle','completeDetail','completeTime','closingLine','resGoal','goalTitle','goalDesc','resSave','completeSaved','mTask','mStreak','backToday','downloadAudio','streakCount'].map(id => [id, $(id)]));
  let uiState = 'idle', completedSeconds = 0;
  const showMetadataFault = () => {
    metadataFault = true;
    $('metadataWarn').hidden = false;
    $('metadataExport').hidden = false;
    elements.start.disabled = true;
    elements.saveRecord.disabled = true;
    elements.exportCsv.disabled = true;
    for (const field of [elements.note, elements.lessonProgress, elements.readCount, $('inc'), $('dec')]) field.disabled = true;
    $('metadataStatus').textContent = '学习记录异常，原始数据尚未被修改。已暂停学习记录保存和新录音；可导出原值并备份历史录音。';
  };
  $('metadataExport').addEventListener('click', () => {
    const raw = localStorage.getItem(META_KEY);
    if (raw === null) { $('metadataStatus').textContent = '当前没有可导出的学习记录原值。'; return; }
    download(new Blob([raw], { type: 'text/plain;charset=utf-8' }), '学习记录原值.txt');
  });
  if (metadataFault) showMetadataFault();
  const recovery = document.createElement('div'); recovery.className = 'audio-recovery'; recovery.hidden = true; $('stage').append(recovery);
  const recoveryNodes = [elements.saveBox, elements.player, elements.retryAudio, elements.downloadAudio];
  const recoverySlots = recoveryNodes.map(node => { const marker = document.createComment('audio recovery slot'); node.before(marker); return marker; });
  const showRecovery = () => { for (const node of recoveryNodes) recovery.append(node); recovery.hidden = false; };
  const restoreRecovery = () => { recoveryNodes.forEach((node, index) => recoverySlots[index].after(node)); recovery.hidden = true; };
  let historyDate = new Date(new Date().getFullYear(), new Date().getMonth(), 1), showAllHistory = false, historyAudioUrls = [], calendarVersion = 0;
  const go = page => {
    if (page !== 'completion' && uiState === 'saving') return;
    document.querySelectorAll('main > section').forEach(section => { section.hidden = section.id !== page; });
    document.querySelectorAll('.tab').forEach(tab => { if (tab.dataset.page === page) tab.setAttribute('aria-current','page'); else tab.removeAttribute('aria-current'); });
    if (page === 'data') renderStorage();
    window.scrollTo(0, 0);
  };
  document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => go(tab.dataset.page)));
  $('goHistory').addEventListener('click', () => go('history'));
  ui.backToday.addEventListener('click', () => go('today'));
  $('prevMonth').addEventListener('click', () => { historyDate.setMonth(historyDate.getMonth() - 1); showAllHistory = false; renderCalendar(); renderMonthList(); });
  $('nextMonth').addEventListener('click', () => { historyDate.setMonth(historyDate.getMonth() + 1); showAllHistory = false; renderCalendar(); renderMonthList(); });
  $('more').addEventListener('click', () => { showAllHistory = !showAllHistory; renderMonthList(); });
  let theme = 'auto';
  const darkPreference = matchMedia('(prefers-color-scheme: dark)');
  const applyTheme = () => {
    const skin = theme === 'auto' ? (darkPreference.matches ? 'b' : 'a') : theme;
    document.documentElement.dataset.skin = skin;
    $('themeColor').content = skin === 'b' ? '#15121b' : '#f4ede3';
    document.querySelectorAll('button[data-skin]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.skin === theme)));
  };
  document.querySelectorAll('button[data-skin]').forEach(button => button.addEventListener('click', () => { theme = button.dataset.skin; applyTheme(); }));
  darkPreference.addEventListener?.('change', applyTheme);
  applyTheme();
  const setResultIcon = (element, kind) => {
    const paths = { ok:'M5.4 12.6l4.2 4.2 9-9.4', no:'M12 7.6v5.6 M12 16.9v.4', err:'M7.4 7.4l9.2 9.2 M16.6 7.4l-9.2 9.2', wait:'M12 7.6V12l3 1.8' };
    element.querySelector('.ic').innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[kind]}"/></svg>`;
  };
  for (const [id, delta] of [['dec', -1], ['inc', 1]]) $(id).addEventListener('click', () => {
    if (!hasWriteSession || elements.readCount.disabled || elements.readCount.readOnly) return;
    refreshToday(true);
    if (editDate !== dateContext(new Date()).key) { elements.editDateStatus.textContent = `编辑日期：${editDate}。请先保存当前草稿，再修改今天的次数。`; return; }
    elements.readCount.value = String(Math.max(1, (Number(elements.readCount.value) || (delta > 0 ? 0 : 2)) + delta));
    elements.readCount.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const screenWakeLock = new WakeLockController(navigator);
  const current = () => ({ now: new Date(), context: dateContext(new Date()) });
  const refreshToday = (preserveInputs = false) => {
    const { now, context } = current(), lesson = lessonForDate(now);
    if (context.key !== editDate && !editDirty && !activeSession && !sealedSession) { editDate = context.key; preserveInputs = false; }
    const record = metadataFault ? undefined : meta[editDate];
    elements.todayText.textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 · 课内10分钟 + Lesson ${lesson.number} 5分钟`;
    elements.outsideTask.textContent = `新概念英语第二册 · Lesson ${lesson.number}`;
    elements.lessonNum.textContent = `Lesson ${lesson.number}`;
    elements.weekRange.textContent = `${localDate(lesson.start)} ～ ${localDate(lesson.end)}`;
    if (!preserveInputs) {
      elements.lessonProgress.value = record?.lessonProgress || '';
      elements.readCount.value = record?.readCount || '';
      elements.note.value = record?.note || '';
    }
    if (record?.done) elements.status.textContent = '今日已完成';
    elements.saveRecord.textContent = `保存 ${editDate} 的记录`;
    if (metadataFault) { elements.editDateStatus.textContent = '学习记录异常，保存已暂停。'; return { context, lesson }; }
    elements.editDateStatus.textContent = editDate === context.key ? `编辑日期：${editDate}` : `编辑日期：${editDate}；今天：${context.key}。输入仍属于编辑日期。`;
    return { context, lesson };
  };
  elements.packMonth.value = dateContext(new Date()).month;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { elements.secureWarn.classList.remove('hidden'); elements.start.disabled = true; }
  refreshToday();
  const updateTimer = () => {
    const phase = phaseForSeconds(elapsed), [minutes, seconds] = formatTime(elapsed).split(':');
    ui.tMin.textContent = minutes; ui.tSec.textContent = seconds;
    ui.timeText.textContent = `已录音 ${minutes} 分 ${seconds} 秒`;
    elements.bar.style.width = `${Math.min(100, elapsed / secondsPerDay * 100)}%`; elements.phase.textContent = phase.label;
    ui.progTxt.textContent = `${formatTime(elapsed)} / 15:00`;
    ui.goalLine.textContent = elapsed >= 900 ? `已超出 ${formatTime(elapsed - 900)}` : `还差 ${formatTime(900 - elapsed)}`;
    ui.ringBox.dataset.met = String(elapsed >= 900);
    const circumference = 2 * Math.PI * 130, gap = 14, first = circumference * 2 / 3 - gap, second = circumference / 3 - gap;
    for (const [base, progress, length, offset, fraction] of [[ui.b1,ui.g1,first,gap/2,Math.min(elapsed/600,1)],[ui.b2,ui.g2,second,-(circumference*2/3+gap/2),Math.max(0,Math.min((elapsed-600)/300,1))]]) {
      base.style.strokeDasharray = `${length} ${circumference}`; base.style.strokeDashoffset = offset;
      progress.style.strokeDasharray = `${Math.max(.01,length*fraction)} ${circumference}`; progress.style.strokeDashoffset = offset; progress.style.opacity = fraction ? '1' : '0';
    }
    ui.g3.style.strokeDasharray = `${Math.max(.01,Math.min(Math.max(elapsed-900,0)/300,1)*2*Math.PI*141)} ${2*Math.PI*141}`;
    for (const [element, active, done] of [[ui.c1,elapsed>0,elapsed>=600],[ui.c2,elapsed>=600,elapsed>=900]]) { element.textContent = done ? '完成' : active ? '进行中' : '待开始'; element.className = `chip${done?' ok':active?' on':''}`; }
  };
  const setRecordingState = (state) => {
    const next = recordingStatus(state); uiState = state; ui.stText.textContent = next.text; elements.recordingState.dataset.tone = next.tone; elements.recordingState.dataset.s = state === 'recording' ? 'running' : state; elements.status.textContent = next.text;
    ui.live.textContent = next.text;
    if (state === 'saving') { ui.completeTitle.textContent = '正在保存录音'; setResultIcon(ui.resGoal, completedSeconds >= 900 ? 'ok' : 'no'); setResultIcon(ui.resSave, 'wait'); elements.audioSaveStatus.textContent = '正在保存录音'; }
    ui.ringBox.dataset.live = state === 'recording' ? 'running' : state;
    document.querySelector('.record-start-row').hidden = state === 'recording' || state === 'paused' || state === 'saving';
    document.querySelector('.record-action-row').hidden = state !== 'recording' && state !== 'paused';
    ui.banner.textContent = state === 'recording' ? '正在录音。' : state === 'paused' ? '录音已暂停。' : '按下开始，从课内英语读起。';
  };
  const saveMeta = async (date, lessonNumber, done, seconds = elapsed, audio = {}) => { await updateMeta(date, { ...audio, done: Boolean(done), seconds, lessonNumber }); elements.status.textContent = done ? '今日已完成' : '已保存'; renderCalendar(); renderMonthList(); };
  const renderCalendar = async () => {
    const year = historyDate.getFullYear(), month = historyDate.getMonth(), today = localDate(new Date());
    const version = ++calendarVersion, monthKey = localMonth(historyDate);
    $('monthTitle').textContent = `${year} 年 ${month + 1} 月`;
    $('nextMonth').disabled = localMonth(historyDate) >= localMonth(new Date());
    let recordedDates, audioReadFailed = false;
    try { const [audio, cleaned] = await Promise.all([monthlyAudio(monthKey), cleanupDates()]); recordedDates = new Set([...audio.map(record => record.date), ...cleaned]); }
    catch { recordedDates = new Set(); audioReadFailed = true; }
    if (version !== calendarVersion || monthKey !== localMonth(historyDate)) return;
    elements.calendar.innerHTML = '';
    for (const label of '日一二三四五六') { const heading = document.createElement('div'); heading.className = 'h'; heading.textContent = label; elements.calendar.append(heading); }
    for (let blank = 0; blank < new Date(year, month, 1).getDay(); blank += 1) elements.calendar.append(document.createElement('div'));
    for (let day = 1; day <= new Date(year, month + 1, 0).getDate(); day += 1) {
      const key = `${year}-${pad(month + 1)}-${pad(day)}`, cell = document.createElement('div');
      const recorded = recordedDates.has(key), complete = !metadataFault && recorded && meta[key]?.done && Number(meta[key]?.seconds) >= secondsPerDay;
      const state = metadataFault || audioReadFailed ? '学习状态未知' : complete ? '已达标' : recorded ? '已录未达标' : '未打卡';
      cell.className = `c day${complete ? ' ok done' : !metadataFault && recorded ? ' no' : ''}${key === today ? ' td' : ''}`;
      cell.textContent = day; cell.setAttribute('aria-label', `${key} ${state}${key === today ? ' 今天' : ''}`); elements.calendar.append(cell);
    }
  };
  async function renderMonthList() {
    const month = localMonth(historyDate), [audio, cleaned] = await Promise.all([monthlyAudio(month), cleanupDates()]);
    if (month !== localMonth(historyDate)) return;
    const keys = [...new Set([...(metadataFault ? [] : Object.keys(meta).filter(key => key.startsWith(month))), ...audio.map(record => record.date), ...[...cleaned].filter(key => key.startsWith(month))])].sort().reverse();
    $('listSum').textContent = `${audio.length} 条录音`;
    $('more').hidden = keys.length <= 6; $('more').textContent = showAllHistory ? '收起' : '显示全部';
    historyAudioUrls.forEach(url => URL.revokeObjectURL(url)); historyAudioUrls = [];
    elements.monthList.replaceChildren();
    for (const key of (showAllHistory ? keys : keys.slice(0, 6))) {
      const row = document.createElement('div'), record = meta[key] || {}, files = audio.filter(file => file.date === key);
      row.className = 'list-row';
      const label = document.createElement('div'); label.textContent = metadataFault ? `${key} · 学习记录异常，状态未知` : `${key} · ${record.done ? '已达标' : '未达标'} · ${formatTime(Number(record.seconds || 0))}`; row.append(label);
      if (!files.length && cleaned.has(key)) { const state = document.createElement('span'); state.className = 'audio-duration'; state.textContent = '音频已清理'; row.append(state); }
      else if (!files.length && (record.audioFilename || Number(record.seconds) > 0)) { const state = document.createElement('span'); state.className = 'audio-duration'; state.textContent = '音频缺失'; row.append(state); }
      for (const file of files) {
        const duration = Number(file.seconds ?? record.seconds);
        if (Number.isFinite(duration) && (metadataFault || files.length > 1 || duration !== Number(record.seconds || 0))) { const time = document.createElement('span'); time.className = 'audio-duration'; time.textContent = `录音时长 ${formatTime(duration)}`; row.append(time); }
        const player = document.createElement('audio'); player.controls = true; player.preload = 'none'; const url = URL.createObjectURL(file.blob); historyAudioUrls.push(url); player.src = url; player.setAttribute('aria-label', `${key} ${file.filename || '录音'}`); row.append(player);
      }
      elements.monthList.append(row);
    }
    if (!keys.length) elements.monthList.textContent = metadataFault ? '本月暂无录音；学习记录状态未知。' : '本月暂无记录。';
    if (metadataFault) {
      $('monthRate').textContent = '学习记录异常，完成率未知。';
      $('stats').textContent = '学习记录异常，统计暂不可用。';
      $('milestones').replaceChildren();
      ui.streakCount.textContent = '—'; ui.mStreak.textContent = '—';
      return;
    }
    const months = [...new Set(Object.keys(meta).filter(key => /^\d{4}-\d{2}-\d{2}$/.test(key)).map(key => key.slice(0,7)))];
    const recordings = (await Promise.all(months.map(monthKey => monthlyAudio(monthKey)))).flat();
    const recordedDates = new Set([...recordings.map(record => record.date), ...cleaned]);
    const eligible = new Set(Object.keys(meta).filter(key => meta[key]?.done && Number(meta[key]?.seconds) >= 900 && recordedDates.has(key)));
    const elapsedDays = month === localMonth(new Date()) ? new Date().getDate() : new Date(historyDate.getFullYear(), historyDate.getMonth() + 1, 0).getDate();
    const completedDays = [...eligible].filter(key => key.startsWith(month)).length;
    $('monthRate').textContent = `完成率 ${Math.round(completedDays / elapsedDays * 100)}% · ${completedDays} / ${elapsedDays} 天`;
    const cursor = new Date(); cursor.setHours(0,0,0,0); if (!eligible.has(localDate(cursor))) cursor.setDate(cursor.getDate()-1);
    let streak = 0; while (eligible.has(localDate(cursor))) { streak++; cursor.setDate(cursor.getDate()-1); }
    ui.streakCount.textContent = streak; ui.mStreak.textContent = `${streak} 天`;
    const totalSeconds = Object.keys(meta).reduce((sum,key) => sum + (recordedDates.has(key) ? Number(meta[key]?.seconds || 0) : 0), 0);
    $('stats').innerHTML = `<div><b>${streak}</b><span>连续天数</span></div><div><b>${eligible.size}</b><span>累计达标天数</span></div><div><b>${Math.floor(totalSeconds/3600)}h${pad(Math.floor(totalSeconds%3600/60))}m</b><span>累计时长</span></div>`;
    $('milestones').innerHTML = [7,30,100,365].map(days => `<div class="m${eligible.size >= days ? ' earned' : ''}"><i>${days}</i>${eligible.size >= days ? '已达成' : `累计 ${days} 天`}</div>`).join('');
  }
  let pendingAudio, savingAudio = false, startBusy = false, recoveryScanning = true, offeringReplacement = false, recoveryActionBusy = false, storageBusy = false;
  let replacementRecords = [], replacementOriginals = [];
  const replacementBox = document.createElement('div');
  replacementBox.className = 'replacement-warning'; replacementBox.hidden = true;
  replacementBox.setAttribute('role', 'alert'); $('sessionWarn').after(replacementBox);
  const replacementFields = ['done', 'seconds', 'lessonNumber', 'audioFilename', 'audioFormat'];
  const recoveryBlocked = () => recoveryScanning || replacementRecords.length > 0;
  const promptReplacement = (title, build, choices) => new Promise(resolve => {
    const dialog = $('replacementDialog'), content = $('replacementContent'), actions = $('replacementActions');
    $('replacementTitle').textContent = title; content.replaceChildren(); actions.replaceChildren();
    const urls = []; build(content, urls);
    let selected = false;
    const finish = value => { if (selected) return; selected = true; dialog.close(); urls.forEach(URL.revokeObjectURL); resolve(value); };
    choices.forEach(([label, value], index) => { const button = document.createElement('button'); button.textContent = label; button.className = index ? 'sec' : 'go'; button.addEventListener('click', () => finish(value)); actions.append(button); });
    dialog.oncancel = event => { event.preventDefault(); finish(false); };
    dialog.showModal(); actions.firstElementChild.focus();
  });
  const describeOriginals = (container, originals, savedMeta, urls, players = false) => {
    originals.forEach((record, index) => {
      const p = document.createElement('p');
      const seconds = Number(record.seconds ?? savedMeta?.seconds ?? 0);
      const goal = typeof savedMeta?.done === 'boolean' ? savedMeta.done : seconds >= secondsPerDay;
      p.textContent = `原录音${originals.length > 1 ? ` ${index + 1}` : ''}：${formatTime(seconds)} · 已保存 · ${goal ? '已达标' : '未达标'}${record.sourceStore === LEGACY_STORE_NAME ? '（历史录音）' : ''}`;
      container.append(p);
      if (players && record.blob instanceof Blob) { const player = document.createElement('audio'); player.controls = true; player.setAttribute('aria-label', `试听原录音 ${index + 1}`); const url = URL.createObjectURL(record.blob); urls.push(url); player.src = url; container.append(player); }
    });
  };
  const restoreReplacementMeta = async entry => {
    if (!hasWriteSession || metadataFault || !navigator.locks?.request) throw new Error('当前页面无法安全恢复学习记录');
    await navigator.locks.request('english-recorder-meta-v1', {mode:'exclusive'}, () => {
      if (!hasWriteSession) throw new Error('当前页面没有写入权限');
      const latest = readLatestMeta(), before = JSON.stringify(latest), record = { ...(latest[entry.session.date] || {}) };
      for (const key of replacementFields) {
        if (Object.prototype.hasOwnProperty.call(entry.oldMeta || {}, key)) record[key] = entry.oldMeta[key];
        else delete record[key];
      }
      if (!entry.hadMeta && !Object.keys(record).length) delete latest[entry.session.date];
      else latest[entry.session.date] = record;
      if (JSON.stringify(latest) !== before) localStorage.setItem(META_KEY, JSON.stringify(latest));
      meta = latest;
    });
  };
  const restoreReplacement = async entry => {
    if (!hasWriteSession || metadataFault) throw new Error('当前页面为只读或学习记录异常');
    // The recovery banner may have been rendered before the atomic audio write.
    // Always consult the durable phase before deciding whether rollback is needed.
    entry = await readStoredAudio(entry.id);
    if (!entry || entry.kind !== REPLACEMENT_KIND) throw new Error('找不到待恢复的录音副本');
    if (entry.phase === 'writing') {
      await replacementTransaction(store => { if (entry.targetOld) store.put(entry.targetOld); else store.delete(entry.targetId); });
      await restoreReplacementMeta(entry);
    }
    await replacementTransaction(store => store.delete(entry.id));
    pendingAudio = undefined; elements.retryAudio.classList.add('hidden'); restoreRecovery(); setRecordingState('idle');
    await refreshReplacementBox(); refreshToday(true); renderCalendar(); renderMonthList();
  };
  const refreshReplacementBox = async () => {
    try { replacementRecords = await replacementEntries(); recoveryScanning = false; }
    catch (error) { recoveryScanning = true; replacementBox.hidden = false; replacementBox.textContent = `无法检查待恢复录音，已暂停写入：${error.message || error}`; setSessionControls(); return; }
    replacementBox.replaceChildren(); replacementBox.hidden = replacementRecords.length === 0;
    for (const entry of replacementRecords) {
      const p = document.createElement('p'); p.textContent = `${entry.session.date} 的录音替换尚未完成。原录音和新录音的恢复副本已保留；处理前无法继续录音或保存学习记录。`; replacementBox.append(p);
      const button = (label, action) => { const b = document.createElement('button'); b.textContent = label; b.addEventListener('click', async () => { if (recoveryActionBusy || offeringReplacement || savingAudio || storageBusy) return; recoveryActionBusy = true; replacementBox.querySelectorAll('button').forEach(node => { node.disabled = true; }); try { await action(); } catch (error) { p.textContent = `处理失败：${error.message || error}。恢复副本仍保留，请导出录音或重试。`; } finally { recoveryActionBusy = false; replacementBox.querySelectorAll('button').forEach(node => { node.disabled = node.dataset.writeRequired === 'yes' && (!hasWriteSession || metadataFault); }); } }); replacementBox.append(b); return b; };
      button('导出新录音', () => download(entry.blob, `待恢复_${entry.filename}`));
      for (const [index, original] of (entry.originals || []).entries()) if (original.blob instanceof Blob) button(`导出原录音${index + 1}`, () => download(original.blob, `原录音_${index + 1}_${original.filename || entry.filename}`));
      const restore = button('恢复原录音', async () => {
        await restoreReplacement(entry);
      });
      const retry = button('继续替换', async () => {
        if (!hasWriteSession || metadataFault) throw new Error('当前页面为只读或学习记录异常');
        if (!await confirmReplacement(entry)) return;
        pendingAudio = { session:entry.session, filename:entry.filename, mime:entry.mime, blob:entry.blob, replacement:entry, stored:false };
        completedSeconds = entry.session.seconds; await persistPendingAudio();
      });
      restore.dataset.writeRequired = retry.dataset.writeRequired = 'yes';
      restore.disabled = retry.disabled = !hasWriteSession || metadataFault;
    }
    setSessionControls();
    renderStorage();
  };
  const stageReplacement = async (session, filename, mime, blob) => {
    const latest = readLatestMeta(), targetId = `${session.date}-${filename}`;
    const records = await monthlyAudio(session.date.slice(0, 7));
    const old = records.find(row => row.sourceStore === STORE_NAME && row.sourceKey === targetId);
    const targetOld = old ? Object.fromEntries(Object.entries(old).filter(([key]) => key !== 'sourceStore' && key !== 'sourceKey')) : null;
    const entry = { id:`__replacement__${crypto.randomUUID()}`, kind:REPLACEMENT_KIND, phase:'prepared', session, filename, mime, blob, targetId, targetOld, originals:replacementOriginals, hadMeta:Object.prototype.hasOwnProperty.call(latest, session.date), oldMeta:latest[session.date] || {} };
    await replacementTransaction(store => store.put(entry));
    await refreshReplacementBox(); return entry;
  };
  const confirmReplacement = entry => promptReplacement('比较录音', (content, urls) => {
    describeOriginals(content, entry.originals, entry.oldMeta, urls, true);
    const p = document.createElement('p'); p.textContent = `本次录音：${formatTime(entry.session.seconds)} · 待确认 · ${entry.session.seconds >= secondsPerDay ? '已达标' : '未达标'}`; content.append(p);
    if (entry.originals.some(record => entry.session.seconds < Number(record.seconds ?? entry.oldMeta?.seconds ?? 0))) { const warning = document.createElement('p'); warning.textContent = '本次录音时长短于原录音，替换后可能影响今日学习记录，建议保留原录音。'; content.append(warning); }
    const player = document.createElement('audio'); player.controls = true; player.setAttribute('aria-label', '试听本次录音'); const url = URL.createObjectURL(entry.blob); urls.push(url); player.src = url; content.append(player);
  }, [['保留原录音', false], ['使用本次录音替换', true]]);
  const offerReplacement = async () => {
    if (!pendingAudio || savingAudio || offeringReplacement || recoveryActionBusy) return;
    offeringReplacement = true; elements.retryAudio.disabled = true;
    try {
      const entry = pendingAudio.replacement || await stageReplacement(pendingAudio.session, pendingAudio.filename, pendingAudio.mime, pendingAudio.blob);
      pendingAudio.replacement = entry;
      if (await confirmReplacement(entry)) { await persistPendingAudio(); return; }
      await restoreReplacement(entry); ui.backToday.disabled = false; go('today');
    } catch (error) {
      elements.audioSaveStatus.textContent = '录音处理尚未完成';
      elements.fileInfo.textContent = `处理失败：${error.message || error}。请勿关闭页面，重试或导出本次录音；如有待恢复提示，请按提示处理。`;
      elements.retryAudio.textContent = '重试'; elements.retryAudio.classList.remove('hidden');
      setRecordingState('saving');
    } finally { offeringReplacement = false; elements.retryAudio.disabled = false; setSessionControls(); }
  };
  const persistPendingAudio = async () => {
    if (!pendingAudio || savingAudio) return;
    if (!hasWriteSession) { elements.fileInfo.textContent = '当前页面没有写入权限，请保留页面并导出录音副本。'; return; }
    savingAudio = true; elements.retryAudio.disabled = true;
    try {
      const { session, filename, mime, blob } = pendingAudio;
      try { readLatestMeta(); } catch (error) { showMetadataFault(); throw error; }
      if (!pendingAudio.stored) {
        if (pendingAudio.replacement) {
          const entry = pendingAudio.replacement;
          await replacementTransaction(store => { store.put({ ...entry, phase:'writing' }); store.put({ id:entry.targetId, date:session.date, filename, mime, blob, seconds:session.seconds }); });
          entry.phase = 'writing';
        } else await saveAudio({ date: session.date, filename, mime, blob, seconds: session.seconds });
        pendingAudio.stored = true;
      }
      await saveMeta(session.date, session.lessonNumber, session.seconds >= secondsPerDay, session.seconds, { audioFilename: filename, audioFormat: mime });
      if (pendingAudio.replacement) {
        const persisted = await readStoredAudio(pendingAudio.replacement.targetId);
        const hashesMatch = persisted?.blob instanceof Blob && await sha256Blob(persisted.blob) === await sha256Blob(blob);
        const savedMeta = readLatestMeta()[session.date];
        if (!(persisted?.blob instanceof Blob) || persisted.date !== session.date || persisted.filename !== filename || persisted.mime !== mime || persisted.seconds !== session.seconds ||
            !hasWriteSession || metadataFault || persisted.blob.size !== blob.size || !hashesMatch ||
            savedMeta?.seconds !== session.seconds || savedMeta?.done !== (session.seconds >= secondsPerDay) ||
            savedMeta?.audioFilename !== filename || savedMeta?.audioFormat !== mime || savedMeta?.lessonNumber !== session.lessonNumber) {
          throw new Error('录音和学习记录一致性核对未通过');
        }
        await replacementTransaction(store => store.delete(pendingAudio.replacement.id)); await refreshReplacementBox();
      }
      pendingAudio = undefined; elements.audioSaveStatus.textContent = '录音已保存到工具本地'; ui.completeTitle.textContent = completedSeconds >= 900 ? '今天的朗读完成了' : `这次读了 ${formatTime(completedSeconds)}，还差一点`; ui.resSave.dataset.tone = 'ok'; setResultIcon(ui.resSave, 'ok'); ui.completeSaved.textContent = '录音已保存到这台设备。'; ui.backToday.disabled = false;
      elements.fileInfo.textContent = `${filename} · ${Math.round(blob.size / 1024)}KB · ${mime}`;
      elements.retryAudio.classList.add('hidden'); elements.retryAudio.textContent = '重试保存'; restoreRecovery(); setRecordingState('saved'); setSessionControls(); refreshToday(true); go('completion');
    } catch (error) {
      try { readLatestMeta(); } catch { showMetadataFault(); }
      elements.audioSaveStatus.textContent = '录音保存失败，请重试或立即导出音频';
      elements.fileInfo.textContent = `保存失败：${error?.message || error || '未知错误'}。请勿关闭或刷新页面，请重试保存或导出录音副本。`;
      elements.retryAudio.classList.remove('hidden'); elements.start.disabled = true;
      ui.stText.textContent = '保存失败，可重试或导出'; ui.banner.textContent = '请重试保存或导出录音副本。'; elements.retryAudio.scrollIntoView({ block: 'center' }); elements.recordingState.dataset.tone = 'paused'; ui.completeTitle.textContent = '录音尚未保存'; ui.resSave.dataset.tone = 'err'; setResultIcon(ui.resSave, 'err'); ui.completeSaved.textContent = '请勿关闭或刷新页面，请重试保存或导出录音副本。'; ui.backToday.disabled = true;
    } finally { savingAudio = false; elements.retryAudio.disabled = false; setSessionControls(); }
  };
  elements.retryAudio.addEventListener('click', () => pendingAudio?.needsStage ? offerReplacement() : persistPendingAudio());
  elements.start.addEventListener('click', async () => {
    if (!hasWriteSession || pendingAudio || metadataFault || recoveryBlocked() || startBusy || storageBusy) return;
    try { readLatestMeta(); } catch { showMetadataFault(); return; }
    startBusy = true; elements.start.disabled = true;
    const now = new Date(), lesson = lessonForDate(now), date = localDate(now);
    try {
      replacementOriginals = (await monthlyAudio(date.slice(0, 7))).filter(record => record.date === date);
      if (replacementOriginals.length) {
        const originalMeta = readLatestMeta()[date];
        const proceed = await promptReplacement('今天已有录音', (content, urls) => {
          const intro = document.createElement('p'); intro.textContent = '建议保留原录音。重新录音结束后，仍需确认才会替换。'; content.append(intro);
          describeOriginals(content, replacementOriginals, originalMeta, urls);
        }, [['保留原录音', false], ['重新录音', true]]);
        if (!proceed) return;
        if (localDate(new Date()) !== date) { alert('日期已变化，请重新开始录音。'); return; }
      }
      if (!hasWriteSession || metadataFault || recoveryBlocked()) return;
      elements.saveBox.classList.add('hidden'); elements.player.classList.add('hidden'); ui.downloadAudio.classList.add('hidden');
      activeSession = createRecordingSession(new Date(), lesson.number);
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = preferredMime(); recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunks = []; recorder.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data); });
      recorder.addEventListener('stop', async () => {
        const session = sealedSession; if (!session) return;
        const actualMime = recorder.mimeType || mime || 'audio/webm', blob = new Blob(chunks, { type: actualMime }), filename = recordingFilename(session.date, actualMime);
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        audioUrl = URL.createObjectURL(blob); latestRecording = { blob, filename, mime: actualMime };
        elements.player.src = audioUrl; elements.player.classList.remove('hidden'); elements.saveBox.classList.remove('hidden'); ui.downloadAudio.classList.remove('hidden');
        pendingAudio = { session, filename, mime: actualMime, blob, stored: false, needsStage:replacementOriginals.length > 0 };
        stream?.getTracks().forEach(track => track.stop()); sealedSession = undefined; activeSession = undefined;
        if (pendingAudio.needsStage) await offerReplacement(); else await persistPendingAudio();
      });
      paused = false; elements.pause.textContent = '暂停'; recorder.start(); await screenWakeLock.acquire(); startedAt = Date.now();
      tick = setInterval(() => { elapsed = Math.floor((Date.now() - startedAt) / 1000); updateTimer(); }, 500);
      elements.start.disabled = true; elements.pause.disabled = false; elements.stop.disabled = false; setRecordingState('recording');
    } catch (error) { activeSession = undefined; alert(`无法启动录音：${error.message || error}`); }
    finally { startBusy = false; setSessionControls(); }
  });
  elements.pause.addEventListener('click', async () => { if (!recorder) return; if (!paused) { recorder.pause(); clearInterval(tick); await screenWakeLock.release(); paused = true; elements.pause.textContent = '继续'; setRecordingState('paused'); } else { recorder.resume(); await screenWakeLock.acquire(); startedAt = Date.now() - elapsed * 1000; tick = setInterval(() => { elapsed = Math.floor((Date.now() - startedAt) / 1000); updateTimer(); }, 500); paused = false; elements.pause.textContent = '暂停'; setRecordingState('recording'); } });
  elements.stop.addEventListener('click', async () => { if (recorder?.state === 'inactive' || !activeSession) return; sealedSession = sealRecordingSession(activeSession, elapsed); completedSeconds = sealedSession.seconds; ui.doneDate.textContent = sealedSession.date; ui.completeTime.textContent = formatTime(completedSeconds); ui.completeTitle.textContent = completedSeconds >= 900 ? '今天的朗读完成了' : `这次读了 ${formatTime(completedSeconds)}，还差一点`; ui.completeDetail.textContent = '学习目标与录音保存分别显示。'; ui.goalTitle.textContent = completedSeconds >= 900 ? '已达标' : '未达标'; ui.goalDesc.textContent = `本次录音 ${formatTime(completedSeconds)}`; ui.resGoal.dataset.tone = completedSeconds >= 900 ? 'ok' : 'no'; ui.resSave.dataset.tone = 'wait'; ui.completeSaved.textContent = '正在保存录音。'; ui.mTask.textContent = `${completedSeconds >= 900 ? 2 : completedSeconds >= 600 ? 1 : 0} / 2`; ui.backToday.disabled = true; showRecovery(); elapsed = finishRecordingSession(sealedSession.seconds).nextElapsed; clearInterval(tick); updateTimer(); elements.pause.disabled = true; elements.stop.disabled = true; setRecordingState('saving'); await screenWakeLock.release(); recorder.stop(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { refreshToday(true); renderCalendar(); renderMonthList(); renderStorage(); if (recorder?.state === 'recording' && !paused) screenWakeLock.acquire(); } });
  const saveToFiles = async (blob, filename, type) => {
    if (typeof File !== 'function') return download(blob, filename);
    const file = new File([blob], filename, { type });
    return shareFile(file, navigator, () => download(blob, filename));
  };
  for (const field of [elements.note, elements.lessonProgress, elements.readCount]) {
    field.addEventListener('focus', () => refreshToday(true));
    field.addEventListener('input', () => { dirtyFields.add(field.id); editDirty = true; refreshToday(true); });
  }
  window.addEventListener('storage', event => {
    if (event.key !== META_KEY) return;
    try {
      const latest = readLatestMeta();
      if (metadataFault) return;
      meta = latest; if (!editDirty && !savingRecord) refreshToday(); renderCalendar(); renderMonthList();
    } catch { showMetadataFault(); refreshToday(true); renderCalendar(); renderMonthList(); }
  });
  setInterval(() => refreshToday(true), 30000);
  elements.saveRecord.addEventListener('click', async () => {
    if (!hasWriteSession || savingRecord || metadataFault || recoveryBlocked() || storageBusy) return;
    refreshToday(true);
    const date = editDate;
    const patch = {};
    if (dirtyFields.has('lessonProgress')) patch.lessonProgress = elements.lessonProgress.value.trim();
    if (dirtyFields.has('readCount')) patch.readCount = elements.readCount.value ? Number(elements.readCount.value) : '';
    if (dirtyFields.has('note')) patch.note = elements.note.value.trim();
    savingRecord = true; elements.saveRecord.disabled = true;
    for (const field of [elements.note, elements.lessonProgress, elements.readCount]) field.disabled = true;
    try {
      await updateMeta(date, patch); dirtyFields.clear(); editDirty = false;
      renderCalendar(); renderMonthList(); refreshToday(); alert(`${date} 的记录已保存。`);
    } catch (error) {
      try { readLatestMeta(); } catch { showMetadataFault(); }
      elements.editDateStatus.textContent = `保存 ${date} 失败；今天：${dateContext(new Date()).key}。输入仍保留：${error?.message || error}`;
    }
    finally { savingRecord = false; elements.saveRecord.disabled = metadataFault || !hasWriteSession; for (const field of [elements.note, elements.lessonProgress, elements.readCount]) field.disabled = metadataFault || !hasWriteSession; }
  });
  elements.exportCsv.addEventListener('click', async () => {
    if (metadataFault) return;
    try { readLatestMeta(); } catch { showMetadataFault(); return; }
    const month = dateContext(new Date()).month; await saveToFiles(new Blob([csvFor(month, meta)], { type: 'text/csv;charset=utf-8' }), `${month}_英语录音记录.csv`, 'text/csv;charset=utf-8');
  });
  elements.downloadAudio.addEventListener('click', async (event) => {
    event.preventDefault();
    if (!latestRecording) return;
    try {
      await saveToFiles(latestRecording.blob, latestRecording.filename, latestRecording.mime);
    } catch (error) {
      alert(`无法打开“存储到文件”：${error.message || error}`);
    }
  });
  let packController, packedFile, packedUrl, sharingBackup = false;
  let storageRenderVersion = 0;
  const formatBytes = bytes => `${(bytes / 1048576).toFixed(2)} MiB（${bytes} 字节）`;
  const protectedMonth = month => { const now = new Date(); return month >= localMonth(new Date(now.getFullYear(), now.getMonth() - 2, 1)); };
  const cleanupBlocked = () => !hasWriteSession || metadataFault || recoveryBlocked() || storageBusy || sharingBackup || Boolean(activeSession || sealedSession || pendingAudio || packController) || savingAudio || savingRecord || startBusy || offeringReplacement || recoveryActionBusy;
  const closeCleanup = () => { if ($('cleanupDialog').open) $('cleanupDialog').close(); };
  const askCleanup = (month, records, final = false) => new Promise(resolve => {
    const dialog = $('cleanupDialog'), content = $('cleanupContent'), actions = $('cleanupActions');
    content.replaceChildren(); actions.replaceChildren();
    const dates = [...new Set(records.map(item => item.date))].sort();
    const summary = document.createElement('p'); summary.textContent = `${month}：${records.length} 条录音，${dates[0]} 至 ${dates.at(-1)}，预计释放 ${formatBytes(records.reduce((sum,item) => sum + item.blob.size, 0))}。`; content.append(summary);
    const warning = document.createElement('p'); warning.textContent = '请确认本月录音已经备份，并能够正常解压和播放。清理后，本地音频将无法直接恢复，但学习记录会继续保留。'; content.append(warning);
    let checkbox;
    if (!final) { const label = document.createElement('label'); label.className = 'storage-confirm'; checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.id = 'cleanupBackupConfirmed'; label.append(checkbox, document.createTextNode('我已将备份保存到外部位置，并确认可以解压和播放。')); content.append(label); }
    else { const p = document.createElement('p'); p.textContent = '这是最终确认。只有明确选择清理才会删除该月份的本地音频。'; content.append(p); }
    let done = false;
    const finish = value => { if (done) return; done = true; closeCleanup(); resolve(value); };
    const cancel = document.createElement('button'); cancel.textContent = '取消'; cancel.className = 'go'; cancel.addEventListener('click', () => finish(false)); actions.append(cancel);
    const proceed = document.createElement('button'); proceed.textContent = final ? '确认清理本月录音' : '继续'; proceed.className = 'sec'; if (checkbox) { proceed.disabled = true; checkbox.addEventListener('change', () => { proceed.disabled = !checkbox.checked; }); } proceed.addEventListener('click', () => finish(true)); actions.append(proceed);
    dialog.oncancel = event => { event.preventDefault(); finish(false); }; dialog.showModal(); cancel.focus();
  });
  async function renderStorage() {
    const version = ++storageRenderVersion;
    try {
      const [records, pending] = await Promise.all([monthlyAudio(''), replacementEntries().catch(() => null)]);
      if (version !== storageRenderVersion) return;
      const bytes = records.reduce((sum, row) => sum + (row.blob instanceof Blob ? row.blob.size : 0), 0);
      const validDates = [...records.map(row => row.date), ...(pending || []).map(row => row.session?.date)].filter(validDateKey).sort();
      const recoveryBytes = (pending || []).reduce((sum, row) => sum + (row.blob instanceof Blob ? row.blob.size : 0) + (row.targetOld?.blob instanceof Blob ? row.targetOld.blob.size : 0) + (row.originals || []).reduce((n, original) => n + (original.blob instanceof Blob ? original.blob.size : 0), 0), 0);
      const invalid = records.some(row => !(row.blob instanceof Blob));
      $('storageSummary').textContent = `录音及恢复记录${pending ? `共 ${records.length + pending.length} 条` : '总数未知'}；本地录音 Blob 合计 ${formatBytes(bytes + recoveryBytes)}${invalid || !pending ? '（部分音频或恢复状态无法核实，无法完整计算）' : ''}；正常录音 ${records.length} 条，占用 ${formatBytes(bytes)}；最早日期 ${validDates[0] || '暂无'}。${pending ? `待恢复记录 ${pending.length} 条，副本合计 ${formatBytes(recoveryBytes)}（按 Blob 引用计）。` : '待恢复状态无法确认，已禁止清理。'}`;
      const groups = new Map();
      for (const row of records) { const month = validDateKey(row.date) ? row.date.slice(0,7) : '日期异常'; if (!groups.has(month)) groups.set(month, []); groups.get(month).push(row); }
      const list = $('storageMonths'); list.replaceChildren();
      for (const [month, rows] of [...groups].sort((a,b) => b[0].localeCompare(a[0]))) {
        const container = document.createElement('div'); container.className = 'storage-row';
        const label = document.createElement('div'), title = document.createElement('strong'), detail = document.createElement('small');
        title.textContent = month; detail.textContent = `${rows.length} 条 · ${formatBytes(rows.reduce((sum,row) => sum + (row.blob instanceof Blob ? row.blob.size : 0), 0))}${rows.some(row => !(row.blob instanceof Blob)) ? ' · 部分音频无效，空间不完整' : ''}${month !== '日期异常' && protectedMonth(month) ? ' · 最近三个月受保护' : ''}`; label.append(title, detail); container.append(label);
        const actions = document.createElement('div'), backup = document.createElement('button'), remove = document.createElement('button');
        backup.textContent = '备份'; backup.disabled = month === '日期异常'; backup.addEventListener('click', () => { if (storageBusy || packController) return; elements.packMonth.value = month; elements.packWeek.value = '0'; elements.packBtn.scrollIntoView({block:'center'}); elements.packStatus.textContent = `已选择 ${month} 整月，请生成 ZIP 并确认外部备份。`; });
        remove.textContent = '清理'; remove.disabled = month === '日期异常' || protectedMonth(month) || !pending || pending.length > 0 || cleanupBlocked(); remove.addEventListener('click', () => cleanupMonth(month));
        actions.append(backup, remove); container.append(actions); list.append(container);
      }
      if (!records.length) list.textContent = '暂无本地正常录音。';
    } catch (error) { $('storageSummary').textContent = `无法读取录音空间：${error.message || error}`; }
  }
  async function cleanupMonth(month) {
    if (cleanupBlocked() || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || protectedMonth(month)) { $('storageStatus').textContent = '当前不能清理：请检查写入权限、录音、备份或待恢复状态。'; return; }
    storageBusy = true; setSessionControls(); elements.packBtn.disabled = true;
    let committedResult;
    try {
      if ((await replacementEntries()).length) throw new Error('发现待恢复录音，请先处理后再清理');
      const records = await monthlyAudio(month), dates = [...new Set(records.map(row => row.date))];
      if (!records.length || records.some(row => !(row.blob instanceof Blob) || !validDateKey(row.date))) throw new Error('录音数据不完整，无法安全清理');
      const checkMeta = latest => { for (const date of dates) { const record = latest[date]; if (!record || typeof record.seconds !== 'number' || !Number.isFinite(record.seconds) || record.seconds < 0 || typeof record.done !== 'boolean' || (record.done && record.seconds < secondsPerDay) || (record.seconds === 0 && records.some(row => row.date === date && Number(row.seconds) > 0))) throw new Error(`${date} 的学习时长或达标状态不完整或不一致，已禁止清理`); } };
      checkMeta(readLatestMeta());
      $('storageStatus').textContent = '正在核对本月录音内容…';
      const originalHashes = await Promise.all(records.map(async row => [audioFingerprint(row), await sha256Blob(row.blob)]));
      if (!await askCleanup(month, records) || !await askCleanup(month, records, true)) { $('storageStatus').textContent = '已取消清理，录音未更改。'; return; }
      if (!navigator.locks?.request) throw new Error('浏览器不支持安全写入');
      const result = await navigator.locks.request('english-recorder-meta-v1', {mode:'exclusive'}, async () => {
        if (!hasWriteSession || metadataFault || recoveryBlocked() || protectedMonth(month) || activeSession || sealedSession || pendingAudio || savingAudio || savingRecord || packController || sharingBackup) throw new Error('录音、备份或写入状态发生变化');
        const raw = localStorage.getItem(META_KEY), latest = parseMeta(raw); checkMeta(latest);
        $('storageStatus').textContent = '正在重新核对录音内容…';
        const current = await monthlyAudio(month);
        if (current.some(row => !(row.blob instanceof Blob))) throw new Error('录音数据不完整，无法安全清理');
        const currentHashes = await Promise.all(current.map(async row => [audioFingerprint(row), await sha256Blob(row.blob)]));
        if (JSON.stringify(originalHashes.sort()) !== JSON.stringify(currentHashes.sort())) throw new Error('本月录音内容已变化，请重新备份并确认');
        return deleteMonthAudio(month, records, raw, () => hasWriteSession && !metadataFault && !recoveryBlocked() && storageBusy && !protectedMonth(month) && !activeSession && !sealedSession && !pendingAudio && !savingAudio && !savingRecord && !packController && !sharingBackup);
      });
      committedResult = result;
      await renderStorage(); await renderCalendar(); await renderMonthList();
      const remaining = (await monthlyAudio('')).reduce((sum,row) => sum + (row.blob instanceof Blob ? row.blob.size : 0), 0);
      $('storageStatus').textContent = `已清理 ${month} 的 ${result.count} 条录音，释放 ${formatBytes(result.bytes)}；剩余正常录音 ${formatBytes(remaining)}。学习记录已保留。`;
    } catch (error) { try { readLatestMeta(); } catch { showMetadataFault(); } $('storageStatus').textContent = committedResult ? `已清理 ${month} 的 ${committedResult.count} 条录音，释放 ${formatBytes(committedResult.bytes)}；刷新剩余空间失败：${error.message || error}。请重新打开页面查看。` : `未完成清理：${error.message || error}。请重新检查当前存储状态。`; }
    finally { storageBusy = false; elements.packBtn.disabled = Boolean(packController); setSessionControls(); await renderStorage(); }
  }
  elements.packCancel.addEventListener('click', () => packController?.abort());
  elements.packBtn.addEventListener('click', async () => {
    if (packController || storageBusy) return;
    const month = elements.packMonth.value, segment = Number(elements.packWeek.value);
    if (!/^\d{4}-\d{2}$/.test(month)) { elements.packStatus.textContent = '请选择月份。'; return; }
    if (segment && (segment - 1) * 7 + 1 > new Date(Number(month.slice(0,4)), Number(month.slice(5,7)), 0).getDate()) { elements.packStatus.textContent = '所选月份没有这个日期段。'; return; }
    packController = new AbortController(); elements.packBtn.disabled = true; elements.packCancel.disabled = false; elements.packShare.disabled = true; renderStorage();
    elements.packDownload.classList.add('hidden'); if (packedUrl) URL.revokeObjectURL(packedUrl); packedFile = undefined; packedUrl = undefined;
    elements.packStatus.textContent = '正在读取录音…';
    try {
      const inRange = date => date.startsWith(month) && (!segment || Math.floor((Number(date.slice(8, 10)) - 1) / 7) + 1 === segment);
      const rawMetadata = localStorage.getItem(META_KEY);
      let backupMetadata;
      try { backupMetadata = parseMeta(rawMetadata); }
      catch { showMetadataFault(); }
      const audio = (await monthlyAudio(month)).filter(record => inRange(record.date));
      const selected = backupMetadata && Object.fromEntries(Object.entries(backupMetadata).filter(([key]) => inRange(key)));
      const audioBytes = audio.reduce((sum, record) => sum + record.blob.size, 0);
      const manifest = [], files = [];
      for (const [index, record] of audio.entries()) {
        if (packController.signal.aborted) throw new DOMException('已取消', 'AbortError');
        const safeName = String(record.filename || 'audio').replace(/[\\/\x00-\x1f\x7f]/g, '_').replace(/^\.+$/, '_');
        const path = `audio/${record.sourceStore}/${String(index + 1).padStart(6, '0')}_${safeName}`;
        const sha256 = await sha256Blob(record.blob, { signal:packController.signal, onProgress:processed => { elements.packStatus.textContent = `音频 ${audio.length} 个，总大小 ${(audioBytes/1048576).toFixed(1)} MiB；计算校验 ${index + 1}/${audio.length}：${record.blob.size ? Math.round(processed/record.blob.size*100) : 100}%`; } });
        manifest.push({ path, sourceStore: record.sourceStore, sourceKey: record.sourceKey, originalId: record.id ?? null, date: record.date, seconds: record.seconds ?? null, filename: record.filename ?? null, mime: record.mime ?? null, blobType: record.blob.type, size: record.blob.size, sha256 });
        files.push({ name: path, blob: record.blob });
      }
      files.push({ name: 'recordings-manifest.json', blob: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }) });
      if (selected) {
        files.push({ name: 'record.csv', blob: new Blob([csvFor(month, selected)], { type: 'text/csv;charset=utf-8' }) }, { name: 'record.json', blob: new Blob([JSON.stringify(selected, null, 2)], { type: 'application/json' }) });
      } else {
        files.push({ name: 'metadata-status.json', blob: new Blob([JSON.stringify({ status: 'invalid', message: '学习元数据异常，未生成学习记录 CSV 和 JSON。原始字符串见 metadata-original.txt。' }, null, 2)], { type: 'application/json' }) });
        files.push({ name: 'metadata-original.txt', blob: new Blob([rawMetadata], { type: 'text/plain;charset=utf-8' }) });
      }
      const total = files.reduce((sum,file)=>sum+file.blob.size,0), describe = processed => `录音 ${audio.length} 个，数据 ${(total/1048576).toFixed(1)} MiB；已处理 ${total ? Math.round(processed/total*100) : 100}%`;
      const result = await zip(files, {signal:packController.signal,onProgress:({processed})=>{elements.packStatus.textContent=describe(processed)}});
      if (packController.signal.aborted) throw new DOMException('已取消', 'AbortError');
      if (localStorage.getItem(META_KEY) !== rawMetadata) {
        try { readLatestMeta(); } catch { showMetadataFault(); }
        throw new Error('学习记录在备份期间发生变化，请重新生成备份');
      }
      const start = segment ? (segment - 1) * 7 + 1 : 1, end = segment ? Math.min(segment * 7, new Date(Number(month.slice(0,4)), Number(month.slice(5,7)), 0).getDate()) : new Date(Number(month.slice(0,4)), Number(month.slice(5,7)), 0).getDate();
      const name = `${month}_${start}-${end}日_英语录音打包.zip`;
      packedUrl=URL.createObjectURL(result);elements.packDownload.href=packedUrl;elements.packDownload.download=name;elements.packDownload.classList.remove('hidden');
      packedFile=typeof File==='function'?new File([result],name,{type:'application/zip'}):undefined;elements.packShare.disabled=!packedFile;
      elements.packStatus.textContent=`ZIP 已生成（${month} ${start}–${end}日）。${describe(total)}。${selected ? '' : '学习元数据异常，备份包含原始值及异常说明，不含学习记录 CSV / JSON。'}请选择系统分享或下载 ZIP。`;
    } catch (error) { elements.packStatus.textContent=error?.name==='AbortError'?'已取消生成，原始录音未更改。':`生成失败：${error.message || error}`; }
    finally { packController=undefined;elements.packBtn.disabled=false;elements.packCancel.disabled=true; renderStorage(); }
  });
  elements.packShare.addEventListener('click', async () => { if (!packedFile || storageBusy || sharingBackup) return; sharingBackup = true; renderStorage(); try { const result=await shareBackup(packedFile,navigator); elements.packStatus.textContent=({shared:'分享操作已完成；请在目标位置确认文件。',cancelled:'已取消分享，ZIP 仍可保存或下载。',unsupported:'此浏览器不支持文件分享，请点击下载 ZIP。',failed:'分享失败，请点击下载 ZIP 重试。'})[result]; } finally { sharingBackup = false; renderStorage(); } });
  elements.packDownload.addEventListener('click',event=>{if(storageBusy){event.preventDefault();return} elements.packStatus.textContent='已请求下载，请在浏览器或文件 App 中确认是否保存。';});
  const setSessionControls = () => {
    const blocked = !hasWriteSession || metadataFault || recoveryBlocked() || storageBusy;
    elements.saveRecord.disabled = blocked || savingRecord;
    for (const field of [elements.note, elements.lessonProgress, elements.readCount, $('inc'), $('dec')]) field.disabled = blocked || savingRecord;
    elements.start.disabled = blocked || Boolean(pendingAudio) || Boolean(activeSession) || savingAudio || startBusy || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder;
  };
  const acquireWriteSession = () => {
    if (hasWriteSession || sessionRequestPending) return;
    if (!navigator.locks?.request) {
      $('sessionStatus').textContent = '当前浏览器不支持安全写入，页面为只读；历史录音和备份仍可使用。';
      $('sessionRetry').hidden = true;
      return;
    }
    sessionRequestPending = true;
    $('sessionRetry').disabled = true;
    navigator.locks.request('english-recorder-write-session-v1', { mode: 'exclusive', ifAvailable: true }, async lock => {
      sessionRequestPending = false;
      $('sessionRetry').disabled = false;
      if (!lock) {
        $('sessionStatus').textContent = '已有其他页面正在使用。当前页面为只读，可查看历史和备份；关闭其他页面后可重试。';
        $('sessionRetry').hidden = false;
        return;
      }
      try {
        const latest = readLatestMeta();
        if (!metadataFault) meta = latest;
      } catch { showMetadataFault(); }
      hasWriteSession = true;
      $('sessionWarn').hidden = true;
      setSessionControls();
      renderStorage();
      refreshReplacementBox();
      refreshToday(editDirty || Boolean(pendingAudio));
      renderCalendar(); renderMonthList();
      await new Promise(() => {});
    }).catch(error => {
      hasWriteSession = false;
      sessionRequestPending = false;
      $('sessionRetry').disabled = false;
      $('sessionWarn').hidden = false;
      $('sessionStatus').textContent = `无法取得写入权限，当前页面为只读：${error?.message || error}`;
      $('sessionRetry').hidden = false;
      setSessionControls();
    });
    // The callback intentionally holds the lock for the lifetime of this page.
    // A successful lock request remains pending until the page closes.
  };
  $('sessionRetry').addEventListener('click', acquireWriteSession);
  setSessionControls();
  refreshReplacementBox();
  renderStorage();
  acquireWriteSession();
  (async () => { refreshToday(true); renderCalendar(); renderMonthList(); updateTimer(); })();
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('./service-worker.js').catch(() => {}));
}

if (typeof document !== 'undefined') init();
