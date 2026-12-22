// Local-only presentation fixture for both actual frontends. No live credentials or network calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import http from 'node:http';import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const facility=false;
const api=facility?'http://127.0.0.1:4497':'http://localhost:5000';
let server;let app=process.env.FACILITY_FIXTURE_ORIGIN||'http://localhost:3504';
if(!facility){const root=path.resolve('out');server=http.createServer((req,res)=>{const pathname=new URL(req.url,'http://localhost').pathname;let file=path.resolve(root,'.'+pathname+(path.extname(pathname)?'':'.html'));if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.woff2':'font/woff2'};res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res)});await new Promise(r=>server.listen(0,'127.0.0.1',r));app='http://127.0.0.1:'+server.address().port;}
const id=n=>['fad00000','0000','4000','8000',String(n).padStart(12,'0')].join('-');
const [estateId,homeId,actor,technician,resident,requestId,threadId,oyiThread]=Array.from({length:8},(_,i)=>id(i+1));
const permissions=['estates.read','homes.read','devices.read','devices.control','services.read','support.read','maintenance.read','cameras.view','visitors.manage','wallets.read','community.read','notifications.read','community.write'];
const user={id:facility?technician:resident,role:facility?'estate_admin':'resident',estate_id:estateId,home_id:facility?null:homeId,full_name:'Fixture User',permissions,onboarding_complete:true,exp:2000000000};
const token=['{}',JSON.stringify(user),'fixture-no-signature'].map(v=>Buffer.from(v).toString('base64url')).join('.');
const estate={id:estateId,name:'Fixture Estate'},home={id:homeId,name:'Fixture Home',estate_id:estateId};
const detail={id:requestId,title:'Fixture leaking tap',status:'accepted',priority:'medium',estate_id:estateId,home_id:homeId,resident_id:resident,assigned_to:technician,created_at:'2026-01-02T08:00:00Z',technician:{id:technician,display_name:'Fixture Technician',role:'maintenance_operator',verified:true},communication:{can_accept:false,can_message:true,can_call:true}};
const card={type:'maintenance_request',version:1,request_id:requestId,estate_id:estateId,home_id:homeId,title:detail.title,status:detail.status,priority:detail.priority,observed_at:'2026-01-02T08:15:00Z',contact:{id:technician,name:'Fixture Technician',role:'maintenance_operator',specialization:'Plumbing',avatar_url:null,verified:true},contact_state:'verified',appointment:{status:'confirmed',starts_at:'2026-01-02T09:00:00Z',ends_at:'2026-01-02T10:00:00Z'},appointment_state:'confirmed',communication:{message:true,call:true}};
const table={type:"record_list",title:"Operational report",columns:[{key:"id",label:"ID"},{key:"record",label:"Record"},{key:"status",label:"Status"},{key:"owner",label:"Owner"},{key:"updated",label:"Checked"}],rows:[{id:id(42),record:"Fixture tap",status:"Accepted",owner:"Fixture Technician",updated:"Today"}],total_count:5};
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BINARY});
try{for(const width of [320,390,1440]){
 const ctx=await browser.newContext({viewport:{width,height:844},colorScheme:width===390?'dark':'light',hasTouch:width<1024,serviceWorkers:'block'});const requests=[];let change=false;
 if(facility){await ctx.addCookies([{name:'oyi_facility_token',value:token,url:app}]);await ctx.addInitScript(t=>localStorage.setItem('oyi_facility_token',t),token)}else await ctx.addInitScript(({user,token})=>{if(!localStorage.getItem('oyi_consumer_token_ls')){localStorage.setItem('oyi_consumer_token_ls',token);localStorage.setItem('oyi_consumer_user_ls',JSON.stringify(user))}},{user,token});
 await ctx.routeWebSocket('**/*',socket=>{if(new URL(socket.url()).hostname!==new URL(api).hostname)return socket.close();socket.send('0{"sid":"fixture","upgrades":[],"pingInterval":25000,"pingTimeout":20000}');socket.onMessage(frame=>{if(frame.startsWith('40'))socket.send('40{"sid":"fixture"}');if(frame==='2')socket.send('3')})});
 await ctx.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin===app)return route.continue();if(u.origin!==api)return route.abort();const headers={'access-control-allow-origin':app,'access-control-allow-credentials':'true','access-control-allow-headers':'*','access-control-allow-methods':'GET, POST, OPTIONS'};if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});let data={ok:true,data:[],items:[]};const p=u.pathname;requests.push([req.method(),p]);
 if(p.startsWith('/me/context')){const context={actor_id:user.id,surface:facility?'facility':'consumer',estate_id:estateId,home_id:facility?null:homeId,role:user.role,permissions,estate,home:facility?null:home,available_homes:[home],available_estates:[estate]};data={context,user,estate,home,estate_id:estateId,home_id:homeId,available_homes:[home],available_estates:[estate]};}
 else if(p==='/oyi/runtime/conversation'&&req.method()==='POST')data={ok:true,response:{id:id(30),thread_id:oyiThread,reply:'Here is your maintenance request.',message:'Here is your maintenance request.',display_mode:'detail',presentation_policy:{primary:'detail'},cards:[card,table],persistence_saved:true,execution:{status:'read_only'}}};
 else if(p===`/oyi/runtime/maintenance/${requestId}/card`)data={card};
 else if(p==='/oyi/threads')data={ok:true,threads:[]};
 else if(p===`/oyi/threads/${oyiThread}/messages`)data={ok:true,thread:{id:oyiThread,title:'Fixture maintenance',surface:facility?'facility':'consumer',estate_id:estateId,home_id:facility?null:homeId},messages:[{id:id(29),role:'user',content:'Who is handling the leaking tap?',created_at:'2026-01-02T08:14:00Z'},{id:id(30),role:'assistant',content:'Here is your maintenance request.',cards:[card,table],metadata:{display_mode:'detail',presentation_policy:{primary:'detail'},persistence_saved:true},created_at:'2026-01-02T08:15:00Z'}]};
 else if(p==='/facility/maintenance')data={requests:[change?{...detail,assigned_to:id(99)}:detail]};
 else if(p.startsWith('/maintenance/')&&p.endsWith('/detail'))data={request:change?{...detail,technician:{...detail.technician,id:id(99)}}:detail,items:[]};
 else if(p===`/maintenance/${requestId}`)data={request:change?{...detail,technician:{...detail.technician,id:id(99)}}:detail,items:[]};
 else if(p==='/maintenance'||p==='/maintenance/my'||p==='/maintenance/my-tickets')data={requests:[detail],tickets:[detail],items:[detail]};
 else if(p.endsWith('/communication/thread')){assert.equal(p,facility?`/facility/maintenance/${requestId}/communication/thread`:`/maintenance/${requestId}/communication/thread`);data={thread_id:threadId,estate_id:estateId,home_id:homeId,request_id:requestId};}
 else if(p==='/messages/inbox')data={threads:[{id:threadId,estate_id:estateId,home_id:homeId,kind:'maintenance',peer:{id:facility?resident:technician,full_name:'Fixture contact'},context:{kind:'maintenance',request_id:requestId,title:detail.title,contact_state:'active'}}]};
 else if(p==='/facility/estate-structure')data={estate,buildings:[],homes:[home],summary:{},sources:{memberships:'available'}};
 else if(p==='/facility/estates')data={estates:[estate]};else if(p==='/facility/overview')data={estate_id:estateId,estate};
 else if(p.endsWith('/users'))data={users:[]};else if(p.endsWith('/rooms'))data={rooms:[],home};
 await route.fulfill({json:data,headers})});
 await ctx.addInitScript(()=>{
  window.__replyTest={copied:null,spoken:null,cancels:0};
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__replyTest.copied=text}}});
  if(!window.SpeechSynthesisUtterance)window.SpeechSynthesisUtterance=class{constructor(text){this.text=text}};
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{speak(utterance){window.__replyTest.spoken=utterance.text},cancel(){window.__replyTest.cancels++}}});
 });
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(18000);await page.goto(app+(facility?'/home':'/ai'));
 const input=page.getByRole('textbox',{name:'Message Oyi',exact:true});await input.waitFor();await input.fill('Who is handling the leaking tap?');await page.getByRole('button',{name:'Send message',exact:true}).click();
 const rendered=page.getByRole('article',{name:'Maintenance request'});try{await rendered.waitFor()}catch(e){console.log({requests,errors,text:(await page.locator("body").innerText()).slice(0,2200)});throw e;}try{await rendered.getByText('Fixture Technician',{exact:true}).waitFor();await rendered.getByText('Confirmed visit',{exact:true}).waitFor()}catch(e){console.log({cardCount:await rendered.count(),text:(await page.locator("body").innerText()).slice(0,2500),requests,errors});await page.screenshot({path:"/tmp/oyi-maint-card-diagnostic.png"});throw e;}
 const bounds=await rendered.boundingBox();assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=width+1);
 assert.ok(await rendered.getByText('Fixture Technician',{exact:true}).isVisible());
 if(width<1024){
  const reply=page.locator('.oyi-mobile-reply-text');await reply.waitFor();
  assert.equal(await page.getByRole('button',{name:'Copy Oyi response',exact:true}).count(),0);
  const open=async()=>{await reply.dispatchEvent('pointerdown',{pointerType:'touch',isPrimary:true,clientX:40,clientY:40});await page.getByRole('dialog',{name:'Response actions'}).waitFor();await reply.dispatchEvent('pointerup',{pointerType:'touch',isPrimary:true})};
  await reply.dispatchEvent('pointerdown',{pointerType:'touch',isPrimary:true,clientX:40,clientY:40});
  await reply.dispatchEvent('pointermove',{pointerType:'touch',isPrimary:true,clientX:40,clientY:65});await page.waitForTimeout(540);
  assert.equal(await page.getByRole('dialog',{name:'Response actions'}).isVisible(),false,'scroll movement cancels hold');
  await open();const dialog=page.getByRole('dialog',{name:'Response actions'});
  const menuBounds=await dialog.boundingBox();assert.ok(menuBounds&&menuBounds.x>=0&&menuBounds.x+menuBounds.width<=width&&menuBounds.y>=0&&menuBounds.y+menuBounds.height<=844);
  await page.screenshot({path:`/tmp/oyi-restored-mobile-reply-menu-${width}.png`});
  await dialog.getByRole('button',{name:'Copy',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.__replyTest.copied),'Here is your maintenance request.');
  await open();await dialog.getByRole('button',{name:'Mark helpful',exact:true}).click();
  assert.ok(await page.getByRole('img',{name:'Marked helpful'}).isVisible());
  await open();assert.equal(await dialog.getByRole('button',{name:'Remove helpful mark'}).getAttribute('aria-pressed'),'true');
  await dialog.getByRole('button',{name:'Remove helpful mark'}).click();
  assert.equal(await page.getByRole('img',{name:'Marked helpful'}).count(),0);
  await open();await dialog.getByRole('button',{name:'Read aloud'}).click();assert.equal(await page.evaluate(()=>window.__replyTest.spoken),'Here is your maintenance request.');
  await page.getByRole('button',{name:'Stop reading',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Stop reading',exact:true}).count(),0);
  await open();await dialog.getByRole('button',{name:'Select text'}).click();await page.waitForFunction(()=>window.getSelection().toString().includes('Here is your maintenance request.'));
  assert.ok(await rendered.getByText('Fixture Technician',{exact:true}).isVisible());
 }else{assert.equal(await page.locator('.oyi-mobile-reply-text').count(),0);assert.ok(await page.getByRole('button',{name:'Copy Oyi response',exact:true}).isVisible());}
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);console.log(`Consumer ${width}px: actual conversation entry reply actions passed.`);await ctx.close();
 }}finally{await browser.close();if(server)await new Promise(r=>server.close(r));}
