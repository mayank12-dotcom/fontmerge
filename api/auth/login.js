const { handler, method, originCheck, body, send, HttpError } = require('../../lib/http');
const auth = require('../../lib/auth');
module.exports = handler(async (req, res) => {
  method(req, 'POST'); originCheck(req); auth.rateLimit(req);
  const { email, password } = await body(req);
  if (!auth.verifyCredentials(email, password)) throw new HttpError(401, 'Invalid email or password.');
  auth.resetRateLimit(req);
  res.setHeader('Set-Cookie', auth.cookie(req, auth.issueSession()));
  send(res, 200, { authenticated: true, email: auth.configuration().email, role: 'admin' });
});
