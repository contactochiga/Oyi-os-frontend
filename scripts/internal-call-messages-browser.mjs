// Tests the built app against isolated HTTP and Socket.IO fixtures, never live services.
// Build the pilot export, then run with PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const backend = process.env.TEST_API_ORIGIN || "https://oyi-os.onrender.com";
const root = path.resolve("out");
const mime = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".txt":"text/plain", ".svg":"image/svg+xml", ".png":"image/png" };
const server = http.createServer((request,response) => {
  const pathname = new URL(request.url,"http://127.0.0.1").pathname;
  const file = path.resolve(root, "." + pathname + (path.extname(pathname) ? "" : ".html"));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(response);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: {width:1280,height:900}, serviceWorkers:"block" });
  const user = { id:"synthetic-resident", role:"resident", full_name:"Test Resident", estate_id:"fixture-estate", home_id:"fixture-home", onboarding_complete:true };
  const token = ["{}",JSON.stringify(user),"fixture-not-a-real-signature"].map(x => Buffer.from(x).toString("base64url")).join(".");
  await context.addInitScript(({token,user}) => {
    if (!sessionStorage.getItem("voice-fixture-initialized")) {
      localStorage.setItem("oyi_consumer_token_ls",token);
      localStorage.setItem("oyi_consumer_user_ls",JSON.stringify(user));
      sessionStorage.setItem("voice-fixture-initialized","1");
    }
    navigator.mediaDevices.getUserMedia = async () => new MediaStream();

  },{token,user});
  const threadId = "fixture-thread";
  const peer = { id:"fixture-facility", full_name:"Facility Test Operator", avatar_url:"https://images.example.invalid/portrait.svg" };
  const target = {threadId, homeId:user.home_id, residentId:user.id, facilityActorId:peer.id};
  const thread = { id:threadId, kind:"direct", peer, call_target:target };
  const ineligibleThread = { id:"fixture-normal-thread", kind:"direct", peer:{id:"staff-other",full_name:"Ineligible Operator"}, call_target:{...target,threadId:"fixture-normal-thread",facilityActorId:"staff-other",homeId:"other-home"} };
  const otherThreadId = "fixture-other-home-thread";
  const callRecord = {
    id:"fixture-call", thread_id:threadId, sender_id:null, body:"Missed voice call", message_type:"system_call",
    created_at:"2026-12-18T15:25:00Z", metadata:{call:{kind:"voice",outcome:"missed",endedAt:"2026-12-18T15:25:00Z",callerId:peer.id}},
  };
  const timeline = [
    {id:"past-text",thread_id:threadId,sender_id:peer.id,body:"Earlier fixture message",message_type:"text",created_at:"2026-12-18T15:23:00Z"},
    callRecord,
    {...callRecord,id:"outbound",body:"Voice call answered",created_at:"2026-12-18T15:26:00Z",metadata:{call:{kind:"voice",outcome:"accepted",endedAt:"2026-12-18T15:26:00Z",callerId:user.id}}},
    {...callRecord,id:"unknown",body:"Voice call answered",created_at:"2026-12-18T15:27:00Z",metadata:{call:{kind:"voice",outcome:"accepted",endedAt:"2026-12-18T15:27:00Z",callerId:"not-in-this-conversation"}}},
    {...callRecord,id:"user-supplied",sender_id:peer.id,body:"A user-supplied call-like message",created_at:"2026-12-18T15:28:00Z"},
  ];
  function notification(id, home, title, targetThread) {
    return {
      id, user_id:user.id, estate_id:user.estate_id, home_id:home, type:"message", title,
      message:"Open the conversation to see the call.", status:"unread", created_at:callRecord.created_at,
      payload:{kind:"chat.dm",thread_id:targetThread,threadId:targetThread,message_id:callRecord.id,messageId:callRecord.id,estate_id:user.estate_id,home_id:home,delivery_channel:"in_app",push_ready:false},
      routing:{source_type:"message",source_id:targetThread,destination:"page",target:{target_type:"message",target_id:targetThread,open_as:"page",action:"inspect"},actionability:"informational",attention_eligible:false,queue_eligible:false,acknowledgement_required:false},
    };
  }
  let includeRecord = false;
  let portraitLoads = false;
  const requests = [];
  await context.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (url.href === peer.avatar_url) {
      if (!portraitLoads) return route.abort();
      return route.fulfill({contentType:"image/svg+xml",headers:{"Cache-Control":"no-store"},body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="#24376a"/><circle cx="48" cy="48" r="27" fill="#64a6f7"/><path d="M34 50h28 M48 36v28" stroke="white" stroke-width="4"/></svg>'});
    }
    if (url.origin !== backend) return route.abort();
    const headers = { "Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true","Access-Control-Allow-Headers":"*","Access-Control-Allow-Methods":"GET,POST,OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({status:204,headers});
    requests.push(url);
    const home = {id:user.home_id,name:"Test Home",estate_id:user.estate_id};
    const estate = {id:user.estate_id,name:"Test Estate"};
    const data = url.pathname.startsWith("/me/context") ? {user,estate,home,estate_id:estate.id,home_id:home.id,available_homes:[home],available_estates:[estate]}
      : url.pathname === "/messages/inbox" ? {threads:[thread,ineligibleThread]}
      : url.pathname === `/messages/thread/${threadId}/messages` ? {messages:includeRecord?timeline:[]}
      : url.pathname === "/notifications" ? {items:[
        notification("n-scope",user.home_id,"Missed voice call",threadId),
        notification("n-other","other-home","Foreign home missed call",otherThreadId),
      ]}
      : {ok:true,data:[],items:[]};
    await route.fulfill({headers,json:data});
  });
  let rejectOutgoing = true;
  let ws;
  const commands = [];
  await context.routeWebSocket("**/*", socket => {
    if (new URL(socket.url()).hostname !== new URL(backend).hostname) return socket.close();
    ws = socket;
    socket.send('0{"sid":"fixture","upgrades":[],"pingInterval":25000,"pingTimeout":20000}');
    socket.onMessage(frame => {
      if (frame.startsWith("40")) socket.send('40{"sid":"fixture"}');
      const m = /^42(\d*)(\[.*\])$/.exec(frame);
      if (!m) return;
      const [name, data] = JSON.parse(m[2]);
      commands.push([name,data]);
      if (m[1]) {
        const ack = name === "internal-call:start"
          ? rejectOutgoing ? {ok:false,error:"facility_not_ready"} : {ok:true,callId:"outgoing-fixture",threadId,expiresAt:Date.now()+30000}
          : {ok:true};
        socket.send(`43${m[1]}${JSON.stringify([ack])}`);
      }
    });
  });
  const event = (name, data) => ws.send("42"+JSON.stringify([name,data]));
  const page = await context.newPage();
  await page.goto(origin + "/messages");
  const settings = page.getByRole("region",{name:"Facility calls"});
  await settings.getByRole("button",{name:"Receive test calls"}).waitFor();
  const openThread = page.getByRole("button",{name:/Facility Test Operator.*Offline/s});
  await openThread.waitFor();
  await page.getByRole("button",{name:/Ineligible Operator.*Offline/s}).click();
  assert.equal(await page.getByRole("button",{name:/Voice call/}).count(),0,"no call affordance for cross-home target");
  await page.getByRole("button",{name:"Back",exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await openThread.click();
  const phone = page.getByRole("button",{name:"Voice call Facility Test Operator",exact:true});
  await phone.click();
  const failure = page.getByRole("status",{name:"Local call status"});
  await failure.waitFor();
  assert.match(await failure.innerText(),/Couldn’t start voice call.*isn’t ready/s);
  assert.equal(await page.getByLabel("Outgoing voice call history",{exact:true}).count(),0,"no fake history from pre-ring rejection");
  assert.equal(await page.locator('button[aria-label="Voice call Facility Test Operator"]').locator('..').getByText("Facility Test Operator",{exact:true}).count(),1,"notice never enters the header");
  await page.getByRole("button",{name:"Back",exact:true}).click();
  await page.getByRole("button",{name:/Ineligible Operator.*Offline/s}).click();
  assert.equal(await failure.count(),0,"local status cannot leak into another conversation");
  await page.getByRole("button",{name:"Back",exact:true}).click();
  await openThread.click();
  await page.goto(origin + `/messages?threadId=${threadId}`); // full reload/new application root
  await failure.waitFor();
  assert.match(await failure.innerText(),/Facility isn’t ready/);
  assert.equal(await page.getByLabel("Outgoing voice call history",{exact:true}).count(),0);
  await failure.getByRole("button",{name:"Dismiss call status"}).click();
  await failure.waitFor({state:"detached"});
  rejectOutgoing = false;
  await phone.click();
  const outbound = page.getByRole("dialog",{name:"Facility Test Operator"});
  await outbound.getByText("Calling Facility…",{exact:true}).waitFor();
  await outbound.getByText("FO",{exact:true}).waitFor();
  assert.equal(await outbound.locator('img[src*="portrait.svg"]').count(),0,"broken avatar fell back to authorized initials");
  assert.deepEqual(commands.find(([name])=>name==="internal-call:register"),["internal-call:register",{surface:"consumer",homeId:user.home_id}]);
  assert.deepEqual(commands.find(([name])=>name==="internal-call:start"),["internal-call:start",{threadId,homeId:user.home_id,residentId:user.id}]);
  await outbound.getByRole("button",{name:"Minimize"}).click();
  const inline = page.getByRole("status",{name:"Current call status"});
  await inline.getByText("Ringing",{exact:true}).waitFor();
  assert.doesNotMatch(await inline.innerText(),/Ongoing|00:00/,"ringing is not connected media");
  assert.equal(await page.getByRole("complementary",{name:"Active Facility call"}).count(),0);
  await page.getByRole("button",{name:"Back",exact:true}).click();
  await page.getByRole("button",{name:/Ineligible Operator.*Offline/s}).click();
  assert.equal(await inline.count(),0,"ringing activity never enters a different thread");
  await page.getByRole("button",{name:"Back",exact:true}).click();
  await openThread.click();
  await inline.getByRole("button",{name:"Return to call"}).click();
  await outbound.getByRole("button",{name:"Cancel call"}).click();
  await outbound.waitFor({state:"detached"});
  await inline.waitFor({state:"detached"});
  assert.deepEqual(commands.find(([name])=>name==="internal-call:hangup"),["internal-call:hangup",{callId:"outgoing-fixture"}]);
  assert.equal(await failure.count(),0,"cancel does not synthesize another history record");
  await page.getByRole("button",{name:"Back",exact:true}).click();
  await settings.getByRole("button",{name:"Stop receiving"}).waitFor();
  await page.setViewportSize({width:1280,height:900});
  await page.getByRole("link",{name:"Home",exact:true}).first().click();
  await page.waitForURL("**/ai");
  assert.equal(await settings.count(),0,"no Home availability banner");
  assert.equal(await page.getByRole("complementary",{name:"Active Facility call"}).count(),0);
  await page.setViewportSize({width:390,height:844});
  const invite = {callId:"fixture-call",homeId:user.home_id,threadId,expiresAt:Date.now()+30000,callerId:peer.id};
  portraitLoads = true;
  event("internal-call:incoming",invite);
  const dialog = page.getByRole("dialog",{name:"Facility Test Operator"});
  await dialog.waitFor();
  assert.equal(await dialog.getByText("FO",{exact:true}).count(),1);
  const portrait = dialog.locator('img[src*="portrait.svg"]');
  await portrait.waitFor();
  await page.waitForFunction(() => {
    const image = document.querySelector('dialog img[src*="portrait.svg"]');
    return !!image && image.complete && image.naturalWidth > 0 && image.referrerPolicy === "no-referrer";
  });
  if (process.env.PILOT_AVATAR_PROOF) await page.screenshot({path:process.env.PILOT_AVATAR_PROOF});
  await dialog.getByRole("button",{name:"Minimize"}).click();
  const strip = page.getByRole("complementary",{name:"Active Facility call"});
  await strip.waitFor();
  await strip.getByRole("button").click();
  await dialog.waitFor();
  event("internal-call:state",{callId:invite.callId,homeId:user.home_id,state:"ended",reason:"unanswered"});
  await dialog.waitFor({state:"detached"});
  await strip.waitFor({state:"detached"});
  assert.equal(await page.getByText("Missed Facility call.",{exact:true}).count(),0,"no terminal Home status");
  // Valid incoming signal without matching actor/thread metadata cannot borrow the preceding avatar/name.
  const wrongPeer = {...invite,callId:"no-peer-known",callerId:"another-peer"};
  event("internal-call:incoming",wrongPeer);
  const neutral = page.getByRole("dialog",{name:"Voice call",exact:true});
  await neutral.waitFor();
  assert.equal(await neutral.getByText("Facility Test Operator",{exact:true}).count(),0);
  assert.equal(await neutral.getByText("VC",{exact:true}).count(),1);
  event("internal-call:state",{callId:wrongPeer.callId,homeId:user.home_id,state:"ended",reason:"cancelled"});
  await neutral.waitFor({state:"detached"});
  await page.setViewportSize({width:1280,height:900});
  await page.getByRole("button",{name:"Open messages",exact:true}).first().click();
  await page.waitForURL("**/messages");
  await openThread.click();
  assert.equal(await page.getByText(callRecord.body,{exact:true}).count(),0,"no local/synthetic durable row");
  await page.getByText("No messages yet.",{exact:true}).waitFor();
  includeRecord = true;
  event("internal-call:history",{callId:invite.callId,threadId});
  await page.getByText(callRecord.body,{exact:true}).waitFor({timeout:3000});
  assert.equal(await page.getByText(callRecord.body,{exact:true}).count(),1);
  const incoming = page.getByLabel("Incoming voice call history",{exact:true});
  const outgoing = page.getByLabel("Outgoing voice call history",{exact:true});
  const unknown = page.getByLabel("Voice call history",{exact:true});
  assert.equal(await incoming.count(),1);
  assert.equal(await outgoing.count(),1);
  assert.equal(await unknown.count(),1);
  assert.match(await incoming.innerText(),/Incoming · No answer/);
  assert.match(await outgoing.innerText(),/Outgoing · Answered/);
  assert.doesNotMatch(await unknown.innerText(),/Incoming|Outgoing/);
  assert.equal(await incoming.locator("time").getAttribute("datetime"),callRecord.created_at);
  const left = await incoming.locator("time").boundingBox();
  const right = await outgoing.locator("time").boundingBox();
  assert.ok(left && right && right.x - left.x > 100, "outgoing card aligns at the opposite conversation edge");
  assert.ok((await page.getByText("Earlier fixture message").boundingBox()).y < (await incoming.boundingBox()).y);
  assert.ok((await page.getByText("A user-supplied call-like message").boundingBox()).y > (await unknown.boundingBox()).y);
  await page.goto(origin + "/notifications");
  await page.getByRole("button",{name:"Open related item"}).waitFor();
  assert.equal(await page.getByText("Foreign home missed call").count(),0);
  await page.getByRole("button",{name:"Open related item"}).click();
  await page.waitForURL(`**/messages?threadId=${threadId}`);
  await incoming.waitFor();
  const notificationList = requests.find(url=>url.pathname==="/notifications" && url.searchParams.get("home_id")===user.home_id);
  const threadRead = requests.find(url=>url.pathname===`/messages/thread/${threadId}/messages` && url.searchParams.get("home_id")===user.home_id);
  assert.ok(notificationList && threadRead, "notification and linked thread reads stay in current home");
  await page.goto(origin + `/messages?threadId=${otherThreadId}`);
  await openThread.waitFor();
  assert.equal(await incoming.count(),0);
  assert.ok(!requests.some(url=>url.pathname.includes(otherThreadId)), "unknown deep link may not fetch another home's thread");
  rejectOutgoing = true;
  await page.goto(origin + `/messages?threadId=${threadId}`);
  await phone.click();
  await failure.waitFor();
  assert.ok(await page.evaluate(() => localStorage.getItem("oyi:foreground-pilot:local-attempt")));
  await page.locator(".oyi-desktop-account summary").click();
  await page.getByRole("button",{name:"Log out",exact:true}).click();
  await page.getByText("Log out of Oyi?",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Log out",exact:true}).click();
  await page.waitForFunction(() => !localStorage.getItem("oyi:foreground-pilot:local-attempt"));
  console.log("PASS: scoped persistent call status, real app sign-out, verified caller identity and broken avatar fallback. Also: eligible mobile header starts and cancels a scoped outgoing call; Home fullscreen ring at 390px; minimized call, cleared terminal overlay and server-only inline history with scoped notification routing.");
} finally {
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
