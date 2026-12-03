const { scryptSync, timingSafeEqual, createHmac, createHash } = require('node:crypto');
const { HttpError } = require('./http');
const COOKIE = 'fontmerge_admin';
const SESSION_SECONDS = 12 * 60 * 60;
function configuration() {
  const email = process.env.ADMIN_EMAIL;
  const passwordHash = process.env.ADMIN_PASSWORD_HASH;
  const secret = process.env.SESSION_SECRET;
  if (!email || !passwordHash || !secret || secret.length < 32 || !/^scrypt\$[a-f0-9]{32,128}\$[a-f0-9]{128}$/.test(passwordHash)) throw new HttpError(503, 'Authentication is not configured.');
  return { email: email.trim().toLowerCase(), passwordHash, secret };
}
function equal(a, b) { return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest()); }
function passwordMatches(password, config = configuration()) {
  if (typeof password !== 'string' || password.length < 1 || password.length > 1024) return false;
  const [, salt, expected] = config.passwordHash.split('$');
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(expected, 'hex'));
}
function verifyCredentials(email, password) {
  const config = configuration();
  const validPassword = passwordMatches(password, config);
  return typeof email === 'string' && email.length <= 254 && equal(email.trim().toLowerCase(), config.email) && validPassword;
}
function stamp(config) { return createHash('sha256').update(config.email + '\0' + config.passwordHash).digest('hex'); }
function issueSession() {
  const config = configuration(); const now = Math.floor(Date.now() / 1000);
  const token = Buffer.from(JSON.stringify({ email: config.email, role: 'admin', iat: now, exp: now + SESSION_SECONDS, version: stamp(config) })).toString('base64url');
  return token + '.' + createHmac('sha256', config.secret).update(token).digest('base64url');
}
function session(req) {
  const config = configuration();
  const cookie = (req.headers.cookie || '').split(';').map(c => c.trim()).find(c => c.startsWith(COOKIE + '='));
  if (!cookie) throw new HttpError(401, 'Sign in required.');
  const value = cookie.slice(COOKIE.length + 1); const parts = value.split('.');
  if (parts.length !== 2 || value.length > 2048) throw new HttpError(401, 'Session expired. Sign in again.');
  const expected = createHmac('sha256', config.secret).update(parts[0]).digest('base64url');
  if (!equal(parts[1], expected)) throw new HttpError(401, 'Session expired. Sign in again.');
  let data;
  try { data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); } catch { throw new HttpError(401, 'Session expired. Sign in again.'); }
  const now = Math.floor(Date.now() / 1000);
  if (data.role !== 'admin' || data.email !== config.email || data.version !== stamp(config) || !Number.isInteger(data.exp) || data.exp <= now || data.iat > now + 60 || data.exp - data.iat > SESSION_SECONDS) throw new HttpError(401, 'Session expired. Sign in again.');
  return { authenticated: true, email: data.email, role: data.role };
}
function cookie(req, token, clear = false) {
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
  return `${COOKIE}=${clear ? '' : token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${clear ? 0 : SESSION_SECONDS}${local ? '' : '; Secure'}`;
}
const attempts = new Map();
function attemptKey(req) { return req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket?.remoteAddress || 'unknown'; }
function resetRateLimit(req) { attempts.delete(attemptKey(req)); }
function rateLimit(req) {
  const key = attemptKey(req);
  const now = Date.now(); const last = attempts.get(key);
  if (!last || now - last.start > 15 * 60 * 1000) {
    if (attempts.size >= 10000) attempts.delete(attempts.keys().next().value);
    attempts.set(key, { start: now, count: 1 });
  }
  else if (++last.count > 20) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
  if (attempts.size > 10000) for (const [ip, value] of attempts) if (now - value.start > 15 * 60 * 1000) attempts.delete(ip);
}
module.exports = { configuration, verifyCredentials, passwordMatches, issueSession, session, cookie, rateLimit, resetRateLimit };
