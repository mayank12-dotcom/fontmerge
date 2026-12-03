const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, scryptSync, createHash } = require('node:crypto');
const { gzipSync, gunzipSync } = require('node:zlib');
const storage = require('../lib/github-storage');
const auth = require('../lib/auth');
const storageRoute = require('../api/storage');
const login = require('../api/auth/login');
const sessionRoute = require('../api/auth/session');
const authorize = require('../api/auth/authorize');
const logout = require('../api/auth/logout');
const password = randomBytes(20).toString('hex');
const salt = randomBytes(16).toString('hex');
process.env.ADMIN_EMAIL = 'test-admin@example.invalid';
process.env.ADMIN_PASSWORD_HASH = `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
process.env.SESSION_SECRET = randomBytes(48).toString('hex');
process.env.GH_STORAGE_REPO = 'test-owner/test-storage';
process.env.GH_STORAGE_BRANCH = 'main';
process.env.GH_STORAGE_TOKEN = randomBytes(32).toString('hex');
function request(method, value, authenticated = true, origin = 'https://example.test') {
  return { method, headers: { host: 'example.test', origin, 'content-type': 'application/json', cookie: authenticated ? `fontmerge_admin=${auth.issueSession()}` : '', 'x-forwarded-for': '127.0.0.1' }, body: value };
}
async function call(handler, req) {
  const result = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(data) { this.writableEnded = true; this.body = JSON.parse(data); } };
  await handler(req, result);
  return result;
}
function decoded(result) { return result.body.encoding === 'gzip-base64' ? JSON.parse(gunzipSync(Buffer.from(result.body.payload, 'base64')).toString('utf8')) : result.body; }
function fakeGit() {
  let sequence = 0; const next = () => createHash('sha1').update('object-' + ++sequence).digest('hex');
  const blobs = new Map(), trees = new Map(), commits = new Map(), calls = [];
  const initialTree = next(); trees.set(initialTree, new Map()); let head = next(); commits.set(head, { tree: initialTree, parents: [] });
  let raceOnce = false, failWrites = false;
  const response = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const makeBlob = (key, value) => { const content = JSON.stringify({ key, value }) + '\n'; const sha = createHash('sha1').update(content).digest('hex'); blobs.set(sha, content); return sha; };
  const api = async (url, options = {}) => {
    assert(url.startsWith('https://api.github.com/repos/test-owner/test-storage/'));
    const path = url.split('/test-owner/test-storage/')[1]; const method = options.method || 'GET'; const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, method, body });
    if (failWrites && method !== 'GET') return response(503, {});
    if (path === 'git/ref/heads/main') return response(200, { object: { sha: head } });
    if (path.startsWith('git/commits/') && method === 'GET') return response(200, { tree: { sha: commits.get(path.slice(12)).tree } });
    if (path.startsWith('git/trees/') && method === 'GET') return response(200, { tree: [...trees.get(path.slice(10).split('?')[0])].map(([path, sha]) => ({ path, sha, type: 'blob' })), truncated: false });
    if (path.startsWith('git/blobs/') && method === 'GET') return response(200, { encoding: 'base64', content: Buffer.from(blobs.get(path.slice(10))).toString('base64') });
    if (path === 'git/blobs' && method === 'POST') { const content = Buffer.from(body.content, 'base64').toString('utf8'); const sha = createHash('sha1').update(content).digest('hex'); blobs.set(sha, content); return response(201, { sha }); }
    if (path === 'git/trees' && method === 'POST') { const tree = new Map(trees.get(body.base_tree)); for (const entry of body.tree) entry.sha === null ? tree.delete(entry.path) : tree.set(entry.path, entry.sha); const sha = next(); trees.set(sha, tree); return response(201, { sha }); }
    if (path === 'git/commits' && method === 'POST') { const sha = next(); commits.set(sha, { tree: body.tree, parents: body.parents }); return response(201, { sha }); }
    if (path === 'git/refs/heads/main' && method === 'PATCH') {
      assert.equal(body.force, false);
      if (raceOnce) { raceOnce = false; const tree = new Map(trees.get(commits.get(head).tree)); tree.set(storage.keyPath('other:key'), makeBlob('other:key', 'external')); const treeSha = next(); trees.set(treeSha, tree); const commit = next(); commits.set(commit, { tree: treeSha, parents: [head] }); head = commit; return response(422, {}); }
      if (commits.get(body.sha).parents[0] !== head) return response(422, {});
      head = body.sha; return response(200, { object: { sha: head } });
    }
    throw Error(`Unexpected fake API request: ${method} ${path}`);
  };
  return { api, calls, race() { raceOnce = true; }, fail() { failWrites = true; } };
}
async function withGit(run) {
  const original = global.fetch; const git = fakeGit(); global.fetch = git.api; storage.clearCache();
  try { await run(git); } finally { global.fetch = original; storage.clearCache(); }
}
test('authentication requires correct credentials and signed current cookies', async () => {
  const invalid = await call(login, request('POST', { email: process.env.ADMIN_EMAIL, password: 'incorrect' }, false)); assert.equal(invalid.statusCode, 401);
  const valid = await call(login, request('POST', { email: process.env.ADMIN_EMAIL, password }, false)); assert.equal(valid.statusCode, 200); assert.equal(valid.body.role, 'admin');
  assert.match(valid.headers['set-cookie'], /HttpOnly; SameSite=Strict/); assert.match(valid.headers['set-cookie'], /Secure/);
  const req = request('GET'); req.headers.cookie = valid.headers['set-cookie'].split(';')[0]; assert.equal((await call(sessionRoute, req)).statusCode, 200);
  req.headers.cookie += 'broken'; assert.equal((await call(sessionRoute, req)).statusCode, 401);
  const priorHash = process.env.ADMIN_PASSWORD_HASH; process.env.ADMIN_PASSWORD_HASH = priorHash.slice(0, -1) + (priorHash.endsWith('a') ? 'b' : 'a');
  const oldRequest = request('GET'); oldRequest.headers.cookie = valid.headers['set-cookie'].split(';')[0]; assert.throws(() => auth.session(oldRequest), /Session expired/); process.env.ADMIN_PASSWORD_HASH = priorHash;
  const approved = await call(authorize, request('POST', { password })); assert.equal(approved.statusCode, 200); assert.equal(approved.body.authorized, true);
  assert.equal((await call(authorize, request('POST', { password: 'incorrect' }))).statusCode, 403);
  const signedOut = await call(logout, request('POST', {})); assert.match(signedOut.headers['set-cookie'], /Max-Age=0/);
});
test('storage rejects unsigned, cross-origin and malformed requests before GitHub access', async () => {
  await withGit(async git => {
    assert.equal((await call(storageRoute, request('POST', { operation: 'list' }, false))).statusCode, 401);
    assert.equal((await call(storageRoute, request('POST', { operation: 'list' }, true, 'https://evil.invalid'))).statusCode, 403);
    assert.equal((await call(storageRoute, request('POST', { operation: 'getMany', keys: ['bad\0key'] }))).statusCode, 400);
    assert.equal((await call(storageRoute, request('POST', { operation: 'set', key: 'x', value: 'v' }))).statusCode, 400);
    assert.equal(git.calls.length, 0);
  });
});
test('setMany commits atomically and preserves exact values, versions and existing keys', async () => {
  await withGit(async git => {
    const key = 'cars24:icons'; const value = JSON.stringify([{ name: 'Unicode π', svgContent: '<svg>\n</svg>' }]);
    const result = await call(storageRoute, request('POST', { operation: 'setMany', entries: [{ key, value }, { key: 'cars24:backups', value: '[]' }], expectedVersions: { [key]: null, 'cars24:backups': null } }));
    assert.equal(result.statusCode, 200); assert.match(result.body.versions[key], /^[a-f0-9]{40}$/);
    assert.equal(git.calls.filter(c => c.path === 'git/commits' && c.method === 'POST').length, 1);
    assert.equal(git.calls.filter(c => c.path === 'git/trees' && c.method === 'POST')[0].body.tree.length, 2);
    const read = await storage.getMany([key, 'missing']); assert.equal(read.values[key], value); assert.equal(read.versions[key], result.body.versions[key]); assert.equal(read.versions.missing, null);
    const absent = await call(storageRoute, request('POST', { operation: 'get', key: 'missing' })); assert.equal(absent.statusCode, 404);
    const listed = await storage.list(); assert.deepEqual(listed.keys, ['cars24:backups', key]);
    await assert.rejects(storage.mutate([{ key, value: 'stale' }], [], { [key]: null }), error => error.status === 409);
    assert.equal((await storage.getMany([key])).values[key], value);
    const deleted = await storage.mutate([], [key], { [key]: read.versions[key] }); assert.equal(deleted.versions[key], null); assert(!Object.hasOwn((await storage.getMany([key])).values, key));
  });
});
test('unrelated branch conflict retries without overwriting the concurrent key', async () => {
  await withGit(async git => {
    git.race(); const result = await storage.mutate([{ key: 'cars24:icons', value: '[]' }], [], { 'cars24:icons': null }); assert.match(result.versions['cars24:icons'], /^[a-f0-9]{40}$/);
    assert.equal(git.calls.filter(c => c.path === 'git/refs/heads/main').length, 2);
    assert.equal((await storage.getMany(['other:key'])).values['other:key'], 'external');
  });
});
test('large compressed requests and responses preserve all bytes; failed writes never succeed', async () => {
  await withGit(async git => {
    const value = 'large-value-π'.repeat(15000); const plain = { operation: 'set', key: 'cars24:backups', value, expectedVersions: { 'cars24:backups': null } };
    const result = await call(storageRoute, request('POST', { encoding: 'gzip-base64', payload: gzipSync(JSON.stringify(plain)).toString('base64') })); assert.equal(result.statusCode, 200);
    const read = await call(storageRoute, request('POST', { operation: 'getMany', keys: ['cars24:backups'] })); assert.equal(read.body.encoding, 'gzip-base64'); assert.equal(decoded(read).values['cars24:backups'], value);
    git.fail(); const failed = await call(storageRoute, request('POST', { operation: 'set', key: 'failure', value: 'not-saved', expectedVersions: { failure: null } })); assert.equal(failed.statusCode, 502); assert(failed.body.error);
  });
});
