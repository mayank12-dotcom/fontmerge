const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const handlers = {
  '/api/storage': require('../api/storage'),
  '/api/auth/login': require('../api/auth/login'),
  '/api/auth/session': require('../api/auth/session'),
  '/api/auth/logout': require('../api/auth/logout'),
  '/api/auth/authorize': require('../api/auth/authorize')
};
const mime = {'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2'};
http.createServer(async (req,res) => {
  const url = new URL(req.url, 'http://localhost');
  if (handlers[url.pathname]) return handlers[url.pathname](req,res);
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (!['index.html','storage-client.js','reference.css','tokens.css'].includes(file) && !/^assets\/[A-Za-z0-9_.-]+$/.test(file)) {res.writeHead(404);return res.end('Not found');}
  try {const content=await fs.readFile(path.join(root,file));res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(content);}
  catch {res.writeHead(404);res.end('Not found');}
}).listen(Number(process.env.PORT||8787),'127.0.0.1',()=>console.log('FontMerge development server listening on localhost:'+(process.env.PORT||8787)));
