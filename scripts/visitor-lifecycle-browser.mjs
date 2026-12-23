// Actual Consumer static export with synthetic API-only fixtures. All outside requests blocked.
import assert from "node:assert/strict";
import fs from "node:fs";import path from "node:path";import http from "node:http";import {pathToFileURL} from "node:url";
const playwright=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);const chromium=playwright.chromium||playwright.default.chromium;
const root=path.resolve("out");
const server=http.createServer((req,res)=>{const pathname=new URL(req.url,"http://localhost").pathname;const file=path.resolve(root,"."+pathname+(path.extname(pathname)?"":".html"));if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
const types={".html":"text/html",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".png":"image/png",".json":"application/json",".woff2":"font/woff2",".txt":"text/plain"};res.writeHead(200,{"Content-Type":types[path.extname(file)]||"application/octet-stream"});fs.createReadStream(file).pipe(res);});
await new Promise(r=>server.listen(0,"127.0.0.1",r));const app="http://127.0.0.1:"+server.address().port,api="http://localhost:5000";
const id=n=>["fad00000","0000","4000","8000",String(n).padStart(12,"0")].join("-");
const [estate_id,home_id,actor,visitor_id,thread]=[1,2,3,4,5].map(id);
const permissions=["estates.read","homes.read","devices.read","devices.control","support.read","cameras.view","visitors.create","wallets.read","community.read","notifications.read"];
const user={id:actor,role:"resident",estate_id,home_id,full_name:"Fixture Resident",permissions,onboarding_complete:true,exp:2000000000};
const token=["{}",JSON.stringify(user),"fixture-no-signature"].map(v=>Buffer.from(v).toString("base64url")).join(".");
const estate={id:estate_id,name:"Fixture Estate"},home={id:home_id,name:"Fixture Home",estate_id};
const pass={id:visitor_id,estate_id,home_id,created_by:actor,visitor_name:"Fixture John",visitor_phone:"08012345678",purpose:"Test visit",status:"active",access_code:"00000042",created_at:new Date().toISOString(),expires_at:new Date(Date.now()+3600000).toISOString()};
const restoredThread=id(94),actionId=id(95); const chatVisitor=id(70); const chatPass={...pass,id:chatVisitor,visitor_name:"Fixture Chat Guest",access_code:"00000073"};
const snapshot={type:"visitor_pass",version:1,visitor_id,estate_id,home_id,visitor_name:pass.visitor_name,status:pass.status,expires_at:pass.expires_at,observed_at:new Date().toISOString(),access_code:"99999999",visitor_phone:"08000000000"};
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BINARY});
try{
 for(const width of [320,390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:740},isMobile:width!==1440,hasTouch:width!==1440,colorScheme:width===390?"dark":"light",serviceWorkers:"block"});
  const requests=[],scopedChatBodies=[];let status="active",created=false,verified=false,wrongScope=false,expire=false,postFailure=true,chatCreated=false,chatStatus="active";
  await ctx.addInitScript(({user,token})=>{localStorage.setItem("oyi_consumer_token_ls",token);localStorage.setItem("oyi_consumer_user_ls",JSON.stringify(user));window.fixtureShares=[];Object.defineProperty(navigator,"share",{value:async x=>window.fixtureShares.push(x),configurable:true});Object.defineProperty(navigator,"clipboard",{value:{writeText:async x=>window.fixtureShares.push(x)},configurable:true});},{user,token});
  await ctx.routeWebSocket("**/*", socket=>{if(new URL(socket.url()).hostname!==new URL(api).hostname)return socket.close();socket.send('0{"sid":"fixture","upgrades":[],"pingInterval":25000,"pingTimeout":20000}');socket.onMessage(frame=>{if(frame.startsWith("40"))socket.send('40{"sid":"fixture"}');if(frame==="2")socket.send("3");});});
  function current(){return {...pass,status, ...(wrongScope?{home_id:id(42)}:{}),...(expire?{expires_at:"2020-01-02T08:00:00Z"}:{}),...(["entered","exited","denied","expired"].includes(status)||expire?{access_code:null}:{})};}
  await ctx.route("**/*",async route=>{const req=route.request(),u=new URL(req.url());if(u.origin===app)return route.continue();if(u.origin!==api)return route.abort();
   const headers={"access-control-allow-origin":app,"access-control-allow-credentials":"true","access-control-allow-headers":"*","access-control-allow-methods":"GET, POST, OPTIONS"};
   if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});let data={ok:true,data:[],items:[]};const p=u.pathname;requests.push([req.method(),p]);
   if(p.startsWith("/me/context")){const context={actor_id:user.id,surface:"consumer",estate_id,home_id,role:user.role,permissions,estate,home,available_homes:[home],available_estates:[estate]};data={context,user,estate,home,estate_id,home_id,available_homes:[home],available_estates:[estate]};}
   else if(p==="/me/preferences")data={preferences:{appearance:width===390?"dark":"light",voice_enabled:false,language:"en",measurement_units:"metric",temperature_unit:"celsius"}};
   else if(p==="/visitors"&&req.method()==="POST"){
     const payload=req.postDataJSON();assert.equal(payload.estate_id,estate_id);assert.equal(payload.home_id,home_id);assert.equal(payload.name,"Fixture John");assert.equal(payload.phone,"08012345678");assert.equal(payload.expires_hours,12);assert.equal(payload.navigation_mode,"code");assert.equal(payload.purpose,"Test visit");assert.equal(req.headers()["x-oyi-home-id"],home_id);assert.equal(req.headers()["x-oyi-estate-id"],estate_id);
     if(postFailure){postFailure=false;return route.fulfill({status:400,json:{error:"Fixture gate service temporarily unavailable"},headers});}
     created=true;data={ok:true,visitor:current(),code:pass.access_code,link:null,qr:null};}
   else if(p==="/visitors/mine")data={items:[...(created?[current()]:[]),...(chatCreated?[{...chatPass,status:chatStatus,access_code:chatStatus==="active"?chatPass.access_code:null}]:[])]};
   else if(p==="/visitors/info/"+chatVisitor)data={visitor:{...chatPass,status:chatStatus,access_code:chatStatus==="active"?chatPass.access_code:null},timeline:[{type:"created",at:pass.created_at},...(chatStatus==="denied"?[{type:"denied",at:new Date().toISOString()}]:[])],link:null};
   else if(p==="/visitors/info/"+visitor_id)data={visitor:current(),timeline:[{type:"created",at:pass.created_at},...(verified?[{type:"verified",at:pass.created_at}]:[])],link:null};
   else if(p==="/oyi/runtime/conversation"&&req.method()==="POST"){const payload=req.postDataJSON();if(payload.message==="Show status of this selected pass")scopedChatBodies.push(payload);
     const isList=payload.message==="List my visitor passes";
     const isCreated=String(payload.message).includes("Fixture Chat Guest");if(isCreated)chatCreated=true;
     const reply=isList?"Two visitor access records are on file.":isCreated?"Visitor pass created and verified for Fixture Chat Guest.":"Fixture John's visitor pass is awaiting approval. Open the pass for current details and sharing if eligible.";
     data={ok:true,response:{id:isList?id(72):isCreated?id(71):id(10),thread_id:thread,reply,message:reply,display_mode:isList?"list":width===390?"conversation":"detail",presentation_policy:{primary:isList?"table":width===390?"execution":"detail"},cards:isList?[{type:"table",title:"Visitor access",columns:[{key:"number",label:"#"},{key:"visitor",label:"Visitor"},{key:"status",label:"Status"}],rows:[{number:1,visitor:"Fixture Chat Guest",status:"Denied"},{number:2,visitor:"Fixture John",status:"Checked out"}]}]:[isCreated?{...snapshot,visitor_id:chatVisitor}:snapshot],persistence_saved:true,execution:{status:isCreated?"confirmed":"read_only"}}};}
   else if(p==="/oyi/threads")data={ok:true,threads:[]};
   else if(p==="/oyi/threads/"+restoredThread+"/messages")data={ok:true,thread:{id:restoredThread,title:"Fixture restored visitor",surface:"consumer",estate_id,home_id},messages:[
    {id:id(96),role:"user",content:"Show my visitor pass"},
    {id:id(97),role:"assistant",content:"Here is the visitor pass. Open the pass for current details.",cards:[snapshot],metadata:{display_mode:"detail",persistence_saved:true}},
    {id:id(98),role:"user",content:"Create another synthetic visitor pass"},
    {id:id(99),role:"assistant",content:"Create this visitor pass? Facility approval is required before entry.",metadata:{display_mode:"detail",workflow:{status:"awaiting_approval",operation:"visitor.create"}}},
    {id:id(100),role:"user",content:"Confirm"},
    {id:id(101),role:"assistant",content:"Visitor pass created and verified for Fixture Chat Guest. Open the pass for current details.",cards:[{...snapshot,visitor_id:chatVisitor,visitor_name:chatPass.visitor_name}],metadata:{display_mode:"detail",persistence_saved:true,action:{action_id:actionId,status:"confirmed",requested_operation:"visitor.create",target:{label:"Fixture Chat Guest"}},workflow:{status:"completed",operation:"visitor.create"}}}
   ].map((row,i)=>({...row,created_at:new Date(Date.now()-(60-i)*1000).toISOString()}))};
   else if(p==="/oyi/threads/"+thread+"/messages")data={ok:true,thread:{id:thread,title:"Fixture visitor",surface:"consumer",estate_id,home_id},messages:[]};
   else if(p.endsWith("/users"))data={users:[]};else if(p.endsWith("/rooms"))data={rooms:[],home};
   await route.fulfill({json:data,headers});});
  const page=await ctx.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(20000);
  await page.goto(app+"/visitors");await page.waitForURL(/\/security\?section=visitors/);
  await page.getByRole("button",{name:"Add visitor",exact:true}).click();
  const form=page.getByRole("form",{name:"Create visitor pass"});await form.waitFor();
  await form.getByLabel("Visitor name").fill("Fixture John");await form.getByLabel("Visitor phone").fill("invalid");
  assert.equal(await form.getByRole("button",{name:"Create pass",exact:true}).isEnabled(),false);
  assert.equal(await form.getByLabel("Visitor name").getAttribute("maxlength"),"80");assert.equal(await form.getByLabel("Purpose").getAttribute("maxlength"),"240");
  assert.deepEqual(await form.getByLabel("Valid for").locator("option").evaluateAll(el=>el.map(x=>x.value)),Array.from({length:12},(_,i)=>String(i+1)));
  await form.getByLabel("Visitor phone").fill("080.12345678");assert.equal(await form.getByRole("button",{name:"Create pass",exact:true}).isEnabled(),false);
  await form.getByLabel("Visitor phone").fill("0801 (234)-5678");
  await form.getByLabel("Visitor name").fill("Fixture\u200bJohn");assert.equal(await form.getByRole("button",{name:"Create pass",exact:true}).isEnabled(),false);
  await form.getByLabel("Visitor name").fill("  Fixture John  ");
  await form.getByLabel("Purpose").fill("Test\u200bvisit");assert.equal(await form.getByRole("button",{name:"Create pass",exact:true}).isEnabled(),false);
  await form.getByLabel("Purpose").fill(" Test visit ");await form.getByLabel("Valid for").selectOption("12");
  assert.equal(requests.filter(x=>x[0]==="POST"&&x[1]==="/visitors").length,0);
  await form.getByRole("button",{name:"Create pass",exact:true}).click();await form.getByRole("alert").getByText("Fixture gate service temporarily unavailable").waitFor();
  assert.equal(await form.getByLabel("Visitor name").inputValue(),"  Fixture John  ");await form.getByRole("button",{name:"Create pass",exact:true}).click();
  const card=page.getByRole("article",{name:"Visitor access pass"});await card.getByText("Fixture John",{exact:true}).waitFor();
  await card.getByText("Awaiting approval",{exact:true}).waitFor();assert.equal(await card.getByText(pass.access_code,{exact:true}).isVisible(),true);
  await card.getByRole("button",{name:"Share invitation",exact:true}).click();
  assert.match((await page.evaluate(()=>window.fixtureShares))[0].text,/00000042/);assert.match((await page.evaluate(()=>window.fixtureShares))[0].text,/awaiting approval/);
  status="approved";verified=true;await card.getByRole("button",{name:"Refresh status",exact:true}).click();await card.getByText("Approved",{exact:true}).first().waitFor();await card.getByText("Code checked at gate",{exact:false}).waitFor();
  status="entered";expire=true;await card.getByRole("button",{name:"Refresh status",exact:true}).click();await card.getByText("Checked in",{exact:true}).waitFor();assert.equal(await card.getByText(pass.access_code,{exact:true}).count(),0);assert.equal(await card.getByRole("button",{name:"Share invitation",exact:true}).count(),0);
  status="exited";await card.getByRole("button",{name:"Refresh status",exact:true}).click();await card.getByText("Checked out",{exact:true}).waitFor();await page.getByRole("button",{name:/Fixture John.*Checked out/}).waitFor();
  const box=await card.boundingBox();assert.ok(box&&box.x>=0&&box.x+box.width<=width+1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await page.screenshot({path:`/tmp/oyi-visitor-${width}.png`});
  wrongScope=true;await card.getByRole("button",{name:"Refresh status",exact:true}).click();await card.getByText("This pass is unavailable for your account.").waitFor();
  assert.equal(await card.getByRole("button",{name:"Share invitation",exact:true}).count(),0);
  wrongScope=false;await page.goto(app+"/ai");const input=page.getByRole("textbox",{name:"Message Oyi",exact:true});await input.waitFor();await input.fill("Show my visitor pass");await page.getByRole("button",{name:"Send message",exact:true}).click();
  const chatCard=page.getByRole("article",{name:"Visitor access pass"});await chatCard.getByText("Checked out",{exact:true}).waitFor();assert.equal(await chatCard.getByText(pass.access_code,{exact:true}).count(),0);assert.equal(await page.getByText("99999999").count(),0);assert.equal(await page.evaluate(()=>Object.values(localStorage).some(v=>v.includes("99999999"))),false);
  assert.equal(await chatCard.getByRole("button",{name:"View pass details",exact:true}).count(),0);assert.equal(await chatCard.getByRole("list",{name:"Recorded visitor events"}).count(),0);
  assert.equal(await page.getByText(/visitor pass is awaiting approval/).count(),0);
  await page.getByRole("link",{name:"Open the pass for current details",exact:true}).click();await page.waitForURL(/\/security\?section=visitors&visitorId=/);await page.getByRole("article",{name:"Visitor access pass"}).getByText("Checked out",{exact:true}).waitFor();
  const selectedChat=page.getByRole("textbox",{name:"Message Oyi",exact:true});await selectedChat.waitFor();await selectedChat.fill("Show status of this selected pass");await page.getByRole("button",{name:"Send message",exact:true}).click();
  await page.waitForFunction(()=>document.body.innerText.includes("Here is the visitor pass."));
  assert.equal(scopedChatBodies.length,1);
  const scopedBody=scopedChatBodies[0];assert.equal(scopedBody.module,"visitors");assert.equal(scopedBody.context.visitor_id,visitor_id);assert.equal(scopedBody.operational_object.canonical_id,visitor_id);assert.equal(scopedBody.operational_object.estate_id,estate_id);assert.equal(scopedBody.operational_object.home_id,home_id);assert.equal(scopedBody.target.target_type,"visitor");assert.equal(scopedBody.target.target_id,visitor_id);
  await page.goto(app+"/ai");const createChat=page.getByRole("textbox",{name:"Message Oyi",exact:true});await createChat.waitFor();await createChat.fill("Create a visitor pass for Fixture Chat Guest with phone 08012345679 valid for 1 hour");await page.getByRole("button",{name:"Send message",exact:true}).click();
  const createdCard=page.getByRole("article",{name:"Visitor access pass"}).filter({hasText:"Fixture Chat Guest"});await createdCard.getByText(chatPass.access_code,{exact:true}).waitFor();
  await createdCard.getByRole("button",{name:"Share invitation",exact:true}).click();
  assert.match((await page.evaluate(()=>window.fixtureShares)).at(-1).text,/00000073/);
  await page.waitForFunction(mode=>document.documentElement.dataset.oyiAppearance===mode,width===390?"dark":"light");
  await page.screenshot({path:`/tmp/oyi-visitor-share-${width}.png`});
  assert.equal(await createdCard.getByRole("list",{name:"Recorded visitor events"}).count(),0);
  chatStatus="denied";await createdCard.getByRole("button",{name:"Refresh status",exact:true}).click();await createdCard.getByText("Denied",{exact:true}).waitFor();
  assert.equal(await createdCard.getByText(chatPass.access_code,{exact:true}).count(),0);
  assert.equal(await createdCard.getByRole("button",{name:"Share invitation",exact:true}).count(),0);
  const chatBox=await createdCard.boundingBox();assert.ok(chatBox&&chatBox.x>=0&&chatBox.x+chatBox.width<=width+1);
  await page.screenshot({path:`/tmp/oyi-visitor-chat-${width}.png`});
  await createChat.fill("List my visitor passes");await page.getByRole("button",{name:"Send message",exact:true}).click();
  const visitorTable=page.getByRole("table").filter({hasText:"Fixture Chat Guest"});await visitorTable.getByText("Fixture John",{exact:true}).waitFor();
  assert.equal(await visitorTable.getByRole("row").count(),3);
  assert.equal(await visitorTable.getByText(chatPass.access_code,{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.equal(requests.filter(x=>x[0]==="POST"&&x[1]==="/visitors").length,2);
  await page.goto(app+"/ai?threadId="+restoredThread);
  await page.getByText("Visitor action confirmed",{exact:true}).waitFor();
  await page.getByRole("article",{name:"Visitor access pass"}).filter({hasText:"Fixture Chat Guest"}).getByText("Denied",{exact:true}).waitFor();
  assert.equal(await page.getByRole("link",{name:"Open the pass for current details",exact:true}).count(),2);
  assert.equal(await page.getByRole("article",{name:"Visitor access pass"}).count(),2);
  assert.equal(await page.getByRole("button",{name:"Share invitation",exact:true}).count(),0);
  assert.deepEqual(errors,[]);console.log("Consumer restored multi-turn visitor history passed at "+width+"px");console.log("Consumer "+width+"px: actual canonical constraints/normalized manual form, selected pass wire, recoverable failure, scope, owner share, verified/entry/exit, terminal expiry, denied detail, live chat detail route passed.");
  await ctx.close();
 }
}catch(error){console.error(error);throw error;}finally{await browser.close();await new Promise(r=>server.close(r));}
