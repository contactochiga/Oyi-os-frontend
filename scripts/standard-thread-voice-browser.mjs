// Built app, synthetic microphone and SDP transport only. Never calls a live endpoint.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {pathToFileURL} from "node:url";
const {chromium} = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const dir = path.resolve("out");
const api = process.env.TEST_API_ORIGIN || "http://localhost:5000";
const server = http.createServer((req,res) => {
  const pathname = new URL(req.url,"http://localhost").pathname;
  const file = path.resolve(dir,"."+pathname+(path.extname(pathname) ? "" : ".html"));
  if (!file.startsWith(dir+path.sep) || !fs.existsSync(file)) return res.writeHead(404).end();
  const mime = {".html":"text/html",".txt":"text/plain",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".png":"image/png"};
  res.writeHead(200,{"Content-Type":mime[path.extname(file)] || "application/octet-stream"});
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({executablePath:process.env.CHROME_BINARY,args:["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream"]});
const namespace = "thread-voice:v1:";
const U = n => `11110000-2000-4000-8000-${n.toString().padStart(12,"0")}`;
const estate = {id:U(1),name:"Fixture Estate"};
const resident = U(2), homeA = U(3), homeB = U(4), threadA = U(5), threadB = U(6), peerA = U(7), peerB = U(8), out = U(9), inc = U(10), other = U(11), otherPeer = U(12);
const expires = ms => new Date(Date.now()+ms).toISOString();
const audioSdp = type => ({type,sdp:"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n"});
const rtc = {iceServers:[{urls:"turn:fixture.invalid"}],iceTransportPolicy:"relay"};
const portrait = "https://portrait.example.invalid/fake.svg";
async function fixture(home,thread,peer) {
  const context = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
  const user = {id:resident,role:"resident",full_name:"Synthetic Resident",estate_id:estate.id,home_id:home,onboarding_complete:true};
  const token = ["{}",JSON.stringify(user),"fixture-no-signature"].map(v=>Buffer.from(v).toString("base64url")).join(".");
  let activeWs, history = false, revoked = false, reject = false, missed = false, missedRead = false;
  const commands = [], inboxReads = [], cursors = [], notificationAcks = [];
  const missedId=U(20), noticeId=U(21);
  const currentThread = {id:thread,estate_id:estate.id,home_id:home,kind:"direct",peer:{id:peer,full_name:"Fixture Facility Operator",avatar_url:portrait}};
  const unrelated = {id:other,estate_id:estate.id,home_id:home,kind:"direct",peer:{id:otherPeer,full_name:"Plain Conversation"}};
  const callRecord = {id:out,thread_id:thread,sender_id:null,body:"Voice call answered",message_type:"system_call",created_at:new Date().toISOString(),metadata:{call:{kind:"voice",callerId:resident,mode:"standard",outcome:"accepted",durationSeconds:65}}};
  const missedRecord = {id:missedId,thread_id:thread,sender_id:null,body:"Missed voice call",message_type:"system_call",created_at:expires(0),metadata:{call:{kind:"voice",mode:"standard",callerId:peer,outcome:"missed"}}};
  const canonicalNotice = {id:noticeId,user_id:resident,estate_id:estate.id,home_id:home,type:"message",title:"Missed voice call",
    message:"Open the conversation to see the call.",status:"unread",created_at:missedRecord.created_at,
    notification_key:namespace+missedId,payload:{kind:"chat.dm",thread_id:thread,message_id:missedId,estate_id:estate.id,home_id:home},
    routing:{source_type:"message",source_id:thread,destination:"page",target:{target_type:"message",target_id:thread,open_as:"page"}}};
  await context.addInitScript(({user,token}) => {
    localStorage.setItem("oyi_consumer_token_ls",token);
    localStorage.setItem("oyi_consumer_user_ls",JSON.stringify(user));
    window.__mic = {requests:0,stopped:0};
    const track = {kind:"audio",enabled:true,stop(){window.__mic.stopped++;}};
    navigator.mediaDevices.getUserMedia = async () => { window.__mic.requests++; return {getTracks:()=>[track],getAudioTracks:()=>[track]}; };
    window.RTCPeerConnection = class {
      constructor(configuration) { this.configuration=configuration; this.connectionState="new"; window.__peer=this; }
      addTrack() {}
      createOffer(){return Promise.resolve({type:"offer",sdp:"m=audio fixture"});}
      createAnswer(){return Promise.resolve({type:"answer",sdp:"m=audio fixture"});}
      async setLocalDescription(){this.onicecandidate?.({candidate:{toJSON:()=>({candidate:"candidate:test",sdpMid:"0"})}});}
      async setRemoteDescription() {}
      async addIceCandidate() {}
      close(){this.connectionState="closed";}
    };
    window.__connectMedia = () => {window.__peer.connectionState="connected";window.__peer.onconnectionstatechange?.();};
  },{user,token});
  await context.route("**/*",async route=>{
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.href === portrait) return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="blue"/></svg>'});
    if (url.origin !== api) return route.abort();
    const headers = {"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true","Access-Control-Allow-Headers":"*","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
    if (route.request().method()==="OPTIONS") return route.fulfill({status:204,headers});
    const homeRow = {id:home,estate_id:estate.id,name:"Synthetic Home"};
    let data = {ok:true,data:[],items:[]};
    if (url.pathname.startsWith("/me/context")) data = {user,estate,home:homeRow,estate_id:estate.id,home_id:home,available_homes:[homeRow],available_estates:[estate]};
    else if (url.pathname === "/messages/inbox") {
      const asked = url.searchParams.get("voice_thread_id");
      assert.equal(url.searchParams.get("home_id"),home);
      assert.equal(url.searchParams.get("estate_id"),estate.id);
      if (asked) inboxReads.push(asked);
      const eligible = asked===thread && !revoked;
      const projected = {...currentThread,unread_count:0,unread_missed_call_count:missed && !missedRead ? 1 : 0};
      data = {threads:[eligible ? {...projected,call_capability:{version:1,mode:"standard",threadId:thread,estateId:estate.id,homeId:home,actorId:resident,peerId:peer,canStart:true,canReceive:true,expiresAt:expires(30000)}} : projected, unrelated]};
    } else if (url.pathname === `/messages/thread/${thread}/messages`) data = {messages:[...(history ? [callRecord] : []),...(missed ? [missedRecord] : [])]};
    else if (url.pathname === `/messages/thread/${thread}/read`) {
      const body=route.request().postDataJSON();
      cursors.push(body);
      assert.equal(body.home_id,home);
      assert.equal(body.estate_id,estate.id);
      if (missed && body.through_message_id===missedId) missedRead=true;
    }
    else if (url.pathname === "/notifications") data={items:missed?[canonicalNotice]:[]};
    else if (/^\/notifications\/(ack|read)\//.test(url.pathname)) notificationAcks.push(url.pathname);
    else if (url.pathname === `/messages/thread/${other}/messages`) data={messages:[]};
    await route.fulfill({headers,json:data});
  });
  await context.routeWebSocket("**/*",socket=>{
    if (new URL(socket.url()).hostname !== new URL(api).hostname) return socket.close();
    activeWs=socket;
    socket.send('0{"sid":"fixture","upgrades":[],"pingInterval":25000,"pingTimeout":20000}');
    socket.onMessage(frame=>{
      if (frame.startsWith("40")) socket.send('40{"sid":"fixture"}');
      const parsed=/^42(\d*)(\[.*\])$/.exec(frame);
      if (!parsed) return;
      const [name,body] = JSON.parse(parsed[2]);
      if (name.startsWith(namespace)) commands.push({name,body});
      if (parsed[1]) {
        const ack = name===namespace+"start" ? reject ? {ok:false,error:"counterpart_not_ready"} : {ok:true,callId:out,threadId:thread,expiresAt:expires(30000)} : {ok:true};
        socket.send(`43${parsed[1]}${JSON.stringify([ack])}`);
      }
    });
  });
  const page = await context.newPage();
  const send = (kind,data) => activeWs.send("42"+JSON.stringify([namespace+kind,data]));
  return {context,page,send,commands,inboxReads,waitCommand:async (name)=>{for(let i=0;i<130;i++){const found=commands.findLast(x=>x.name===namespace+name);if(found)return found;await page.waitForTimeout(100);}throw Error("no command "+name);},
    markHistory:()=>{history=true;},publishMiss:()=>{missed=true;},cursors,missedId,notificationAcks,revoke:()=>{revoked=true;},reject:()=>{reject=true;},
    payload:{threadId:thread,homeId:home},open:()=>page.goto(origin+`/messages?threadId=${thread}`)};
}
try {
  const run = await fixture(homeA,threadA,peerA);
  if (process.env.EXPECT_STANDARD_OFF === "true") {
    await run.open();
    await run.page.getByText("No messages yet.",{exact:true}).waitFor();
    await run.page.waitForTimeout(500);
    assert.equal(await run.page.getByRole("button",{name:/Voice call/}).count(),0);
    assert.equal(run.inboxReads.length,0);
    assert.equal(run.commands.length,0);
    console.log("PASS standard Consumer default-off: signed-in DM does not request capability, register, or show a handset.");
    await run.context.close();
  } else {
  const page = run.page;
  await run.open();
  const handset = page.getByRole("button",{name:"Voice call Fixture Facility Operator"});
  const panel = page.getByRole("dialog",{name:"Fixture Facility Operator"});
  await handset.waitFor();
  assert.ok(run.inboxReads.includes(threadA));
  assert.deepEqual((await run.waitCommand("register")).body,{threadId:threadA,estateId:estate.id,homeId:homeA,peerId:peerA});
  await handset.click();
  await panel.getByText("Ringing",{exact:true}).waitFor();
  assert.deepEqual((await run.waitCommand("start")).body,{threadId:threadA});
  await page.waitForFunction(()=>document.querySelector('dialog img')?.naturalWidth>0);
  run.send("state",{...run.payload,callId:out,state:"accepted",ice:rtc,expiresAt:expires(120000)});
  await panel.getByText("Connecting voice call",{exact:true}).waitFor();
  assert.equal(await panel.getByText("00:00",{exact:true}).count(),0,"accepted is not audio connected");
  await run.waitCommand("signal");
  assert.ok(run.commands.some(item=>item.body.kind==="offer" && item.body.homeId===homeA));
  run.send("signal",{...run.payload,callId:out,kind:"answer",data:audioSdp("answer")});
  await page.evaluate(()=>window.__connectMedia());
  await panel.getByText(/^00:\d\d$/).waitFor();
  assert.deepEqual((await run.waitCommand("media")).body,{threadId:threadA,callId:out,state:"connected"});
  const mute = panel.getByRole("button",{name:"Mute",exact:true});
  const end = panel.getByRole("button",{name:"End call",exact:true});
  assert.equal(await panel.getByRole("button",{name:"Speaker",exact:true}).count(),0,"browser without native routing must not offer a fake speaker switch");
  for (const control of [mute,end]) {
    const icon = await control.evaluate(button => {
      const icon = button.firstElementChild;
      const rect = icon.getBoundingClientRect();
      const bounds = button.getBoundingClientRect();
      return {diameter:rect.width,square:Math.abs(rect.width-rect.height)<1,round:getComputedStyle(icon).borderRadius==="50%",
        minTarget:Math.min(bounds.width,bounds.height),surface:getComputedStyle(icon).backgroundImage};
    });
    assert.ok(icon.minTarget >= 44 && icon.diameter >= 44 && icon.square && icon.round,"active-call control must have a circular touch target");
    assert.match(icon.surface, /linear-gradient/, "the active controls should retain their layered finish");
  }
  await mute.click();
  assert.equal(await mute.getAttribute("aria-pressed"),"true");
  await mute.click();
  assert.equal(await mute.getAttribute("aria-pressed"),"false");
  const minimize = panel.getByRole("button",{name:"Minimize",exact:true});
  const compact = await minimize.evaluate(button => {
    const hit = button.getBoundingClientRect();
    const shape = button.firstElementChild.getBoundingClientRect();
    const title = button.nextElementSibling.getBoundingClientRect();
    const header = button.parentElement.getBoundingClientRect();
    return {width:hit.width,height:hit.height,diameter:shape.width,round:getComputedStyle(button.firstElementChild).borderRadius,
      centerOffset:Math.abs(title.left+title.width/2-header.left-header.width/2),text:button.textContent.trim()};
  });
  assert.ok(compact.width>=44&&compact.height>=44&&compact.diameter===30&&compact.round==="50%"&&compact.centerOffset<1&&!compact.text);
  const beforeMinimize=run.commands.length;
  await minimize.click();
  await page.getByText(/Ongoing voice call/).waitFor();
  await page.getByRole("button",{name:"Return to call"}).click();
  await panel.getByText(/^00:\d\d$/).waitFor();
  assert.ok(!run.commands.slice(beforeMinimize).some(item=>["hangup","unregister","start"].includes(item.name.slice(namespace.length))));
  await panel.getByRole("button",{name:"End call",exact:true}).click();
  await panel.waitFor({state:"detached"});
  assert.equal((await run.waitCommand("hangup")).body.threadId,threadA);
  assert.ok(await page.evaluate(()=>window.__mic.stopped>0));
  assert.equal(await page.getByLabel("Outgoing voice call history",{exact:true}).count(),0);
  run.markHistory();
  run.send("history",{...run.payload,callId:out});
  await page.getByLabel("Outgoing voice call history",{exact:true}).waitFor();
  await page.getByLabel("Call duration 1:05",{exact:true}).waitFor();
  assert.equal(await page.getByLabel("Outgoing voice call history",{exact:true}).count(),1);
  assert.equal(await page.getByRole("button",{name:"Return call",exact:true}).count(),0);
  run.send("incoming",{...run.payload,homeId:homeB,callId:inc,callerId:peerA,expiresAt:expires(30000)});
  run.send("incoming",{...run.payload,callId:inc,callerId:peerB,expiresAt:expires(30000)});
  assert.equal(await panel.count(),0);
  run.send("incoming",{...run.payload,callId:inc,callerId:peerA,expiresAt:expires(30000)});
  await panel.getByText("Incoming voice call",{exact:true}).waitFor();
  const beforeMic = await page.evaluate(()=>window.__mic.requests);
  await panel.getByRole("button",{name:"Decline",exact:true}).click();
  await panel.waitFor({state:"detached"});
  await run.waitCommand("decline");
  assert.equal(await page.evaluate(()=>window.__mic.requests),beforeMic);
  run.send("incoming",{...run.payload,callId:inc,callerId:peerA,expiresAt:expires(30000)});
  await panel.getByRole("button",{name:"Answer",exact:true}).click();
  await run.waitCommand("accept");
  run.send("state",{...run.payload,callId:inc,state:"accepted",ice:rtc,expiresAt:expires(120000)});
  run.send("signal",{...run.payload,callId:inc,kind:"offer",data:audioSdp("offer")});
  await panel.getByText("Connecting voice call",{exact:true}).waitFor();
  await page.evaluate(()=>window.__connectMedia());
  await panel.getByRole("button",{name:"Minimize"}).click();
  await page.getByText(/Ongoing voice call/).waitFor();
  await page.getByRole("button",{name:"Back",exact:true}).click();
  await run.waitCommand("unregister");
  await page.getByRole("button",{name:/Plain Conversation.*Offline/s}).click();
  assert.equal(await handset.count(),0);
  assert.equal(await page.getByText(/Ongoing voice call/).count(),0);
  assert.ok(run.commands.some(item=>item.body.kind==="answer" && item.body.callId===inc));
  await run.context.close();

  const second = await fixture(homeB,threadB,peerB);
  await second.open();
  const handsetB = second.page.getByRole("button",{name:"Voice call Fixture Facility Operator"});
  await handsetB.waitFor();
  assert.deepEqual((await second.waitCommand("register")).body,{threadId:threadB,estateId:estate.id,homeId:homeB,peerId:peerB});
  second.reject();
  await handsetB.click();
  await second.page.getByText("Couldn’t start voice call",{exact:true}).waitFor();
  assert.equal(await second.page.getByLabel("Outgoing voice call history",{exact:true}).count(),0);
  second.revoke();
  await second.waitCommand("unregister");
  await handsetB.waitFor({state:"detached"});
  await second.context.close();

  const miss = await fixture(homeA,threadA,peerA);
  await miss.page.goto(origin + "/messages");
  await miss.page.getByRole("button",{name:/Fixture Facility Operator/}).first().waitFor();
  assert.equal(await miss.page.getByLabel("1 unread messages",{exact:true}).count(),0,"no missed marker from merely opening the inbox");
  assert.equal(miss.cursors.length,0);
  miss.publishMiss();
  await miss.page.goto(origin + "/notifications");
  await miss.page.locator('[aria-label="1 unread messages"]:visible').first().waitFor();
  const cursorPosted = miss.page.waitForRequest(request => {
    if (!request.url().includes(`/messages/thread/${threadA}/read`) || request.method() !== "POST") return false;
    return request.postDataJSON()?.through_message_id === miss.missedId;
  });
  await miss.page.getByRole("button",{name:"Open conversation to call back"}).click();
  await miss.page.waitForURL(`**/messages?threadId=${threadA}`);
  await miss.page.getByLabel("Incoming voice call history",{exact:true}).waitFor();
  await cursorPosted;
  assert.ok(miss.cursors.some(x=>x.through_message_id===miss.missedId),"read must bind exact displayed missed record");
  assert.equal(miss.notificationAcks.length,0,"thread cursor and notification receipt remain independent");
  await miss.page.getByLabel("1 unread messages",{exact:true}).first().waitFor({state:"detached"});
  const returnCall = miss.page.getByRole("button",{name:"Return call",exact:true});
  await returnCall.waitFor();
  assert.equal(miss.commands.filter(x=>x.name===namespace+"start").length,0,"notification navigation may not dial");
  await returnCall.click();
  assert.deepEqual((await miss.waitCommand("start")).body,{threadId:threadA});
  assert.equal(miss.commands.filter(x=>x.name===namespace+"start").length,1);
  await miss.context.close();
  console.log("PASS standard Consumer browser: mobile authorized portrait, both signaling roles, consent vs media, mute/decline/end, canonical two-home scope, wrong-home rejection, thread unbind, revocation, no phantom history.");
  }
} finally {
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
