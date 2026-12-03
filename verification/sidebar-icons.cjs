const {chromium}=require('/Users/a39426/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const fs=require('fs');const assert=require('assert');const path=require('path');
(async()=>{
const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const page=await browser.newPage({viewport:{width:1280,height:998},acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.addInitScript(()=>sessionStorage.setItem('ff_auth','1'));
const svg=fs.readFileSync(path.join(__dirname,'../assets/bug.svg'),'utf8');
const icons=Array.from({length:28},(_,i)=>({id:'fixture-'+i,name:i===27?'test-search-car':'icon-pie-chart-filled',svgContent:svg,uploadedBy:'username',codepoint:0xe900+i,createdAt:'2026-10-16T00:00:00Z'}));
const fixture={'cars24:icons':icons,'vehicleinfo:icons':icons,'carsinfo:icons':[], 'cars24:backups':Array.from({length:5},(_,i)=>({id:'backup-'+i,createdAt:'2026-10-16T00:00:00Z',iconCount:28,triggeredBy:'username',reason:'Test fixture',icons})), 'cars24:logs':[{id:'log1',action:'upload',timestamp:'2026-10-16T00:00:00Z',user:'username',details:'Test fixture'},{id:'log2',action:'upload',timestamp:'2026-10-16T00:00:00Z',user:'username',details:'Test fixture'}]};
await page.route('https://*.supabase.co/**',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(req.method()!=='GET') return route.fulfill({status:200,contentType:'application/json',body:'[]'});
 const f=url.searchParams.get('key');let keys=f?.startsWith('in.(')?f.slice(4,-1).split(',').map(decodeURIComponent):f?.startsWith('eq.')?[f.slice(3)]:[];
 return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(keys.filter(k=>k in fixture).map(key=>({key,value:JSON.stringify(fixture[key])})))});
});
await page.goto(process.argv[2] || 'http://127.0.0.1:8765');await page.locator('.icon-card').first().waitFor();await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(500);
const expected=[['Library','total'],['Upload','import'],['Audit Log','audit'],['Backups','archive'],['Settings','settings']];
for(const [label,asset] of expected){
 const tab=page.locator('.sidebar').getByRole('button',{name:label,exact:true});
 const img=tab.locator('img');
 assert.equal(await img.getAttribute('src'),'assets/'+asset+'.svg');
 assert(await img.evaluate(i=>i.complete&&i.naturalWidth>0));
 await tab.click();assert.equal(await tab.getAttribute('aria-current'),'page');
 console.log('PASS '+label+' uses '+asset+' icon and opens original tab');
}
await page.locator('.sidebar').getByRole('button',{name:'Library',exact:true}).click();assert.equal(await page.locator('.icon-card').count(),28);
await page.locator('.sidebar').screenshot({path:'/tmp/fontmerge-sidebar-icons.png'});
assert.deepEqual(errors,[]);console.log('PASS library fixture unchanged: 28 icons');console.log('PAGE ERRORS []');await browser.close();})();
