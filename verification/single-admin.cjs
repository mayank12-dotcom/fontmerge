const {chromium}=require('/Users/a39426/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const fs=require('fs');const assert=require('assert');const path=require('path');
(async()=>{
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const page=await browser.newPage({viewport:{width:1280,height:998},acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
const credentials=JSON.parse(fs.readFileSync(0,'utf8'));
page.setDefaultTimeout(15000);
const svg=fs.readFileSync(path.join(__dirname,'../assets/bug.svg'),'utf8');
const icons=Array.from({length:28},(_,i)=>({id:'fixture-'+i,name:i===27?'test-search-car':'icon-pie-chart-filled',svgContent:svg,uploadedBy:'username',codepoint:0xe900+i,createdAt:'2026-10-16T00:00:00Z'}));
const fixture={'cars24:icons':icons,'vehicleinfo:icons':icons,'carsinfo:icons':[], 'cars24:backups':Array.from({length:5},(_,i)=>({id:'backup-'+i,createdAt:'2026-10-16T00:00:00Z',iconCount:28,triggeredBy:'username',reason:'Test fixture',icons})), 'cars24:logs':[{id:'log1',action:'upload',timestamp:'2026-10-16T00:00:00Z',user:'username',details:'Test fixture'},{id:'log2',action:'upload',timestamp:'2026-10-16T00:00:00Z',user:'username',details:'Test fixture'}]};
await page.route('https://*.supabase.co/**',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(req.method()!=='GET') return route.fulfill({status:200,contentType:'application/json',body:'[]'});
 const f=url.searchParams.get('key');let keys=f?.startsWith('in.(')?f.slice(4,-1).split(',').map(decodeURIComponent):f?.startsWith('eq.')?[f.slice(3)]:[];
 return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(keys.filter(k=>k in fixture).map(key=>({key,value:JSON.stringify(fixture[key])})))});
});
await page.goto(process.argv[2] || 'http://127.0.0.1:8765');
for (const email of credentials.rejectedEmails) {
 await page.getByRole('textbox',{name:'Email',exact:true}).fill(email);
 await page.getByRole('textbox',{name:'Password',exact:true}).fill(credentials.password);
 await page.getByRole('button',{name:/Sign in/}).click();
 await page.getByText('Invalid email or password.',{exact:true}).waitFor();
 assert.equal(await page.locator('.sidebar').count(),0);
}
console.log('PASS previous and normal-account logins rejected');
await page.getByRole('textbox',{name:'Email',exact:true}).fill(credentials.email);
await page.getByRole('textbox',{name:'Password',exact:true}).fill('incorrect-test-password');
await page.getByRole('button',{name:/Sign in/}).click();await page.getByText('Invalid email or password.',{exact:true}).waitFor();
console.log('PASS incorrect admin password rejected');
await page.getByRole('textbox',{name:'Password',exact:true}).fill(credentials.password);
await page.getByRole('button',{name:/Sign in/}).click();await page.locator('.sidebar').waitFor();
await page.locator('.icon-card').first().waitFor();
console.log('PASS requested admin login opens library');
for(const name of ['Library','Upload','Audit Log','Backups','Settings']) {
 const tab=page.locator('.sidebar').getByRole('button',{name,exact:true});await tab.click();assert.equal(await tab.getAttribute('aria-current'),'page');
}
await page.locator('.sidebar').getByRole('button',{name:'Library',exact:true}).click();assert.equal(await page.locator('.icon-card').count(),28);
console.log('PASS all five navigation screens and library fixture retained');
for(const selector of ['.action-copy','.action-delete']) {await page.locator(selector).click();assert.equal(await page.locator(selector).getAttribute('aria-pressed'),'true');await page.locator(selector).click();}
console.log('PASS copy and delete selection available');
await page.locator('.action-import').click();await page.locator('input[type=password]').fill(credentials.password);
const file=page.waitForEvent('filechooser');await page.getByRole('button',{name:'Confirm',exact:true}).click();await file;
console.log('PASS admin password authorizes import picker');
await page.getByRole('textbox',{name:'Your name',exact:true}).fill('UI verification');
const downloadEvent=page.waitForEvent('download',{timeout:60000});await page.locator('.topbar .btn-primary').click();const download=await downloadEvent;
await download.saveAs('/tmp/fontmerge-single-admin-export.zip');assert(fs.statSync('/tmp/fontmerge-single-admin-export.zip').size>0);
console.log('PASS actual font ZIP exported');
await page.reload();await page.locator('.sidebar').waitFor();console.log('PASS admin session survives reload');
assert.deepEqual(errors,[]);console.log('PAGE ERRORS []');await browser.close();})();
