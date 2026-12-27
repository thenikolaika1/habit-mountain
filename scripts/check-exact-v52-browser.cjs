/* Compare the original design with the candidate using disposable state.
 * ORIGINAL_ROOT points at the original v52 checkout; ROOT defaults to this checkout.
 * All screenshots are actual Chromium renders, never real user data. */
const assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'), http = require('node:http');
const { chromium } = require('playwright');
const { PNG } = require('pngjs'); // test-only decoder; no application dependency
const old = path.resolve(process.env.ORIGINAL_ROOT), root = path.resolve(process.env.ROOT || path.join(__dirname, '..'));
const output = path.resolve(process.env.SCREENSHOT_DIR || '/tmp/hm-exact/screens');
const seed = {schemaVersion:3,meta:{onboardingCompleted:true,firstAscentStart:'2026-12-01',lastSeenMonth:'2026-12',settings:{theme:'light',notificationsEnabled:false,defaultUnit:'раз'}},habits:[
 {id:'read',name:'Чтение',type:'numeric',unit:'стр',color:'#7a5cd6',icon:'📚',createdAt:'2026-12-01T12:00:00Z',archived:false},
 {id:'walk',name:'Прогулка',type:'boolean',unit:'',color:'#2f9e6e',icon:'🌱',createdAt:'2026-12-01T12:00:00Z',archived:false}],
 entries:{read:{'2026-12-26':[2,3],'2026-12-27':7},walk:{'2026-12-26':true}}};
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml'};
const dirs = {v52:old,candidate:root,...process.env.PUBLISHED_ROOT?{v55:path.resolve(process.env.PUBLISHED_ROOT)}:{}};
const server=http.createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://localhost'),parts=url.pathname.split('/'),dir=dirs[parts[1]],file=path.resolve(dir,parts.slice(2).join('/')||'index.html');
 if(!file.startsWith(dir+'/'))throw Error('outside root');
 res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.setHeader('Cache-Control','no-store');res.end(await fs.readFile(file));
 }catch{res.writeHead(404).end()}});
(async()=>{
 let failures=0;
 for(const file of await fs.readdir(path.join(old,'css'))){
  const equal=(await fs.readFile(path.join(old,'css',file))).equals(await fs.readFile(path.join(root,'css',file)));
  console.log(equal?'PASS':'FAIL','original CSS exact:',file);if(!equal)failures++;
 }
 if(process.env.CSS_ONLY){process.exitCode=failures?1:0;return}
 await fs.mkdir(output,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
 const routes=[['progress','progress','Прогресс'],['habits','habits','Привычки'],['habit','habits/read','Чтение'],['challenges','challenges','Испытай себя!'],['achievements','achievements','Достижения'],['settings','settings','Настройки']];
 const summaries=[];
 try{
 for(const width of (process.env.WIDTHS||"320,375,390,430").split(",").map(Number))for(const theme of ['light','dark'])for(const version of Object.keys(dirs)){
 const ctx=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,timezoneId:'UTC',reducedMotion:'reduce',colorScheme:theme,serviceWorkers:'block'});
 await ctx.route('https://**',r=>r.abort());
 const p=await ctx.newPage();p.setDefaultTimeout(8000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.clock.setFixedTime(new Date('2026-12-27T12:00:00Z'));
 await ctx.addInitScript(({seed,theme})=>{if(!localStorage.getItem('habit-mountain:v1')){seed.meta.settings.theme=theme;localStorage.setItem('habit-mountain:v1',JSON.stringify(seed))}},{seed,theme});
 const base='http://127.0.0.1:'+server.address().port+'/'+version+'/';
 for(const [name,route,heading] of routes){
  await p.goto(base+'#/'+route);await p.getByRole('heading',{name:heading,exact:true,level:1}).waitFor();await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))});
  await p.waitForTimeout(200);
  const stats=await p.evaluate(()=>({width:document.documentElement.scrollWidth,missing:[...document.images].filter(i=>i.complete&&i.naturalWidth===0).length,heading:document.querySelector('.view h1').textContent,banner:(()=>{const img=document.querySelector('.achievements-banner img');if(!img)return null;const r=img.getBoundingClientRect();return {src:img.getAttribute('src'),x:r.x,y:r.y,width:r.width,height:r.height}})(),nav:[...document.querySelectorAll('.tab-item')].map(e=>({text:e.innerText,style:getComputedStyle(e).fontSize}))}));
  if(version==='candidate'){assert.equal(await p.locator('#progress-today-jump').count(),0);assert.equal(await p.locator('#cal-current').count(),0);assert.equal(await p.evaluate(()=>document.documentElement.dataset.theme),theme);assert.ok(stats.width<=width);assert.equal(stats.missing,0)}
  if(width===390){await p.screenshot({path:path.join(output,version+'-'+theme+'-'+name+'.png'),animations:'disabled'});if(name==='progress'||name==='settings'){await p.locator('#view-container').evaluate(e=>e.scrollTop=e.scrollHeight);await p.waitForTimeout(150);await p.screenshot({path:path.join(output,version+'-'+theme+'-'+name+'-bottom.png'),animations:'disabled'})}}
  summaries.push({version,theme,width,name,...stats});console.log('PASS',version,theme,width,name,JSON.stringify(stats));
 }
 if(width===390){
  await p.goto(base+'#/habits');await p.locator('#add-habit-fab').click();await p.locator('.modal-sheet').waitFor();await p.waitForTimeout(300);await p.screenshot({path:path.join(output,version+'-'+theme+'-modal.png'),animations:'disabled'});await p.keyboard.press('Escape');
  await p.goto(base+'#/settings');await p.locator('#replay-onboarding-btn').click();await p.locator('.onboarding-welcome').waitFor();await p.waitForTimeout(300);await p.screenshot({path:path.join(output,version+'-'+theme+'-onboarding.png'),animations:'disabled'});
  if(version==='candidate'){
   await p.locator('#onboarding-welcome-skip-btn').click();
   await p.locator('.tab-item[href="#/habits"]').click();
   await p.locator('#habit-search').fill('Чтение');assert.equal(await p.locator('.habit-card').count(),1);
   await p.locator('.habit-card').first().click();await p.locator('.day-pill').first().waitFor();
   const title=await p.locator('.calendar-title').innerText();
   await p.locator('#cal-prev').click();assert.notEqual(await p.locator('.calendar-title').innerText(),title);
   assert.equal(await p.locator('#cal-current').count(),0);
   await p.locator('#cal-next').click();assert.equal(await p.locator('.calendar-title').innerText(),title);
   await p.locator('.tab-item[href="#/challenges"]').click();await p.locator('.challenge-card').first().click();await p.locator('.modal-sheet').waitFor();await p.locator('.modal-close').click();
   await p.locator('.tab-item[href="#/achievements"]').click();await p.locator('.view h1').filter({hasText:'Достижения'}).waitFor();
   const achievement=p.locator('.achievement-tile').first();if(await achievement.count()){await achievement.click();await p.locator('.modal-sheet').waitFor();await p.locator('.modal-close').click()}
   await p.locator('.tab-item[href="#/progress"]').click();await p.locator('.calendar-day[data-date-key="2026-12-26"]').click();await p.locator('.modal-sheet').waitFor();await p.locator('.modal-close').click();
   await p.locator('.tab-item[href="#/settings"]').click();await p.locator('#default-unit-trigger').click();await p.locator('.settings-dropdown-option').first().click();
   const opposite=theme==='light'?'dark':'light';await p.locator('#theme-picker [data-value="'+opposite+'"]').click();assert.equal(await p.evaluate(()=>document.documentElement.dataset.theme),opposite);
   console.log('PASS original pointer interactions and theme switch',theme);
  }
 }
 assert.deepEqual(errors,[]);await ctx.close();
 }
 }finally{await browser.close();server.close()}
 await fs.writeFile(path.join(output,'results.json'),JSON.stringify(summaries,null,2));
 if((process.env.WIDTHS||"320,375,390,430").split(",").includes("390")){
  for(const theme of ['light','dark'])for(const name of ['progress','habits','habit','challenges','achievements','settings','progress-bottom','modal','onboarding']){
   const a=await fs.readFile(path.join(output,'v52-'+theme+'-'+name+'.png'));
   const b=await fs.readFile(path.join(output,'candidate-'+theme+'-'+name+'.png'));
   if(a.equals(b)){console.log('PASS identical rendered PNG',theme,name);continue}
   if(name==='achievements'){
    // Chromium's JPEG downsampling can vary by decode/cache path. Require
    // identical source asset and geometry, exact pixels outside that photo,
    // and only minute per-channel differences inside it.
    const values=summaries.filter(x=>x.width===390&&x.theme===theme&&x.name===name);
    const original=values.find(x=>x.version==='v52').banner, candidate=values.find(x=>x.version==='candidate').banner;
    assert.deepEqual(candidate,original);
    const asset=original.src.replace(/^.\//,'');
    assert.ok((await fs.readFile(path.join(old,asset))).equals(await fs.readFile(path.join(root,asset))));
    const aa=PNG.sync.read(a),bb=PNG.sync.read(b);assert.equal(aa.width,bb.width);assert.equal(aa.height,bb.height);
    let sum=0,max=0,outside=0;
    for(let y=0;y<aa.height;y++)for(let x=0;x<aa.width;x++)for(let c=0;c<4;c++){
     const k=(y*aa.width+x)*4+c,delta=Math.abs(aa.data[k]-bb.data[k]);sum+=delta;max=Math.max(max,delta);
     if(delta&&(x<Math.floor(original.x)||x>=Math.ceil(original.x+original.width)||y<Math.floor(original.y)||y>=Math.ceil(original.y+original.height)))outside++;
    }
    const mean=sum/aa.data.length;const matched=outside===0&&max<=16&&mean<=0.35;
    console.log(matched?'PASS':'FAIL','same achievement photo, decode variation only',theme,{outside,max,mean});if(!matched)failures++;
   }else{console.log('FAIL identical rendered PNG',theme,name);failures++;}
  }
 }
 if(failures)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
