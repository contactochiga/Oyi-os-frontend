import assert from "node:assert/strict";
import fs from "node:fs/promises";
import ts from "typescript";

const code = await fs.readFile(new URL("../src/oyi/standardThreadVoice.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const { StandardVoiceInboxAuthority, StandardForegroundVoiceLane, STANDARD_VOICE_NAMESPACE, parseStandardVoiceCapability, standardVoiceAction, standardVoiceInline } =
  await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));

const U = n => `11110000-2000-4000-8000-${n.toString().padStart(12,"0")}`;
const startTime = Date.parse("2026-12-18T16:50:00Z");
let now = startTime;
const iso = delta => new Date(now + delta).toISOString();
const scopeA = { surface:"consumer",estateId:U(1),homeId:U(2),actorId:U(3) };
const scopeB = { ...scopeA, homeId:U(4) };
const peerA = U(5), peerB = U(6), threadIdA = U(7), threadIdB = U(8), callIdA = U(9), callIdB = U(10);
const thread = (scope, id, peer) => ({id,kind:"direct",peer:{id:peer},call_capability:{
  version:1,mode:"standard",threadId:id,estateId:scope.estateId,homeId:scope.homeId,actorId:scope.actorId,
  peerId:peer,canStart:true,canReceive:true,expiresAt:iso(35_000),
}});
const threadA = thread(scopeA,threadIdA,peerA);
const threadB = thread(scopeB,threadIdB,peerB);
const parseA = value => parseStandardVoiceCapability(value,scopeA,now);
assert.ok(parseA(threadA));
assert.equal(parseA(threadB),null);
for (const patch of [
  {mode:"pilot"}, {version:2}, {actorId:peerA}, {peerId:scopeA.actorId}, {homeId:scopeB.homeId},
  {estateId:U(333)}, {canStart:false}, {canReceive:false}, {expiresAt:iso(-1)}, {expiresAt:iso(121_000)},
  {expiresAt:"2026-02-29T00:00:00Z"}, {expiresAt:"2026-12-18T16:50:30+00:00"},
]) assert.equal(parseA({...threadA,call_capability:{...threadA.call_capability,...patch}}),null,JSON.stringify(patch));
assert.equal(parseA({...threadA,kind:"group"}),null);
assert.equal(parseA({...threadA,home_id:scopeB.homeId}),null);
assert.equal(parseA({...threadA,estate_id:U(333)}),null);
assert.equal(parseA({...threadA,peer:{id:peerB,role:"facility",full_name:"Facility operator"}}),null);
assert.equal(parseA({...threadA,call_capability:undefined,call_target:threadA.call_capability}),null);
assert.equal(parseA({...threadA,call_capability:Object.create(threadA.call_capability)}),null);
const authority = new StandardVoiceInboxAuthority();
authority.selectScope(scopeA);
const oldA = authority.beginInbox();
authority.applyInbox(authority.beginInbox(),[threadA,threadB],now);
assert.equal(authority.applyInbox(oldA,[],now),false,"older network response cannot overwrite current authority");
assert.equal(standardVoiceAction(authority,threadIdA,now,false,true),"unavailable","rollout flag may not derive from a returned grant");
assert.equal(standardVoiceAction(authority,threadIdA,now,true,false),"offline");
assert.equal(standardVoiceAction(authority,threadIdA,now,true,true),"ready");
assert.equal(standardVoiceAction(authority,threadIdB,now,true,true),"unavailable");
const requestedA = authority.beginInbox();

const messages = [];
const hooks = new Map();
const rtc = [];
const paints = [];
const wire = {
  connected:true,
  on(name, cb) { hooks.set(name,cb); },
  off(name, cb) { if (hooks.get(name) === cb) hooks.delete(name); },
  timeout(ms) {
    assert.equal(ms,5000);
    return { emit(name, body, cb) {
      assert.ok(name.startsWith(STANDARD_VOICE_NAMESPACE));
      messages.push({name,body,cb});
    } };
  },
};
const view = () => paints.at(-1);
const event = (kind,body) => hooks.get(STANDARD_VOICE_NAMESPACE + kind)(body);
const order = () => messages.at(-1);
const accepts = () => order().cb(null,{ok:true});
const lane = new StandardForegroundVoiceLane(wire,authority,true,data=>paints.push(data),data=>rtc.push(data),()=>now);
lane.bind(threadIdA);
assert.deepEqual(order().body,{threadId:threadIdA,estateId:scopeA.estateId,homeId:scopeA.homeId,peerId:peerA});
assert.equal(order().name,STANDARD_VOICE_NAMESPACE+"register");
assert.equal(lane.start(threadIdA),false,"no dial before positive registration ack");
accepts();
assert.equal(lane.start(threadIdB),false,"no dial from another conversation");
assert.equal(lane.start(threadIdA),true);
assert.deepEqual(order().body,{threadId:threadIdA});
assert.equal(lane.start(threadIdA),false,"no duplicate command during pending attempt");
order().cb(null,{ok:false,error:"peer_not_ready"});
assert.equal(standardVoiceInline(threadIdB,view().call,view().failureThreadId),null,"no rejected indication in the other home");
assert.equal(standardVoiceInline(threadIdA,view().call,view().failureThreadId).durable,false,"pre-ring failures are local, not messages");
assert.equal(rtc.length,0);
lane.dismissFailure(threadIdB); assert.equal(view().failureThreadId,threadIdA);
lane.dismissFailure(threadIdA); assert.equal(view().failureThreadId,undefined);

assert.ok(lane.start(threadIdA));
const lateAck = order().cb;
authority.selectScope(scopeB);
assert.equal(order().name,STANDARD_VOICE_NAMESPACE+"unregister");
assert.equal(order().body.threadId,threadIdA);
assert.equal(view().call,null);
assert.equal(rtc.at(-1).kind,"reset","scope change tears down a pending local call");
assert.equal(authority.applyInbox(requestedA,[threadA],now),false,"a response from an old home cannot authorize a new home");
lateAck(null,{ok:true,callId:callIdA,threadId:threadIdA,expiresAt:iso(30_000)});
assert.equal(view().call,null,"late dial acknowledgement ignored after scope change");

const freshB = authority.beginInbox();
assert.equal(authority.applyInbox(freshB,[threadA,threadB],now),true);
assert.equal(authority.applyInbox(freshB,[],now),false,"duplicate delivery may not revoke newer state");
lane.bind(threadIdB);
accepts();
for (const incoming of [
  {threadId:threadIdA,homeId:scopeA.homeId,callerId:peerA},
  {threadId:threadIdB,homeId:scopeA.homeId,callerId:peerB},
  {threadId:threadIdB,homeId:scopeB.homeId,callerId:peerA},
]) event("incoming",{callId:callIdB,expiresAt:iso(30_000),...incoming});
assert.equal(view().call,null);
event("incoming",{callId:callIdB,threadId:threadIdB,homeId:scopeB.homeId,callerId:peerB,expiresAt:iso(30_000)});
assert.equal(view().call.state,"incoming");
assert.equal(lane.control(threadIdA,"accept"),false);
assert.equal(lane.control(threadIdB,"accept"),true);
assert.deepEqual(order().body,{threadId:threadIdB,callId:callIdB});
assert.equal(lane.control(threadIdB,"accept"),false,"one consent request at a time");
const notice = {callId:callIdB,threadId:threadIdB,homeId:scopeB.homeId,state:"accepted",expiresAt:iso(180_000),ice:{iceServers:[{urls:"turn:fixture.invalid"}],iceTransportPolicy:"relay"}};
event("state",{...notice,homeId:scopeA.homeId});
assert.equal(view().call.state,"incoming");
event("state",notice);
assert.equal(view().call.state,"connecting","answer consent never means media connected");
assert.equal(standardVoiceInline(threadIdB,view().call).phase,"Connecting voice call");
assert.equal(lane.signal(threadIdB,callIdB,{kind:"offer",data:{type:"offer",sdp:"m=audio test"}}),false);
assert.equal(lane.signal(threadIdB,callIdB,{kind:"answer",data:{type:"answer",sdp:"m=audio test"}}),true);
assert.deepEqual(order().body,{threadId:threadIdB,homeId:scopeB.homeId,callId:callIdB,kind:"answer",data:{type:"answer",sdp:"m=audio test"}});
const candidate = {candidate:"candidate:synthetic",sdpMLineIndex:0};
assert.equal(lane.signal(threadIdB,callIdB,{kind:"ice",data:candidate}),false,"local ICE waits for acknowledged SDP");
accepts();
assert.equal(lane.signal(threadIdB,callIdB,{kind:"ice",data:candidate}),true);
assert.equal(lane.signal(threadIdB,callIdB,{kind:"answer",data:{type:"answer",sdp:"m=audio duplicate"}}),false);
const rtcBefore = rtc.length;
event("signal",{...notice,kind:"offer",data:{type:"offer",sdp:"m=audio test"},homeId:scopeA.homeId});
assert.equal(rtc.length,rtcBefore);
event("signal",{...notice,kind:"offer",data:{type:"offer",sdp:"m=video blocked"}});
assert.equal(rtc.length,rtcBefore,"the audio-only lane rejects video");
event("signal",{...notice,kind:"offer",data:{type:"offer",sdp:"m=audio test"}});
assert.equal(rtc.length,rtcBefore+1);
lane.media(threadIdB,callIdB,"connected");
assert.equal(standardVoiceInline(threadIdB,view().call).phase,"Ongoing voice call");
assert.equal(standardVoiceInline(threadIdA,view().call),null);
authority.applyInbox(authority.beginInbox(),[],now);
assert.equal(order().name,STANDARD_VOICE_NAMESPACE+"unregister");
assert.equal(view().call,null,"new inbox revocation stops the in-thread call view");
assert.equal(rtc.at(-1).kind,"reset");
assert.equal(lane.control(threadIdB,"accept"),false);

authority.applyInbox(authority.beginInbox(),[threadB],now);
lane.bind(threadIdB);
accepts();
now = startTime + 35_001;
assert.equal(standardVoiceAction(authority,threadIdB,now,true,true),"unavailable");
assert.equal(lane.start(threadIdB),false,"expired grant may not emit start");
assert.equal(order().name,STANDARD_VOICE_NAMESPACE+"unregister");
authority.applyInbox(authority.beginInbox(),[thread(scopeB,threadIdB,peerB)],now);
lane.bind(threadIdB); accepts();
wire.connected=false;
hooks.get("disconnect")();
assert.equal(view().call,null);
assert.equal(lane.start(threadIdB),false);
wire.connected=true;
assert.equal(standardVoiceAction(authority,threadIdB,now,true,true),"unavailable","reconnection requires a new scoped inbox response");
lane.dispose();
assert.equal(hooks.size,0);
console.log("Standard Thread Voice v1: default off, two homes, role/peer checks, stale responses, scoped signals, explicit consent/media, revocation/expiry, no fake history passed.");
