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
await page.goto('http://127.0.0.1:8765');await page.locator('.icon-card').first().waitFor();await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(500);
console.log('Weights',await page.evaluate(()=>Object.fromEntries(['.page-title','.nav-item','.metric-heading','.icon-card-labels>div:first-child','.brand-name'].map(s=>{let e=document.querySelector(s),c=getComputedStyle(e);return[s,{family:c.fontFamily,size:c.fontSize,weight:c.fontWeight,line:c.lineHeight}]}))));console.log('Typography',await page.locator('.page-title').evaluate(e=>({font:getComputedStyle(e).font,variation:getComputedStyle(e).fontVariationSettings,optical:getComputedStyle(e).fontOpticalSizing})));console.log('Loaded',await page.locator('.icon-card').count(),'cards');
console.log('Layout',await page.evaluate(()=>Object.fromEntries(['.sidebar','.topbar','.library-heading','.library-metrics','.catalog-controls','.icon-catalog','.icon-card'].map(s=>{let e=document.querySelector(s),r=e.getBoundingClientRect(),c=getComputedStyle(e);return [s,{x:r.x,y:r.y,width:r.width,height:r.height,font:c.fontFamily,bg:c.backgroundColor,radius:c.borderRadius,columns:c.gridTemplateColumns}]}))));
await page.locator('.icon-card').nth(1).hover();await page.screenshot({path:'/tmp/fontmerge-desktop.png'});
await page.getByRole('textbox',{name:'Search icons',exact:true}).fill('test-search-car');assert.equal(await page.locator('.icon-card').count(),1);console.log('PASS search filters 28 → 1');
await page.getByRole('textbox',{name:'Search icons',exact:true}).fill('');
await page.locator('.action-copy').click();assert.equal(await page.locator('.action-copy').getAttribute('aria-pressed'),'true');await page.locator('.icon-card-content').first().press('Enter');console.log('Selection',await page.locator('.sel-bar').innerText());await page.locator('.action-copy').click();
await page.locator('.action-delete').click();assert.equal(await page.locator('.action-delete').getAttribute('aria-pressed'),'true');await page.locator('.action-delete').click();console.log('PASS copy/delete selection toggles');
await page.locator('.action-import').click();console.log('Import gate', (await page.locator('body').innerText()).slice(-650));await page.keyboard.press('Escape');
// Dismiss existing admin gate through its explicit cancel button.
const cancel=page.getByRole('button',{name:/cancel/i});if(await cancel.count())await cancel.last().click();
await page.getByRole('textbox',{name:'Your name',exact:true}).fill('UI verification');
const downloadEvent=page.waitForEvent('download',{timeout:60000});await page.locator('.topbar .btn-primary').click();const download=await downloadEvent;await download.saveAs('/tmp/fontmerge-export.zip');console.log('PASS ZIP export',download.suggestedFilename(),fs.statSync('/tmp/fontmerge-export.zip').size,'bytes');
await page.getByRole('button',{name:'Discrepancies: 28. View',exact:true}).click();console.log('PASS discrepancies filter',await page.locator('.icon-card').count());await page.getByRole('button',{name:'Discrepancies: 28. View',exact:true}).click();
for(const w of [320,375,414,768]){await page.setViewportSize({width:w,height:998});await page.waitForTimeout(100);const m=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,max:Math.max(...Array.from(document.querySelectorAll('body *')).filter(e=>getComputedStyle(e).position!=='fixed').map(e=>e.getBoundingClientRect().right))}));console.log('Responsive',w,m);await page.screenshot({path:'/tmp/fontmerge-'+w+'.png'});}
console.log('PAGE ERRORS',JSON.stringify(errors));assert.equal(errors.length,0);
await browser.close();})();
