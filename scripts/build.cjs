const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'public');
fs.mkdirSync(output, {recursive:true});
for (const file of ['index.html','storage-client.js','reference.css','tokens.css']) {
  fs.copyFileSync(path.join(root,file),path.join(output,file));
}
fs.cpSync(path.join(root,'assets'),path.join(output,'assets'),{recursive:true});
console.log('Built FontMerge static files; storage records and server source excluded from public output.');
