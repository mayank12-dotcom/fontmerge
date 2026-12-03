const { handler, method, originCheck, body, send, HttpError } = require('../lib/http');
const { session } = require('../lib/auth');
const storage = require('../lib/github-storage');
module.exports = handler(async (req, res) => {
  method(req, 'POST'); originCheck(req); session(req);
  const input = await body(req); let result;
  switch (input.operation) {
    case 'getMany': result = await storage.getMany(input.keys); break;
    case 'get': {
      const found = await storage.getMany([input.key]);
      if (!Object.hasOwn(found.values, input.key)) throw new HttpError(404, 'Storage key was not found.');
      result = { key: input.key, value: found.values[input.key], versions: found.versions }; break;
    }
    case 'list': result = await storage.list(); break;
    case 'set': result = await storage.mutate([{ key: input.key, value: input.value }], [], input.expectedVersions); result.key = input.key; result.value = input.value; break;
    case 'setMany': result = await storage.mutate(input.entries, [], input.expectedVersions); break;
    case 'delete': result = await storage.mutate([], [input.key], input.expectedVersions); result.key = input.key; result.deleted = true; break;
    default: throw new HttpError(400, 'Unknown storage operation.');
  }
  send(res, 200, result);
});
module.exports.config = { maxDuration: 60 };
