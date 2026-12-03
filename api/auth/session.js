const { handler, method, send } = require('../../lib/http');
const auth = require('../../lib/auth');
module.exports = handler(async (req, res) => { method(req, 'GET'); send(res, 200, auth.session(req)); });
