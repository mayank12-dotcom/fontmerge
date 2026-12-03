const { handler, method, originCheck, send } = require('../../lib/http');
const auth = require('../../lib/auth');
module.exports = handler(async (req, res) => { method(req, 'POST'); originCheck(req); res.setHeader('Set-Cookie', auth.cookie(req, '', true)); send(res, 200, { ok: true }); });
