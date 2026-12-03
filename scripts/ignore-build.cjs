const {spawnSync}=require('node:child_process');
const previous=process.env.VERCEL_GIT_PREVIOUS_SHA;
if(!previous||!/^[a-f0-9]{40}$/.test(previous))process.exit(1);
if(spawnSync('git',['cat-file','-e',previous+'^{commit}'],{stdio:'ignore'}).status!==0)process.exit(1);
const result=spawnSync('git',['diff','--quiet',previous,'HEAD','--','index.html','storage-client.js','reference.css','tokens.css','assets','api','lib','scripts/build.cjs','scripts/ignore-build.cjs','package.json','package-lock.json','vercel.json'],{stdio:'ignore'});
process.exit(result.status===0?0:1);
