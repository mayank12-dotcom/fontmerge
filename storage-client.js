(function () {
  'use strict';
  const cache = new Map();
  const versions = new Map();
  let operations = Promise.resolve();
  let writeFailure = null;

  function enqueue(operation) {
    const pending = operations.then(operation);
    operations = pending.catch(function () {});
    return pending;
  }

  function notifyFailure(error) {
    if (document.getElementById('storage-failure')) return;
    const alert = document.createElement('div');
    alert.id = 'storage-failure';
    alert.className = 'storage-failure';
    alert.setAttribute('role', 'alert');
    const message = document.createElement('span');
    message.textContent = error.status === 409
      ? 'The library changed in another session. Reload before saving again.'
      : 'GitHub storage request failed. ' + error.message;
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.textContent = 'Reload library';
    reload.addEventListener('click', () => window.location.reload());
    alert.append(message, reload);
    document.body.append(alert);
  }

  function base64(bytes) {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 32768) {
      binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + 32768));
    }
    return btoa(binary);
  }

  async function encode(body) {
    const json = JSON.stringify(body);
    if (new Blob([json]).size < 131072) return json;
    if (!window.CompressionStream) throw new Error('Use a browser with gzip support to save this library.');
    const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    const wire = JSON.stringify({encoding: 'gzip-base64', payload: base64(bytes)});
    if (wire.length > 4000000) throw new Error('This save exceeds the server transfer limit. Try a smaller import.');
    return wire;
  }

  async function decode(result) {
    if (result.encoding !== 'gzip-base64') return result;
    const bytes = Uint8Array.from(atob(result.payload), char => char.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(stream).text());
  }

  async function request(path, body, method) {
    const response = await fetch(path, {
      method: method || 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body === undefined ? {} : {'Content-Type': 'application/json'},
      body: body === undefined ? undefined : await encode(body)
    });
    let result;
    try { result = await decode(await response.json()); }
    catch (_) { throw new Error('The server returned an unreadable response.'); }
    if (!response.ok) {
      const error = new Error(result.error || 'Request failed (' + response.status + ').');
      error.status = response.status;
      if (response.status === 401 && path === '/api/storage') {
        window.dispatchEvent(new Event('fontmerge:unauthorized'));
      }
      throw error;
    }
    return result;
  }

  function validStorageResult(result) {
    if (!result || typeof result.values !== 'object' || !result.values || Array.isArray(result.values) ||
        typeof result.versions !== 'object' || !result.versions || Array.isArray(result.versions)) {
      throw new Error('The server returned an invalid storage response.');
    }
    return result;
  }

  function remember(result) {
    for (const [key, value] of Object.entries(result.values || {})) cache.set(key, value);
    for (const [key, version] of Object.entries(result.versions || {})) versions.set(key, version);
    return result;
  }

  async function readMany(keys) {
    const missing = Array.from(new Set(keys)).filter(key => !cache.has(key));
    async function batchRead(batch) {
      let result;
      try {result = validStorageResult(await request('/api/storage', {operation: 'getMany', keys: batch}));}
      catch (error) {
        if (error.status === 413 && batch.length > 1) {
          const middle = Math.ceil(batch.length / 2);
          await batchRead(batch.slice(0, middle));
          await batchRead(batch.slice(middle));
          return;
        }
        throw error;
      }
      for (const key of batch) {
        if (!Object.prototype.hasOwnProperty.call(result.versions, key) ||
            (result.versions[key] !== null && !/^[a-f0-9]{40}$/.test(result.versions[key])) ||
            ((result.versions[key] !== null) !== Object.prototype.hasOwnProperty.call(result.values, key)) ||
            (Object.prototype.hasOwnProperty.call(result.values, key) && typeof result.values[key] !== 'string')) {
          throw new Error('The server returned incomplete storage versions.');
        }
      }
      remember(result);
      for (const key of batch) if (!Object.prototype.hasOwnProperty.call(result.values, key)) cache.set(key, undefined);
    }
    for (let offset = 0; offset < missing.length; offset += 32) await batchRead(missing.slice(offset, offset + 32));
    return Object.fromEntries(keys.filter(key => cache.get(key) !== undefined).map(key => [key, cache.get(key)]));
  }

  function mutate(operation, entries, key) {
    const pending = enqueue(async function () {
      if (writeFailure) throw writeFailure;
      const keys = key === undefined ? entries.map(entry => entry.key) : [key];
      await readMany(keys);
      const expectedVersions = Object.fromEntries(keys.map(item => [item, versions.get(item) || null]));
      const result = await request('/api/storage', {operation, entries, key, expectedVersions});
      if (!result || !result.versions || typeof result.versions !== 'object' || Array.isArray(result.versions)) throw new Error('The server returned an invalid save response.');
      for (const item of keys) {
        if (!Object.prototype.hasOwnProperty.call(result.versions, item) ||
            (operation === 'delete' ? result.versions[item] !== null : !/^[a-f0-9]{40}$/.test(result.versions[item]))) {
          throw new Error('The server did not confirm every saved key.');
        }
      }
      remember(result);
      if (operation === 'delete') { cache.delete(key); versions.set(key, null); }
      else for (const entry of entries) cache.set(entry.key, entry.value);
      return result;
    });

    return pending.catch(function (error) {writeFailure = error; notifyFailure(error); throw error;});
  }

  window.fontmergeAuth = {
    login: (email, password) => request('/api/auth/login', {email, password}),
    session: () => request('/api/auth/session', undefined, 'GET'),
    logout: () => request('/api/auth/logout', {}),
    authorize: password => request('/api/auth/authorize', {password})
  };

  window.storage = {
    async get(key) {
      const values = await enqueue(() => readMany([key]));
      if (!Object.prototype.hasOwnProperty.call(values, key)) throw new Error('not found');
      return {key, value: values[key]};
    },
    getMany: keys => enqueue(() => readMany(keys)).catch(error => {notifyFailure(error); throw error;}),
    async set(key, value) {
      await mutate('setMany', [{key, value}]);
      return {key, value};
    },
    async setMany(entries) {
      if (entries.length) await mutate('setMany', entries);
      return true;
    },
    async delete(key) {
      await mutate('delete', undefined, key);
      return {key, deleted: true};
    },
    async list() {const result = await enqueue(() => request('/api/storage', {operation: 'list'})); if (!Array.isArray(result.keys)) throw new Error('The server returned an invalid key list.'); return result;},
    invalidate(key) {return enqueue(() => {cache.delete(key); versions.delete(key);});},
    clearCache() {cache.clear(); versions.clear(); writeFailure = null; document.getElementById('storage-failure')?.remove();}
  };
})();
