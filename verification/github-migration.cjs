const {chromium}=require('/Users/a39426/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const fs=require('node:fs');const assert=require('node:assert/strict');
let openedBrowser;
(async()=>{
 const credentials=JSON.parse(fs.readFileSync(0,'utf8'));
 const base=process.argv[2]||'http://127.0.0.1:8787';const origin=new URL(base).origin;
 const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 openedBrowser=browser;
 const context=await browser.newContext({viewport:{width:1280,height:998},acceptDownloads:true});
 if(credentials.bypassFile){const bypass=JSON.parse(fs.readFileSync(credentials.bypassFile,'utf8')).bypass;await context.route(origin+'/**',route=>route.continue({headers:{...route.request().headers(),'x-vercel-protection-bypass':bypass}}));}
 const page=await context.newPage();page.setDefaultTimeout(120000);const errors=[],supabase=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('.supabase.co'))supabase.push(r.url());});
 await page.goto(base);await page.getByRole('textbox',{name:'Email',exact:true}).waitFor();
 const unsigned=await page.evaluate(async()=>{const r=await fetch('/api/storage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'list'})});return r.status;});assert.equal(unsigned,401);console.log('PASS unsigned storage access rejected');
 await page.getByRole('textbox',{name:'Email',exact:true}).fill(credentials.email);await page.getByRole('textbox',{name:'Password',exact:true}).fill('wrong-password-for-verification');await page.getByRole('button',{name:/Sign in/}).click();await page.getByText('Invalid email or password.',{exact:true}).waitFor();
 await page.getByRole('textbox',{name:'Password',exact:true}).fill(credentials.password);await page.getByRole('button',{name:/Sign in/}).click();await page.locator('.icon-card').nth(924).waitFor();console.log('PASS server-authenticated login and Cars24 925 icons');
 for(const [id,count] of [['carsinfo',925],['vehicleinfo',925],['cars24',925]]){
  await page.locator('.company-pill select').selectOption(id);await page.waitForFunction(n=>document.querySelectorAll('.icon-card').length===n,count);await page.waitForFunction(()=>!document.querySelector('.storage-failure'));console.log('PASS library '+id+': '+count+' icons');
 }
 for(const name of ['Library','Upload','Audit Log','Backups','Settings']){const tab=page.locator('.sidebar').getByRole('button',{name,exact:true});await tab.click();assert.equal(await tab.getAttribute('aria-current'),'page');}
 await page.locator('.sidebar').getByRole('button',{name:'Library',exact:true}).click();console.log('PASS five navigation screens');
 const legacy=await page.evaluate(async()=>JSON.parse((await window.storage.get('team-bhp:ff_chunk_0')).value).length);assert.equal(legacy,2);console.log('PASS two legacy Team BHP icons retained in storage');
 const backupBytes=await page.evaluate(async()=>{const value=await window.storage.get('cars24:backups');return new TextEncoder().encode(value.value).length;});assert(backupBytes>4000000);console.log('PASS large backup round trip: '+backupBytes+' bytes');
 const key='migration-verification:'+Date.now();
 const committed=await page.evaluate(async key=>{await window.storage.set(key,'first');const read=await window.storage.get(key);return read.value;},key);assert.equal(committed,'first');
 const conflict=await page.evaluate(async key=>{const response=await fetch('/api/storage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'setMany',entries:[{key,value:'stale'}],expectedVersions:{[key]:'0'.repeat(40)}})});return response.status;},key);assert.equal(conflict,409);await page.evaluate(key=>window.storage.delete(key),key);console.log('PASS actual GitHub write/read/delete and stale-write rejection');
 await page.getByRole('textbox',{name:'Your name',exact:true}).fill('Migration verification');
 const downloadEvent=page.waitForEvent('download',{timeout:180000});await page.locator('.topbar .btn-primary').click();const download=await downloadEvent;await download.saveAs('/private/tmp/fontmerge-migration/verified-export.zip');assert(fs.statSync('/private/tmp/fontmerge-migration/verified-export.zip').size>0);console.log('PASS actual font ZIP export: '+download.suggestedFilename());
 if(credentials.testUpload){
  await page.locator('.sidebar').getByRole('button',{name:'Upload',exact:true}).click();await page.locator('input[type=file][accept=".svg"]').setInputFiles({name:'icon-migration-check-outline.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></svg>')});
  const merge=page.getByRole('button',{name:/Merge 1 icon into library/});await merge.waitFor();await merge.click();
  await page.getByRole('button',{name:/Download ZIP \(926\)/}).waitFor();await page.waitForFunction(()=>!Array.from(document.querySelectorAll('.topbar button')).some(b=>/Syncing/.test(b.textContent)));
  await page.reload();await page.locator('.icon-card').nth(925).waitFor();console.log('PASS SVG upload persisted to GitHub and survives reload (preview only)');
 }
 assert.deepEqual(supabase,[]);assert.deepEqual(errors,[]);assert.equal(await page.locator('.storage-failure').count(),0);console.log('PASS no Supabase requests; PAGE ERRORS []');
 await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('button',{name:/Sign in/}).waitFor();console.log('PASS sign-out ends session');await browser.close();
})().catch(async error=>{console.error(error);if(openedBrowser)await openedBrowser.close();process.exitCode=1;});
