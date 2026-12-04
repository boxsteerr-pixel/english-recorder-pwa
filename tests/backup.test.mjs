import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { zip, shareBackup, sha256Blob } from '../app.js';

test('streamed SHA-256 matches independent implementation and supports cancellation', async () => {
  for (const size of [0, 3, 55, 56, 64, 1024 * 1024 + 137]) {
    const input = Buffer.alloc(size); for (let i = 0; i < size; i++) input[i] = (i * 31) & 255;
    assert.equal(await sha256Blob(new Blob([input])), createHash('sha256').update(input).digest('hex'));
  }
  const controller = new AbortController();
  await assert.rejects(sha256Blob(new Blob([new Uint8Array(2 * 1024 * 1024)]), { signal:controller.signal, onProgress:()=>controller.abort() }), {name:'AbortError'});
});

test('SHA-256 matches independent hashing at padding and chunk boundaries with random inputs', async () => {
  const sizes = [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129,
    1048575, 1048576, 1048577, 1048631, 1048632, 2097151, 2097152, 2097153];
  for (let i = 0; i < 16; i++) sizes.push(randomBytes(4).readUInt32BE() % 1500000);
  for (const size of sizes) {
    const input = randomBytes(size);
    assert.equal(await sha256Blob(new Blob([input])), createHash('sha256').update(input).digest('hex'), `size ${size}`);
  }
});

test('ZIP stores UTF-8 names and original bytes with progress', async () => {
  const progress = [];
  const blob = await zip([{ name: 'audio/中文.m4a', blob: new Blob(['hello']) }], { onProgress: value => progress.push(value) });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint16(6, true) & 0x800, 0x800);
  assert.equal(view.getUint16(8, true), 0);
  assert.equal(view.getUint32(14, true), 0x3610a686);
  assert.equal(new TextDecoder().decode(bytes.slice(30, 30 + view.getUint16(26, true))), 'audio/中文.m4a');
  assert.equal(new TextDecoder().decode(bytes.slice(30 + view.getUint16(26, true), 35 + view.getUint16(26, true))), 'hello');
  assert.equal(progress.at(-1).processed, 5);
});

test('ZIP can be cancelled before processing', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(zip([{ name: 'a', blob: new Blob(['x']) }], { signal: controller.signal }), { name: 'AbortError' });
});

test('ZIP propagates a read failure and stops after cancellation during progress', async () => {
  const broken = { size: 1, slice: () => ({ arrayBuffer: async () => { throw new Error('read failed'); } }) };
  await assert.rejects(zip([{ name: 'broken', blob: broken }]), /read failed/);
  const controller = new AbortController();
  await assert.rejects(zip([{ name: 'audio', blob: new Blob([new Uint8Array(2 * 1024 * 1024)]) }], { signal: controller.signal, onProgress: () => controller.abort() }), { name: 'AbortError' });
});

test('ZIP rejects duplicate paths to prevent ambiguous backups', async () => {
  await assert.rejects(zip([{ name: 'audio/a.m4a', blob: new Blob(['a']) }, { name: 'audio/a.m4a', blob: new Blob(['b']) }]), /重名/);
});

test('backup share checks capability and distinguishes cancellation and failure', async () => {
  const file = { name: 'x.zip' };
  assert.equal(await shareBackup(file, { canShare: () => false, share: () => { throw Error('unexpected'); } }), 'unsupported');
  assert.equal(await shareBackup(file, { canShare: () => true, share: async () => { throw new DOMException('cancel', 'AbortError'); } }), 'cancelled');
  assert.equal(await shareBackup(file, { canShare: () => true, share: async () => { throw Error('failed'); } }), 'failed');
  assert.equal(await shareBackup(file, { canShare: () => true, share: async () => {} }), 'shared');
});

test('independent unzip verifies audio hashes, Chinese filenames, CSV and JSON', async () => {
  const recordings = Array.from({ length: 31 }, (_, i) => ({ name: `audio/${String(i + 1).padStart(2, '0')}_英语.m4a`, blob: new Blob([`synthetic-audio-${i}`]) }));
  const csv = '\ufeff日期,备注\n2026-09-01,中文';
  const json = JSON.stringify({ '2026-09-01': { note: '中文' } });
  const blob = await zip([...recordings, { name: 'record.csv', blob: new Blob([csv]) }, { name: 'record.json', blob: new Blob([json]) }]);
  const script = `import io,sys,zipfile,hashlib,json\nz=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))\nassert z.testzip() is None\nn=z.namelist()\nassert len(n)==33\nfor i in range(31):\n name=f'audio/{i+1:02}_英语.m4a'\n assert name in n\n assert hashlib.sha256(z.read(name)).digest()==hashlib.sha256(f'synthetic-audio-{i}'.encode()).digest()\nassert z.read('record.csv').decode('utf-8-sig')=='日期,备注\\n2026-09-01,中文'\nassert json.loads(z.read('record.json'))=={'2026-09-01':{'note':'中文'}}\nassert all(x.flag_bits & 0x800 and x.compress_type == 0 for x in z.infolist())`;
  const result = spawnSync('python', ['-c', script], { input: Buffer.from(await blob.arrayBuffer()) });
  assert.equal(result.status, 0, result.stderr?.toString() || String(result.error));
});
