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

async function monthlyAudio(month) {
  const db = await database();
  const stores = [LEGACY_STORE_NAME, STORE_NAME].filter(name => db.objectStoreNames.contains(name));
  const batches = await Promise.all(stores.map(storeName => new Promise((resolve, reject) => {
    const result = [];
    const request = db.transaction(storeName, 'readonly').objectStore(storeName).openCursor();
    request.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        if (String(cursor.value.date).startsWith(month)) result.push({ ...cursor.value, sourceStore: storeName, sourceKey: cursor.primaryKey });
        cursor.continue();
      } else resolve(result);
    };
    request.onerror = () => reject(request.error);
  })));
  return batches.flat().sort((a, b) => a.date.localeCompare(b.date) || a.sourceStore.localeCompare(b.sourceStore) || String(a.sourceKey).localeCompare(String(b.sourceKey)));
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
  let meta = JSON.parse(localStorage.getItem(META_KEY) || '{}');
  let recorder, stream, chunks = [], elapsed = 0, startedAt = 0, tick, paused = false, audioUrl, latestRecording, activeSession, sealedSession;
  let editDate = dateContext(new Date()).key, editDirty = false;
  const dirtyFields = new Set();
  let savingRecord = false;
  const readLatestMeta = () => {
    const raw = localStorage.getItem(META_KEY);
    if (raw === null) return {};
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('学习记录数据格式异常');
    return value;
  };
  const updateMeta = async (date, patch) => {
    if (!navigator.locks?.request) throw new Error('浏览器不支持安全并发保存，请使用支持 Web Locks 的浏览器');
    return navigator.locks.request('english-recorder-meta-v1', { mode: 'exclusive' }, () => {
      const latest = readLatestMeta();
      if (Object.prototype.hasOwnProperty.call(latest, date) && (!latest[date] || typeof latest[date] !== 'object' || Array.isArray(latest[date]))) throw new Error('该日期的学习记录格式异常');
      const next = { ...latest, [date]: { ...(latest[date] || {}), ...patch } };
      localStorage.setItem(META_KEY, JSON.stringify(next));
      meta = next;
      return next;
    });
  };
  const screenWakeLock = new WakeLockController(navigator);
  const current = () => ({ now: new Date(), context: dateContext(new Date()) });
  const refreshToday = (preserveInputs = false) => {
    const { now, context } = current(), lesson = lessonForDate(now);
    if (context.key !== editDate && !editDirty && !activeSession && !sealedSession) { editDate = context.key; preserveInputs = false; }
    const record = meta[editDate];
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
    elements.editDateStatus.textContent = editDate === context.key ? `编辑日期：${editDate}` : `编辑日期：${editDate}；今天：${context.key}。输入仍属于编辑日期。`;
    return { context, lesson };
  };
  elements.packMonth.value = dateContext(new Date()).month;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { elements.secureWarn.classList.remove('hidden'); elements.start.disabled = true; }
  refreshToday();
  const updateTimer = () => { const phase = phaseForSeconds(elapsed); elements.timer.textContent = formatTime(elapsed); elements.bar.style.width = `${Math.min(100, elapsed / secondsPerDay * 100)}%`; elements.phase.textContent = phase.label; };
  const setRecordingState = (state) => { const next = recordingStatus(state); elements.recordingState.textContent = next.text; elements.recordingState.dataset.tone = next.tone; elements.status.textContent = next.text; };
  const saveMeta = async (date, lessonNumber, done, seconds = elapsed, audio = {}) => { await updateMeta(date, { ...audio, done: Boolean(done), seconds, lessonNumber }); elements.status.textContent = done ? '今日已完成' : '已保存'; renderCalendar(); renderMonthList(); };
  const renderCalendar = () => { const now = new Date(), year = now.getFullYear(), month = now.getMonth(); elements.calendar.innerHTML = ''; for (let blank = 0; blank < new Date(year, month, 1).getDay(); blank += 1) elements.calendar.append(document.createElement('div')); for (let day = 1; day <= new Date(year, month + 1, 0).getDate(); day += 1) { const key = `${year}-${pad(month + 1)}-${pad(day)}`, cell = document.createElement('div'); cell.className = `day${meta[key]?.done ? ' done' : ''}`; cell.innerHTML = `<b>${day}</b><span>${meta[key]?.done ? '✅' : '—'}</span>`; elements.calendar.append(cell); } };
  async function renderMonthList() { const month = dateContext(new Date()).month, audio = await monthlyAudio(month), byDate = Object.fromEntries(audio.map((record) => [record.date, record])); const keys = [...new Set([...Object.keys(meta).filter((key) => key.startsWith(month)), ...audio.map((record) => record.date)])].sort(); elements.monthList.innerHTML = keys.length ? keys.map((key) => { const record = meta[key] || {}, file = byDate[key], seconds = Number(record.seconds || file?.seconds || 0); return `<div class="list-row"><b>${key}</b> ${record.done ? '✅' : '⚠️'} · ${Math.floor(seconds / 60)}分${seconds % 60}秒<br>${file ? `🎙 ${file.filename}` : '尚无录音文件'}</div>`; }).join('') : '暂无记录'; }
  let pendingAudio, savingAudio = false;
  const persistPendingAudio = async () => {
    if (!pendingAudio || savingAudio) return;
    savingAudio = true; elements.retryAudio.disabled = true;
    try {
      const { session, filename, mime, blob } = pendingAudio;
      if (!pendingAudio.stored) { await saveAudio({ date: session.date, filename, mime, blob, seconds: session.seconds }); pendingAudio.stored = true; }
      await saveMeta(session.date, session.lessonNumber, session.seconds >= secondsPerDay, session.seconds, { audioFilename: filename, audioFormat: mime });
      pendingAudio = undefined; elements.audioSaveStatus.textContent = '录音已保存到工具本地';
      elements.fileInfo.textContent = `${filename} · ${Math.round(blob.size / 1024)}KB · ${mime}`;
      elements.retryAudio.classList.add('hidden'); elements.start.disabled = false; setRecordingState('saved'); refreshToday(true);
    } catch (error) {
      elements.audioSaveStatus.textContent = '录音保存失败，请重试或立即导出音频';
      elements.fileInfo.textContent = `保存失败：${error?.message || error || '未知错误'}。关闭或刷新页面可能丢失尚未保存的音频。`;
      elements.retryAudio.classList.remove('hidden'); elements.start.disabled = true;
      elements.recordingState.textContent = '保存失败，可重试或导出'; elements.recordingState.dataset.tone = 'paused';
    } finally { savingAudio = false; elements.retryAudio.disabled = false; }
  };
  elements.retryAudio.addEventListener('click', persistPendingAudio);
  elements.start.addEventListener('click', async () => {
    if (pendingAudio) return;
    const now = new Date(), lesson = lessonForDate(now); activeSession = createRecordingSession(now, lesson.number);
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = preferredMime(); recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunks = []; recorder.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data); });
      recorder.addEventListener('stop', async () => {
        const session = sealedSession; if (!session) return;
        const actualMime = recorder.mimeType || mime || 'audio/webm', blob = new Blob(chunks, { type: actualMime }), filename = recordingFilename(session.date, actualMime);
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        audioUrl = URL.createObjectURL(blob); latestRecording = { blob, filename, mime: actualMime };
        elements.player.src = audioUrl; elements.player.classList.remove('hidden'); elements.saveBox.classList.remove('hidden');
        pendingAudio = { session, filename, mime: actualMime, blob, stored: false };
        stream?.getTracks().forEach(track => track.stop()); sealedSession = undefined; activeSession = undefined;
        await persistPendingAudio();
      });
      paused = false; elements.pause.textContent = '暂停'; recorder.start(); await screenWakeLock.acquire(); startedAt = Date.now();
      tick = setInterval(() => { elapsed = Math.floor((Date.now() - startedAt) / 1000); updateTimer(); }, 500);
      elements.start.disabled = true; elements.pause.disabled = false; elements.stop.disabled = false; setRecordingState('recording');
    } catch (error) { activeSession = undefined; alert(`无法启动麦克风：${error.message || error}`); }
  });
  elements.pause.addEventListener('click', async () => { if (!recorder) return; if (!paused) { recorder.pause(); clearInterval(tick); await screenWakeLock.release(); paused = true; elements.pause.textContent = '继续'; setRecordingState('paused'); } else { recorder.resume(); await screenWakeLock.acquire(); startedAt = Date.now() - elapsed * 1000; tick = setInterval(() => { elapsed = Math.floor((Date.now() - startedAt) / 1000); updateTimer(); }, 500); paused = false; elements.pause.textContent = '暂停'; setRecordingState('recording'); } });
  elements.stop.addEventListener('click', async () => { if (recorder?.state === 'inactive' || !activeSession) return; sealedSession = sealRecordingSession(activeSession, elapsed); elapsed = finishRecordingSession(sealedSession.seconds).nextElapsed; clearInterval(tick); updateTimer(); await screenWakeLock.release(); elements.pause.disabled = true; elements.stop.disabled = true; setRecordingState('saving'); recorder.stop(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { refreshToday(true); renderCalendar(); renderMonthList(); if (recorder?.state === 'recording' && !paused) screenWakeLock.acquire(); } });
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
    try { meta = readLatestMeta(); if (!editDirty && !savingRecord) refreshToday(); renderCalendar(); renderMonthList(); }
    catch (error) { elements.editDateStatus.textContent = `读取最新记录失败：${error.message || error}`; }
  });
  setInterval(() => refreshToday(true), 30000);
  elements.saveRecord.addEventListener('click', async () => {
    if (savingRecord) return;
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
    } catch (error) { elements.editDateStatus.textContent = `保存 ${date} 失败；今天：${dateContext(new Date()).key}。输入仍保留：${error?.message || error}`; }
    finally { savingRecord = false; elements.saveRecord.disabled = false; for (const field of [elements.note, elements.lessonProgress, elements.readCount]) field.disabled = false; }
  });
  elements.exportCsv.addEventListener('click', async () => {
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
  let packController, packedFile, packedUrl;
  elements.packCancel.addEventListener('click', () => packController?.abort());
  elements.packBtn.addEventListener('click', async () => {
    if (packController) return;
    const month = elements.packMonth.value, segment = Number(elements.packWeek.value);
    if (!/^\d{4}-\d{2}$/.test(month)) { elements.packStatus.textContent = '请选择月份。'; return; }
    if (segment && (segment - 1) * 7 + 1 > new Date(Number(month.slice(0,4)), Number(month.slice(5,7)), 0).getDate()) { elements.packStatus.textContent = '所选月份没有这个日期段。'; return; }
    packController = new AbortController(); elements.packBtn.disabled = true; elements.packCancel.disabled = false; elements.packShare.disabled = true;
    elements.packDownload.classList.add('hidden'); if (packedUrl) URL.revokeObjectURL(packedUrl); packedFile = undefined; packedUrl = undefined;
    elements.packStatus.textContent = '正在读取录音…';
    try {
      const inRange = date => date.startsWith(month) && (!segment || Math.floor((Number(date.slice(8, 10)) - 1) / 7) + 1 === segment);
      const audio = (await monthlyAudio(month)).filter(record => inRange(record.date)), selected = Object.fromEntries(Object.entries(meta).filter(([key]) => inRange(key)));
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
      files.push({ name: 'recordings-manifest.json', blob: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }) }, { name: 'record.csv', blob: new Blob([csvFor(month, meta)], { type: 'text/csv;charset=utf-8' }) }, { name: 'record.json', blob: new Blob([JSON.stringify(selected, null, 2)], { type: 'application/json' }) });
      files[files.length - 2].blob = new Blob([csvFor(month, selected)], { type: 'text/csv;charset=utf-8' });
      const total = files.reduce((sum,file)=>sum+file.blob.size,0), describe = processed => `录音 ${audio.length} 个，数据 ${(total/1048576).toFixed(1)} MiB；已处理 ${total ? Math.round(processed/total*100) : 100}%`;
      const result = await zip(files, {signal:packController.signal,onProgress:({processed})=>{elements.packStatus.textContent=describe(processed)}});
      if (packController.signal.aborted) throw new DOMException('已取消', 'AbortError');
      const start = segment ? (segment - 1) * 7 + 1 : 1, end = segment ? Math.min(segment * 7, new Date(Number(month.slice(0,4)), Number(month.slice(5,7)), 0).getDate()) : new Date(Number(month.slice(0,4)), Number(month.slice(5,7)), 0).getDate();
      const name = `${month}_${start}-${end}日_英语录音打包.zip`;
      packedUrl=URL.createObjectURL(result);elements.packDownload.href=packedUrl;elements.packDownload.download=name;elements.packDownload.classList.remove('hidden');
      packedFile=typeof File==='function'?new File([result],name,{type:'application/zip'}):undefined;elements.packShare.disabled=!packedFile;
      elements.packStatus.textContent=`ZIP 已生成（${month} ${start}–${end}日）。${describe(total)}。请选择保存到文件或下载 ZIP。`;
    } catch (error) { elements.packStatus.textContent=error?.name==='AbortError'?'已取消生成，原始录音未更改。':`生成失败：${error.message || error}`; }
    finally { packController=undefined;elements.packBtn.disabled=false;elements.packCancel.disabled=true; }
  });
  elements.packShare.addEventListener('click', async () => { if (!packedFile) return; const result=await shareBackup(packedFile,navigator); elements.packStatus.textContent=({shared:'分享操作已完成；请在目标位置确认文件。',cancelled:'已取消分享，ZIP 仍可保存或下载。',unsupported:'此浏览器不支持文件分享，请点击下载 ZIP。',failed:'分享失败，请点击下载 ZIP 重试。'})[result]; });
  elements.packDownload.addEventListener('click',()=>{elements.packStatus.textContent='已请求下载，请在浏览器或文件 App 中确认是否保存。';});
  (async () => { refreshToday(true); renderCalendar(); renderMonthList(); updateTimer(); })();
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('./service-worker.js').catch(() => {}));
}

if (typeof document !== 'undefined') init();
