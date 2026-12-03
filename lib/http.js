const { gzipSync, gunzipSync } = require('node:zlib');
const WIRE_LIMIT = 4 * 1024 * 1024;
const DECODED_LIMIT = 96 * 1024 * 1024;
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function originCheck(req) {
  const origin = req.headers.origin;
  let parsed;
  try { parsed = new URL(origin); } catch { throw new HttpError(403, 'Same-origin request required.'); }
  const host = req.headers.host;
  if (!host || parsed.host !== host || !['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(403, 'Same-origin request required.');
  if (parsed.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) throw new HttpError(403, 'HTTPS required.');
}
async function body(req) {
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) throw new HttpError(415, 'Send application/json.');
  let value = req.body;
  if (value === undefined) {
    let size = 0; const chunks = [];
    for await (const chunk of req) { size += chunk.length; if (size > WIRE_LIMIT) throw new HttpError(413, 'Request exceeds 4 MiB.'); chunks.push(chunk); }
    value = Buffer.concat(chunks).toString('utf8');
  }
  try {
    if (Buffer.isBuffer(value)) value = value.toString('utf8');
    if (typeof value === 'string') { if (Buffer.byteLength(value) > WIRE_LIMIT) throw new HttpError(413, 'Request exceeds 4 MiB.'); value = JSON.parse(value); }
    else if (Buffer.byteLength(JSON.stringify(value)) > WIRE_LIMIT) throw new HttpError(413, 'Request exceeds 4 MiB.');
    if (value && value.encoding === 'gzip-base64') {
      if (typeof value.payload !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value.payload)) throw new Error('Invalid encoding');
      value = JSON.parse(gunzipSync(Buffer.from(value.payload, 'base64'), { maxOutputLength: DECODED_LIMIT }).toString('utf8'));
    }
  } catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, 'Invalid JSON or compressed payload.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'JSON object required.');
  return value;
}
function send(res, status, value) {
  let encoded = JSON.stringify(value);
  if (Buffer.byteLength(encoded) > 128 * 1024) encoded = JSON.stringify({ encoding: 'gzip-base64', payload: gzipSync(encoded).toString('base64') });
  if (Buffer.byteLength(encoded) > WIRE_LIMIT) { status = 413; encoded = JSON.stringify({ error: 'Response exceeds 4 MiB. Request fewer keys.' }); }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(encoded);
}
function handler(fn) {
  return async function route(req, res) {
    try { await fn(req, res); } catch (error) {
      if (!res.writableEnded) send(res, error.status || 500, { error: error.status ? error.message : 'Storage service failed. Retry or contact the administrator.' });
    }
  };
}
function method(req, allowed) { if (req.method !== allowed) throw new HttpError(405, 'Method not allowed.'); }
module.exports = { HttpError, originCheck, body, send, handler, method };
