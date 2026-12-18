import assert from "node:assert/strict";
import fs from "node:fs/promises";
import ts from "typescript";

const code = await fs.readFile(new URL("../src/oyi/internalCallReceiver.ts", import.meta.url), "utf8");
const transpile = (source) => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const moduleURL = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const presentation = await fs.readFile(new URL("../src/oyi/pilotCallPresentation.ts", import.meta.url), "utf8");
const transpiled = transpile(code).replace('"./pilotCallPresentation"', JSON.stringify(moduleURL(transpile(presentation))));
const { InternalCallReceiver, foregroundGraceMs, elapsedCallTime } = await import(moduleURL(transpiled));
const scope = "home-test";
const channel = "internal-call:";
const events = new Map();
const sent = [];
let answerAck;
const socket = {
  connected: true,
  on(name, handler) { events.set(name, handler); },
  off(name, handler) { if (events.get(name) === handler) events.delete(name); },
  emit(name, payload, ack) {
    assert.equal(typeof ack, "function", "backend requires a command acknowledgement");
    sent.push({ name, payload });
    ack({ ok: true });
  },
  timeout() {
    return {
      emit(name, payload, ack) {
        sent.push({ name, payload });
        if (name === channel + "signal" && payload.kind === "answer") answerAck = ack;
        else ack(null, { ok: true });
      },
    };
  },
};

let paints = [], closed = 0, captureCount = 0, stopped = 0;
const track = { enabled: true, stop() { stopped++; } };
const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
const negotiation = [];
const peer = {
  connectionState: "new",
  addTrack() { negotiation.push("audio_track"); },
  async setRemoteDescription() { negotiation.push("remote_offer"); },
  async addIceCandidate() { negotiation.push("remote_ice"); },
  async createAnswer() { return { type: "answer", sdp: "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n" }; },
  async setLocalDescription() {
    negotiation.push("local_answer");
    this.onicecandidate({ candidate: { toJSON: () => ({ candidate: "candidate:fixture" }) } });
  },
  close() { closed++; },
};
const receiver = new InternalCallReceiver(socket, scope, s => paints.push(s.phase), () => {}, async () => {
  captureCount++;
  return stream;
}, config => {
  assert.deepEqual(config, { iceServers: [{ urls: "turn:fixture.invalid" }], iceTransportPolicy: "relay" });
  return peer;
});
const invite = (callId, homeId = scope) => events.get(channel + "incoming")({ callId, homeId, expiresAt: Date.now() + 30_000 });
const state = (callId, next, homeId = scope) => events.get(channel + "state")({
  callId, homeId, state: next, ice: { iceServers: [{ urls: "turn:fixture.invalid" }], iceTransportPolicy: "relay" },
});
const signal = (callId, kind, data) => events.get(channel + "signal")({ callId, kind, data });
invite("ignored-before-arm");
assert.deepEqual(paints, []);
receiver.arm();
assert.deepEqual(sent[0], { name: channel + "register", payload: { surface: "consumer", homeId: scope } });
assert.equal(paints.at(-1), "ready");
invite("other-scope", "another-home");
assert.equal(paints.at(-1), "ready");
invite("pilot-1");
assert.equal(paints.at(-1), "incoming");
assert.equal(captureCount, 0, "do not use the microphone before Accept");
await receiver.accept();
assert.equal(captureCount, 1);
assert.equal(sent.at(-1).name, channel + "accept");
state("pilot-1", "accepted", "another-home");
assert.equal(paints.at(-1), "answering");
state("pilot-1", "accepted");
assert.equal(paints.at(-1), "connecting");
assert.equal(receiver.hasPendingMicrophoneConsent(), false);
signal("other-call", "offer", { type: "offer", sdp: "m=audio x" });
signal("pilot-1", "offer", { type: "offer", sdp: "m=video x" });
signal("pilot-1", "ice", { candidate: "candidate:remote" });
signal("pilot-1", "offer", { type: "offer", sdp: "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n" });
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(negotiation, ["audio_track", "remote_offer", "remote_ice", "local_answer"]);
assert.equal(sent.at(-1).payload.kind, "answer");
assert.ok(answerAck);
answerAck(null, { ok: true });
assert.equal(sent.at(-1).payload.kind, "ice", "only relay local candidates once answer acknowledged");
peer.connectionState = "connected";
peer.onconnectionstatechange();
assert.equal(paints.at(-1), "connected");
receiver.toggleMute();
assert.equal(track.enabled, false, "muting changes the actual outgoing microphone track");
receiver.toggleMute();
assert.equal(track.enabled, true);
state("pilot-1", "ended");
assert.equal(paints.at(-1), "ready");
assert.equal(stopped, 1);
assert.equal(closed, 1);
invite("pilot-2");
receiver.decline();
assert.equal(sent.at(-1).name, channel + "decline");
assert.equal(captureCount, 1);
socket.connected = false;
events.get("disconnect")();
assert.equal(paints.at(-1), "off");
receiver.dispose();
assert.equal(events.size, 0);

// A microphone result arriving after cancellation must never reach the peer.
let resolvePending;
socket.connected = true;
const late = new InternalCallReceiver(socket, scope, () => {}, () => {}, () => new Promise(resolve => { resolvePending = resolve; }));
late.arm();
invite("late");
const finishing = late.accept();
assert.equal(late.hasPendingMicrophoneConsent(), true);
assert.equal(foregroundGraceMs(true), 20_000);
assert.equal(foregroundGraceMs(false), 750);
assert.equal(elapsedCallTime(undefined, 90_000), "00:00");
assert.equal(elapsedCallTime(2000, 72_999), "01:10");
assert.equal(elapsedCallTime(10_000, 2000), "00:00");
late.decline();
resolvePending(stream);
await finishing;
assert.equal(stopped, 2);
assert.equal(sent.at(-1).name, channel + "decline");
late.dispose();
console.log("Foreground call receiver: scope, consent, offer/answer, ICE ordering, cleanup and late microphone result passed.");

const dialSent = [];
const dialEvents = new Map();
const dialPaints = [];
let startAck, offerAck, callsToCapture = 0, stops = 0, closeCount = 0;
const dialSocket = {
  connected: true,
  on(name, handler) { dialEvents.set(name, handler); },
  off(name, handler) { if (dialEvents.get(name) === handler) dialEvents.delete(name); },
  emit(name, payload, ack) { dialSent.push({name,payload}); ack({ok:true}); },
  timeout() { return { emit(name,payload,ack) {
    dialSent.push({name,payload});
    if (name === channel + "start") startAck = ack;
    else if (name === channel + "signal" && payload.kind === "offer") offerAck = ack;
    else ack(null,{ok:true});
  } }; },
};
const dialTrack = { enabled: true, stop() { stops++; } };
const dialStream = { getTracks:()=>[dialTrack], getAudioTracks:()=>[dialTrack] };
const dialOrder = [];
const dialPeer = {
  connectionState:"new", addTrack() {},
  async createOffer() { dialOrder.push("offer"); return {type:"offer",sdp:"m=audio test"}; },
  async setLocalDescription() { this.onicecandidate({candidate:{toJSON:()=>({candidate:"candidate:local"})}}); },
  async setRemoteDescription(desc) { dialOrder.push(desc.type); },
  async addIceCandidate() { dialOrder.push("ice"); },
  close() { closeCount++; },
};
const dialer = new InternalCallReceiver(dialSocket,scope,s=>dialPaints.push(s),()=>{},async()=>{callsToCapture++;return dialStream;},()=>dialPeer,"fixture-resident");
const target = {threadId:"fixture-thread",homeId:scope,residentId:"fixture-resident",facilityActorId:"fixture-operator"};
await dialer.start({...target,homeId:"other-home"});
await dialer.start({...target,residentId:"other-resident"});
assert.equal(callsToCapture,0);
assert.deepEqual(dialSent,[]);
await dialer.start(target);
assert.deepEqual(dialSent.map(x=>x.name),[channel+"register",channel+"start"]);
assert.deepEqual(dialSent.at(-1).payload,{threadId:target.threadId,homeId:scope,residentId:target.residentId});
assert.equal(dialPaints.at(-1).phase,"dialing");
const ice = {iceServers:[{urls:"turn:fixture.invalid"}],iceTransportPolicy:"relay"};
const dialState=(id,state,homeId=scope)=>dialEvents.get(channel+"state")({callId:id,homeId,state,ice});
dialState("out-1","accepted","foreign-home");
assert.deepEqual(dialOrder,[]);
dialState("out-1","accepted"); // the acceptance may arrive before the start ack
startAck(null,{ok:true,callId:"out-1",threadId:target.threadId,expiresAt:Date.now()+30000});
await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(dialOrder,["offer"]);
assert.equal(dialPaints.at(-1).phase,"connecting");
assert.equal(dialPaints.at(-1).direction,"outgoing");
assert.equal(dialSent.at(-1).payload.kind,"offer");
offerAck(null,{ok:true});
assert.equal(dialSent.at(-1).payload.kind,"ice","caller awaits offer approval before sending ICE");
const dialSignal=(kind,data)=>dialEvents.get(channel+"signal")({callId:"out-1",kind,data});
dialSignal("offer",{type:"offer",sdp:"m=audio test"});
dialSignal("answer",{type:"answer",sdp:"m=video test"});
dialSignal("ice",{candidate:"candidate:remote"});
dialSignal("answer",{type:"answer",sdp:"m=audio test"});
await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(dialOrder,["offer","answer","ice"]);
dialPeer.connectionState="connected"; dialPeer.onconnectionstatechange();
assert.equal(dialPaints.at(-1).phase,"connected");
dialer.toggleMute();
assert.equal(dialTrack.enabled,false);
dialPeer.connectionState="disconnected"; dialPeer.onconnectionstatechange();
assert.equal(dialPaints.at(-1).phase,"reconnecting");
assert.equal(dialPaints.at(-1).threadId,target.threadId);
dialPeer.connectionState="connected"; dialPeer.onconnectionstatechange();
assert.equal(dialPaints.at(-1).phase,"connected");
dialer.hangup();
assert.equal(stops,1);
assert.equal(closeCount,1);
assert.equal(dialSent.at(-1).name,channel+"hangup");
await dialer.start(target);
const lateStart=startAck;
dialer.hangup(); // cancellation before ack does not leave an orphaned ring
assert.equal(stops,2);
lateStart(null,{ok:true,callId:"late",threadId:target.threadId,expiresAt:Date.now()+30000});
assert.deepEqual(dialSent.at(-1),{name:channel+"hangup",payload:{callId:"late"}});
await dialer.start(target);
startAck(null,{ok:false,error:"facility_not_ready"});
assert.match(dialPaints.at(-1).notice,/isn.t ready/);
assert.equal(stops,3);
dialer.dispose();
assert.equal(dialEvents.size,0);
console.log("Consumer outgoing: one-tap registration, scope checks, early acceptance, audio-only offer/answer ordering, cancellation and unavailable Facility passed.");
