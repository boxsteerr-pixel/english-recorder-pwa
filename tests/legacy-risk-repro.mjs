// Synthetic-only reproduction of the existing repair function. No browser data is touched.
import fs from 'node:fs';
import vm from 'node:vm';
import { needsLegacyRepair, recordingFilename } from '../app.js';
const source = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const body = source.slice(source.indexOf('async function repairLegacyRecords(meta)'), source.indexOf('\nfunction preferredMime()', source.indexOf('async function repairLegacyRecords(meta)')));
const original = { id: 'normal-2026-10-01', date: '2026-10-01', filename: '2026-10-01_英语15分钟.m4a', mime: 'audio/mp4', seconds: 900, blob: new Blob(['synthetic audio']) };
for (const marked of [true, false]) {
  const storage = new Map(marked ? [['englishRecorderLegacyRepairV1', 'done']] : []);
  const records = [original];
  const context = vm.createContext({
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    LEGACY_REPAIR_KEY: 'englishRecorderLegacyRepairV1', META_KEY: 'englishRecorderOfflineMetaV1', LEGACY_REPAIR_DATE: '2026-09-04', secondsPerDay: 900,
    allAudio: async () => records.slice(), needsLegacyRepair, recordingFilename, audioDuration: async () => 0,
    database: async () => ({}), writeRecords: async (_, rows) => { for (const row of rows) { const i = records.findIndex(r => r.id === row.id); if (i < 0) records.push(row); else records[i] = row; } }
  });
  const meta = { '2026-10-01': { done: true, seconds: 900, note: 'synthetic' } };
  await vm.runInContext(`${body}\nrepairLegacyRecords`, context)(meta);
  console.log(JSON.stringify({ marked, records: records.map(({ id, date, filename, seconds }) => ({ id, date, filename, seconds })), meta, marker: storage.get('englishRecorderLegacyRepairV1') }));
}
