const { handler, method, originCheck, body, send, HttpError } = require('../../lib/http');
const auth = require('../../lib/auth');
module.exports = handler(async (req, res) => {
  method(req, 'POST'); originCheck(req); auth.session(req); auth.rateLimit(req);
  const { password } = await body(req);
  if (!auth.passwordMatches(password)) throw new HttpError(403, 'Incorrect admin password.');
  auth.resetRateLimit(req);
  send(res, 200, { authorized: true });
});
