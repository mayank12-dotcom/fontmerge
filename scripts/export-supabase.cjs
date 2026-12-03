const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const output = path.resolve(process.argv[2] || '/private/tmp/fontmerge-migration');
const sourcePath = path.resolve(process.argv[3] || path.join(__dirname, '..', 'index.html'));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const parse = value => { if (typeof value !== 'string') return value; try { return JSON.parse(value); } catch { return value; } };
function config(html, name) {
  const match = html.match(new RegExp('const ' + name + '\\s*=\\s*"([^"\\n]+)"'));
  if (!match) throw new Error('Missing source configuration: ' + name);
  return match[1];
}
async function main() {
  fs.mkdirSync(output, { recursive: true, mode: 0o700 });
  fs.chmodSync(output, 0o700);
  const html = fs.readFileSync(sourcePath, 'utf8');
  const base = config(html, 'SUPABASE_URL');
  const key = config(html, 'SUPABASE_PUBLISHABLE_KEY');
  const table = config(html, 'SUPABASE_STORAGE_TABLE');
  const headers = { apikey: key, Authorization: 'Bearer ' + key };
  async function readAll() {
    const keys = [];
    for (let offset = 0; ; offset += 500) {
      const url = new URL(base + '/rest/v1/' + table);
      url.searchParams.set('select', 'key');
      url.searchParams.set('order', 'key.asc');
      url.searchParams.set('limit', '500');
      url.searchParams.set('offset', String(offset));
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(90000) });
      if (!response.ok) throw new Error('Supabase key inventory HTTP ' + response.status);
      const page = await response.json();
      if (!Array.isArray(page)) throw new Error('Unexpected export response');
      keys.push(...page.map(row => row.key));
      if (page.length < 500) break;
    }
    if (new Set(keys).size !== keys.length) throw new Error('Duplicate storage keys during export');
    const rows = new Array(keys.length);
    let next = 0;
    async function worker() {
      for (;;) {
        const index = next++;
        if (index >= keys.length) break;
        const url = new URL(base + '/rest/v1/' + table);
        url.searchParams.set('select', 'key,value,updated_at');
        url.searchParams.set('key', 'eq.' + keys[index]);
        const response = await fetch(url, { headers, signal: AbortSignal.timeout(90000) });
        if (!response.ok) {
          let error; try { error = await response.json(); } catch {}
          throw new Error('Supabase row read HTTP ' + response.status + (error ? ' ' + JSON.stringify({code:error.code,message:error.message}) : ''));
        }
        const page = await response.json();
        if (!Array.isArray(page) || page.length !== 1 || page[0].key !== keys[index]) throw new Error('Missing row during export');
        rows[index] = page[0];
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    return rows;
  }
  const startedAt = new Date().toISOString();
  const rows = await readAll();
  const rawValueBytes = rows.reduce((n, row) => n + Buffer.byteLength(typeof row.value === 'string' ? row.value : JSON.stringify(row.value)), 0);
  const maxValueBytes = Math.max(0, ...rows.map(row => Buffer.byteLength(typeof row.value === 'string' ? row.value : JSON.stringify(row.value))));
  console.log(JSON.stringify({ phase: 'initial-export', rowCount: rows.length, rawValueBytes, maxValueBytes, valueTypes: [...new Set(rows.map(row => typeof row.value))] }));
  const snapshot = JSON.stringify(rows, null, 2) + '\n';
  fs.writeFileSync(path.join(output, 'supabase-export.json'), snapshot, { mode: 0o600 });
  const kv = path.join(output, 'data', 'kv');
  fs.mkdirSync(kv, { recursive: true, mode: 0o700 });
  const entries = [];
  for (const row of rows) {
    if (typeof row.key !== 'string' || !row.key.length) throw new Error('Invalid storage key');
    const filename = Buffer.from(row.key, 'utf8').toString('base64url') + '.json';
    const serialized = JSON.stringify({ key: row.key, value: row.value }) + '\n';
    fs.writeFileSync(path.join(kv, filename), serialized, { mode: 0o600 });
    const readBack = JSON.parse(fs.readFileSync(path.join(kv, filename), 'utf8'));
    if (readBack.key !== row.key || JSON.stringify(readBack.value) !== JSON.stringify(row.value)) throw new Error('Round-trip mismatch');
    entries.push({ key: row.key, path: 'data/kv/' + filename, bytes: Buffer.byteLength(serialized), sha256: sha(serialized), valueSha256: sha(JSON.stringify(row.value)), updatedAt: row.updated_at });
  }
  const data = new Map(rows.map(row => [row.key, parse(row.value)]));
  const prefixes = [...new Set(rows.filter(row => row.key.includes(':')).map(row => row.key.split(':')[0]))].sort();
  const libraries = prefixes.map(id => {
    const count = Number(data.get(id + ':ff_chunkcount')) || 0;
    const legacy = Array.isArray(data.get(id + ':icons')) ? data.get(id + ':icons') : [];
    const chunks = Array.from({ length: count }, (_, i) => data.get(id + ':ff_chunk_' + i));
    const missingChunks = chunks.map((c, i) => Array.isArray(c) ? null : i).filter(i => i !== null);
    const chunkIcons = chunks.filter(Array.isArray).flat();
    const merged = new Map();
    for (const icon of [...legacy, ...chunkIcons]) merged.set(icon.id || icon.name, icon);
    const backups = data.get(id + ':backups');
    const legacyLogs = data.get(id + ':logs');
    const logIndex = data.get(id + ':logs-index');
    const logs = new Map();
    for (const log of Array.isArray(legacyLogs) ? legacyLogs : []) logs.set(log.id, log);
    for (const logId of Array.isArray(logIndex) ? logIndex : []) { const log = data.get(id + ':log:' + logId); if (log) logs.set(log.id || logId, log); }
    return { id, chunkCount: count, chunkIconCount: chunkIcons.length, legacyIconCount: legacy.length, activeIconCount: merged.size, missingChunks, backups: Array.isArray(backups) ? backups.length : 0, backupIconReferences: Array.isArray(backups) ? backups.reduce((n, b) => n + (Array.isArray(b.icons) ? b.icons.length : 0), 0) : 0, auditEntries: logs.size };
  });
  const comparison = await readAll();
  const canonical = list => JSON.stringify(list.map(row => ({ key: row.key, value: row.value, updated_at: row.updated_at })));
  const stable = canonical(comparison) === canonical(rows);
  const inventory = { startedAt, completedAt: new Date().toISOString(), sourceTable: table, rowCount: rows.length, rawValueBytes, canonicalBytes: entries.reduce((n,e) => n + e.bytes, 0), maxValueBytes, maxCanonicalBytes: Math.max(0, ...entries.map(e => e.bytes)), valueTypes: [...new Set(rows.map(row => typeof row.value))], companiesRowPresent: rows.some(row => /companies/.test(row.key)), libraries, stableSecondRead: stable, exportSha256: sha(snapshot), entries };
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(inventory, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify({ phase: 'verified-export', rowCount: inventory.rowCount, rawValueBytes, canonicalBytes: inventory.canonicalBytes, maxValueBytes, maxCanonicalBytes: inventory.maxCanonicalBytes, stableSecondRead: stable, libraries }));
  if (!stable) throw new Error('Live source changed during export; rerun before migration');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
