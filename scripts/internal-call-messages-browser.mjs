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
    localStorage.setItem("oyi_consumer_token_ls",token);
    localStorage.setItem("oyi_consumer_user_ls",JSON.stringify(user));
  },{token,user});
  const threadId = "fixture-thread";
  const thread = { id:threadId, kind:"direct", peer:{ id:"fixture-facility", full_name:"Facility Test Operator" } };
  const callRecord = { id:"fixture-call",thread_id:threadId,sender_id:null,body:"Missed Facility call (fixture)",message_type:"system_call",created_at:"2026-12-18T15:25:00Z" };
  let includeRecord = false;
  await context.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== backend) return route.abort();
    const headers = { "Access-Control-Allow-Origin":origin,"Access-Control-Allow-Credentials":"true","Access-Control-Allow-Headers":"*","Access-Control-Allow-Methods":"GET,POST,OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({status:204,headers});
    const home = {id:user.home_id,name:"Test Home",estate_id:user.estate_id};
    const estate = {id:user.estate_id,name:"Test Estate"};
    const data = url.pathname.startsWith("/me/context") ? {user,estate,home,estate_id:estate.id,home_id:home.id,available_homes:[home],available_estates:[estate]}
      : url.pathname === "/messages/inbox" ? {threads:[thread]}
      : url.pathname === `/messages/thread/${threadId}/messages` ? {messages:includeRecord?[callRecord]:[]}
      : {ok:true,data:[],items:[]};
    await route.fulfill({headers,json:data});
  });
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
      if (m[1]) socket.send(`43${m[1]}[{"ok":true}]`);
    });
  });
  const event = (name, data) => ws.send("42"+JSON.stringify([name,data]));
  const page = await context.newPage();
  await page.goto(origin + "/messages");
  const settings = page.getByRole("region",{name:"Facility calls"});
  await settings.getByRole("button",{name:"Receive test calls"}).waitFor();
  const openThread = page.getByRole("button",{name:/Facility Test Operator.*Offline/s});
  await openThread.waitFor();
  let armed;
  for (let tries=0; tries<3 && !armed; tries++) {
    await settings.getByRole("button",{name:"Receive test calls"}).click();
    armed = await settings.getByRole("button",{name:"Stop receiving"}).waitFor({timeout:3000}).then(()=>true,()=>false);
  }
  assert.ok(armed, "fixture socket should arm");
  assert.deepEqual(commands.find(([name])=>name==="internal-call:register"),["internal-call:register",{surface:"consumer",homeId:user.home_id}]);
  await page.getByRole("link",{name:"Home",exact:true}).first().click();
  await page.waitForURL("**/ai");
  assert.equal(await settings.count(),0,"no Home availability banner");
  assert.equal(await page.getByRole("complementary",{name:"Active Facility call"}).count(),0);
  await page.setViewportSize({width:390,height:844});
  const invite = {callId:"fixture-call",homeId:user.home_id,expiresAt:Date.now()+30000};
  event("internal-call:incoming",invite);
  const dialog = page.getByRole("dialog",{name:"Facility"});
  await dialog.waitFor();
  await dialog.getByRole("button",{name:"Minimize"}).click();
  const strip = page.getByRole("complementary",{name:"Active Facility call"});
  await strip.waitFor();
  await strip.getByRole("button").click();
  await dialog.waitFor();
  event("internal-call:state",{callId:invite.callId,homeId:user.home_id,state:"ended",reason:"unanswered"});
  await dialog.waitFor({state:"detached"});
  await strip.waitFor({state:"detached"});
  assert.equal(await page.getByText("Missed Facility call.",{exact:true}).count(),0,"no terminal Home status");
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
  console.log("PASS: Messages-only opt-in; Home fullscreen ring at 390px; minimized call, cleared terminal overlay and server-only thread history.");
} finally {
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
