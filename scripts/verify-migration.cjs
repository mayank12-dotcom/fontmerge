const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const branch = process.argv[2];
const digest = (algorithm, value) => crypto.createHash(algorithm).update(value).digest('hex');
const parse = value => { if (typeof value !== 'string') return value; try { return JSON.parse(value); } catch { return value; } };

function inventory(rows) {
  const data = new Map(rows.map(row => [row.key, parse(row.value)]));
  const prefixes = [...new Set(rows.filter(row => row.key.includes(':')).map(row => row.key.split(':')[0]))].sort();
  return prefixes.map(id => {
    const chunkCount = Number(data.get(id + ':ff_chunkcount')) || 0;
    const legacy = Array.isArray(data.get(id + ':icons')) ? data.get(id + ':icons') : [];
    const chunks = Array.from({ length: chunkCount }, (_, i) => data.get(id + ':ff_chunk_' + i));
    const missingChunks = chunks.map((chunk, i) => Array.isArray(chunk) ? null : i).filter(i => i !== null);
    const chunkIcons = chunks.filter(Array.isArray).flat();
    const active = new Map([...legacy, ...chunkIcons].map(icon => [icon.id || icon.name, icon]));
    const backups = data.get(id + ':backups');
    const oldLogs = data.get(id + ':logs');
    const logIndex = data.get(id + ':logs-index');
    const logs = new Map((Array.isArray(oldLogs) ? oldLogs : []).map(log => [log.id, log]));
    for (const logId of Array.isArray(logIndex) ? logIndex : []) {
      const log = data.get(id + ':log:' + logId);
      if (log) logs.set(log.id || logId, log);
    }
    return { id, chunkCount, chunkIconCount: chunkIcons.length, legacyIconCount: legacy.length, activeIconCount: active.size, missingChunks, backups: Array.isArray(backups) ? backups.length : 0, backupIconReferences: Array.isArray(backups) ? backups.reduce((n, backup) => n + (Array.isArray(backup.icons) ? backup.icons.length : 0), 0) : 0, auditEntries: logs.size };
  });
}

function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'migration/supabase-manifest.json'), 'utf8'));
  assert.equal(manifest.entries.length, manifest.rowCount, 'Manifest row count differs');
  const files = fs.readdirSync(path.join(root, 'data/kv')).filter(name => name.endsWith('.json'));
  assert.equal(files.length, manifest.rowCount, 'Canonical file count differs');
  const rows = [];
  const blobs = new Map();
  let rawValueBytes = 0;
  let canonicalBytes = 0;
  for (const entry of manifest.entries) {
    const expectedPath = 'data/kv/' + Buffer.from(entry.key, 'utf8').toString('base64url') + '.json';
    assert.equal(entry.path, expectedPath, 'Unexpected canonical path');
    const bytes = fs.readFileSync(path.join(root, expectedPath));
    assert.equal(bytes.length, entry.bytes, 'File size differs: ' + expectedPath);
    assert.equal(digest('sha256', bytes), entry.sha256, 'File digest differs: ' + expectedPath);
    const row = JSON.parse(bytes.toString('utf8'));
    assert.equal(row.key, entry.key, 'Stored key differs: ' + expectedPath);
    assert.equal(digest('sha256', JSON.stringify(row.value)), entry.valueSha256, 'Value digest differs: ' + expectedPath);
    const blob = crypto.createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex');
    blobs.set(expectedPath, blob);
    rows.push(row);
    rawValueBytes += Buffer.byteLength(typeof row.value === 'string' ? row.value : JSON.stringify(row.value));
    canonicalBytes += bytes.length;
  }
  assert.equal(new Set(rows.map(row => row.key)).size, manifest.rowCount, 'Duplicate stored keys');
  assert.equal(rawValueBytes, manifest.rawValueBytes, 'Raw byte count differs');
  assert.equal(canonicalBytes, manifest.canonicalBytes, 'Canonical byte count differs');
  const libraries = inventory(rows);
  assert.deepEqual(libraries, manifest.libraries, 'Library inventory differs from source export');
  console.log('PASS source manifest matches ' + rows.length + ' canonical rows; ' + rawValueBytes + ' exact value bytes; ' + canonicalBytes + ' canonical file bytes');
  console.log('PASS library inventory ' + JSON.stringify(libraries));
  if (branch) {
    const endpoint = 'repos/mayank12-dotcom/fontmerge/git/trees/' + encodeURIComponent(branch) + '?recursive=1';
    const remote = JSON.parse(execFileSync('gh', ['api', endpoint], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }));
    assert.equal(remote.truncated, false, 'GitHub returned a truncated tree');
    const entries = remote.tree.filter(entry => entry.type === 'blob' && entry.path.startsWith('data/kv/') && entry.path.endsWith('.json'));
    assert.equal(entries.length, blobs.size, 'Remote canonical file count differs');
    for (const entry of entries) assert.equal(entry.sha, blobs.get(entry.path), 'Remote Git blob differs: ' + entry.path);
    console.log('PASS GitHub branch ' + branch + ': ' + entries.length + ' of ' + blobs.size + ' canonical Git blob SHAs match; tree ' + remote.sha);
  }
}

try { main(); } catch (error) { console.error('FAIL migration verification: ' + error.message); process.exitCode = 1; }
