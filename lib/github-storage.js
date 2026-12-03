const { HttpError } = require('./http');
const { Buffer } = require('node:buffer');
const KEY_LIMIT = 512;
const MAX_KEYS = 1000;
const snapshotCache = new Map();
const documentCache = new Map();
let documentBytes = 0;
const DOCUMENT_CACHE_LIMIT = 16 * 1024 * 1024;
function keyPath(key) {
  if (typeof key !== 'string' || !key || Buffer.byteLength(key) > KEY_LIMIT || /[\x00-\x1f\x7f]/.test(key)) throw new HttpError(400, 'Invalid storage key.');
  return 'data/kv/' + Buffer.from(key).toString('base64url') + '.json';
}
function pathKey(path) {
  const match = /^data\/kv\/([A-Za-z0-9_-]+)\.json$/.exec(path);
  if (!match) return null;
  const value = Buffer.from(match[1], 'base64url').toString('utf8');
  try { return keyPath(value) === path ? value : null; } catch { return null; }
}
function config() {
  const repo = process.env.GH_STORAGE_REPO;
  const branch = process.env.GH_STORAGE_BRANCH || 'main';
  const token = process.env.GH_STORAGE_TOKEN;
  if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) || !token || !/^[A-Za-z0-9_./-]+$/.test(branch) || branch.includes('..') || branch.includes('//')) throw new HttpError(503, 'GitHub storage is not configured.');
  return { repo, branch, token };
}
async function github(cfg, path, method = 'GET', body) {
  const response = await fetch(`https://api.github.com/repos/${cfg.repo}/${path}`, {
    method,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${cfg.token}`, 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json', 'User-Agent': 'FontMerge-storage' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) {
    if (response.status === 409 || response.status === 422) { const error = new HttpError(409, 'Repository changed while saving. Retry the operation.'); error.retryable = true; throw error; }
    if (response.status === 403 || response.status === 429) throw new HttpError(503, 'GitHub request limit or permission error. Check storage token and retry.');
    if (response.status === 401) throw new HttpError(503, 'GitHub storage token is invalid.');
    if (response.status === 404) throw new HttpError(503, 'Storage repository or branch was not found.');
    throw new HttpError(502, 'GitHub storage request failed.');
  }
  return response.json();
}
async function snapshot(cfg, fresh = false) {
  const cacheKey = cfg.repo + ':' + cfg.branch;
  const cached = snapshotCache.get(cacheKey);
  if (!fresh && cached && Date.now() - cached.at < 1500) return cached.value;
  const ref = await github(cfg, `git/ref/heads/${encodeURIComponent(cfg.branch)}`);
  const commit = await github(cfg, 'git/commits/' + ref.object.sha);
  const tree = await github(cfg, 'git/trees/' + commit.tree.sha + '?recursive=1');
  if (tree.truncated) throw new HttpError(503, 'Storage repository is too large for a complete tree read.');
  const entries = new Map(tree.tree.filter(e => e.type === 'blob' && pathKey(e.path) !== null).map(e => [e.path, e.sha]));
  const value = { head: ref.object.sha, tree: commit.tree.sha, entries };
  snapshotCache.set(cacheKey, { at: Date.now(), value });
  return value;
}
async function parallel(values, limit, operation) {
  const results = new Array(values.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, async () => {
    while (next < values.length) { const index = next++; results[index] = await operation(values[index], index); }
  }));
  return results;
}
function keys(value) {
  if (!Array.isArray(value) || value.length > MAX_KEYS) throw new HttpError(400, 'Provide at most 1000 keys.');
  value.forEach(keyPath);
  return [...new Set(value)];
}
async function getMany(requested) {
  requested = keys(requested);
  const cfg = config(); const state = await snapshot(cfg);
  const values = Object.create(null); const versions = Object.create(null);
  await parallel(requested, 8, async key => {
    const sha = state.entries.get(keyPath(key)); versions[key] = sha || null;
    if (!sha) return;
    const cacheKey = cfg.repo + ':' + sha;
    let document = documentCache.get(cacheKey)?.document;
    if (!document) {
      const blob = await github(cfg, 'git/blobs/' + sha);
      if (blob.encoding !== 'base64' || typeof blob.content !== 'string') throw new HttpError(502, 'Invalid GitHub blob response.');
      let text;
      try {text = Buffer.from(blob.content, 'base64').toString('utf8'); document = JSON.parse(text);}
      catch {throw new HttpError(502, 'Invalid stored JSON.');}
      if (!document || document.key !== key || typeof document.value !== 'string') throw new HttpError(502, 'Stored key/value document is invalid.');
      const size = Buffer.byteLength(text);
      // Git blobs are immutable; bounded caching avoids repeating downloads of unchanged chunks.
      if (size <= 2 * 1024 * 1024) {
        while (documentBytes + size > DOCUMENT_CACHE_LIMIT && documentCache.size) {
          const oldest = documentCache.keys().next().value;
          documentBytes -= documentCache.get(oldest).size; documentCache.delete(oldest);
        }
        if (!documentCache.has(cacheKey)) {documentCache.set(cacheKey, {document, size}); documentBytes += size;}
      }
    }
    if (document.key !== key) throw new HttpError(502, 'Stored key/value document is invalid.');
    Object.defineProperty(values, key, { value: document.value, enumerable: true, configurable: true });
  });
  return { values, versions };
}
async function list() {
  const state = await snapshot(config());
  return { keys: [...state.entries.keys()].map(pathKey).sort() };
}
function validateChanges(entries, deletedKeys, expectedVersions) {
  if (!Array.isArray(entries) || entries.length + deletedKeys.length > MAX_KEYS) throw new HttpError(400, 'Provide at most 1000 changes.');
  const seen = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') throw new HttpError(400, 'Invalid storage entry.');
    keyPath(entry.key);
    if (typeof entry.value !== 'string' || Buffer.byteLength(entry.value) > 64 * 1024 * 1024) throw new HttpError(400, 'Storage values must be strings of at most 64 MiB.');
    if (seen.has(entry.key)) throw new HttpError(400, 'Duplicate storage key.'); seen.add(entry.key);
  }
  for (const key of deletedKeys) { keyPath(key); if (seen.has(key)) throw new HttpError(400, 'Duplicate storage key.'); seen.add(key); }
  if (!expectedVersions || typeof expectedVersions !== 'object' || Array.isArray(expectedVersions)) throw new HttpError(400, 'expectedVersions is required for writes.');
  for (const key of seen) if (!Object.hasOwn(expectedVersions, key) || !(expectedVersions[key] === null || /^[a-f0-9]{40}$/.test(expectedVersions[key]))) throw new HttpError(400, 'Each changed key requires its last-read blob version or null.');
}
async function mutate(entries, deletedKeys, expectedVersions) {
  validateChanges(entries, deletedKeys, expectedVersions);
  const cfg = config(); const uploaded = new Map();
  // Blobs are immutable, so a branch conflict can reuse them on the next attempt.
  const changes = await parallel(entries, 4, async entry => {
    const content = JSON.stringify({ key: entry.key, value: entry.value }) + '\n';
    const blob = await github(cfg, 'git/blobs', 'POST', { content: Buffer.from(content).toString('base64'), encoding: 'base64' });
    if (!/^[a-f0-9]{40}$/.test(blob.sha)) throw new HttpError(502, 'GitHub returned an invalid blob version.');
    uploaded.set(entry.key, blob.sha);
    return { path: keyPath(entry.key), mode: '100644', type: 'blob', sha: blob.sha };
  });
  for (let attempt = 0; attempt < 4; attempt++) {
    const state = await snapshot(cfg, true);
    for (const key of [...entries.map(e => e.key), ...deletedKeys]) {
      if ((state.entries.get(keyPath(key)) || null) !== expectedVersions[key]) throw new HttpError(409, 'This data changed in another session. Reload the library before saving again.');
    }
    const treeChanges = changes.filter(e => state.entries.get(e.path) !== e.sha).concat(deletedKeys.filter(k => state.entries.has(keyPath(k))).map(key => ({ path: keyPath(key), mode: '100644', type: 'blob', sha: null })));
    const versions = Object.fromEntries(entries.map(e => [e.key, uploaded.get(e.key)]).concat(deletedKeys.map(k => [k, null])));
    if (!treeChanges.length) return { versions };
    try {
      const tree = await github(cfg, 'git/trees', 'POST', { base_tree: state.tree, tree: treeChanges });
      const commit = await github(cfg, 'git/commits', 'POST', { message: `Update FontMerge storage (${treeChanges.length} key${treeChanges.length === 1 ? '' : 's'})`, tree: tree.sha, parents: [state.head] });
      await github(cfg, `git/refs/heads/${encodeURIComponent(cfg.branch)}`, 'PATCH', { sha: commit.sha, force: false });
      snapshotCache.delete(cfg.repo + ':' + cfg.branch);
      return { versions };
    } catch (error) { if (!error.retryable || attempt === 3) throw error; }
  }
}
function clearCache() { snapshotCache.clear(); documentCache.clear(); documentBytes = 0; }
module.exports = { keyPath, pathKey, getMany, list, mutate, clearCache };
