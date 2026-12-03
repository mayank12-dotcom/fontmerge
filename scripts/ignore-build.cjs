const {spawnSync}=require('node:child_process');
const parent=spawnSync('git',['rev-parse','--verify','HEAD^'],{stdio:'ignore'});
if(parent.status!==0)process.exit(1);
const result=spawnSync('git',['diff','--quiet','HEAD^','HEAD','--','index.html','storage-client.js','reference.css','tokens.css','assets','api','lib','scripts/build.cjs','scripts/ignore-build.cjs','package.json','package-lock.json','vercel.json'],{stdio:'ignore'});
process.exit(result.status===0?0:1);
