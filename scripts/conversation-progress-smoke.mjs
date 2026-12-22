import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import vm from "node:vm";
const source = fs.readFileSync("src/services/conversationProgress.ts","utf8");
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2021}}).outputText;
const exports = {};
vm.runInNewContext(compiled,{exports,TextDecoder,ReadableStream,fetch});
const {readConversationStream,canonicalProgressLabel,conversationProgressLabels,canStreamConversation}=exports;
assert.equal(typeof canonicalProgressLabel,"function");
for(const [stage,label] of Object.entries(conversationProgressLabels)) assert.equal(canonicalProgressLabel(stage),label);
for(const stage of [null,undefined,"unknown","constructor","__proto__"]) assert.equal(canonicalProgressLabel(stage),"Working on your request…");
const encode=new TextEncoder();
function stream(parts){return new ReadableStream({start(controller){for(const part of parts)controller.enqueue(encode.encode(part));controller.close()}})}
const line=x=>JSON.stringify(x)+"\n";
const seen=[];
const result=await readConversationStream(stream(['{"type":"stage","stage":"understanding_', 'request","sequence":1}\n',line({type:"stage",stage:"executing_action",sequence:2}),line({type:"stage",stage:"response_prepared",sequence:1}),line({type:"stage",stage:"fake_success",sequence:3}),line({type:"response",ok:true,response:{message:"Done",execution:{status:"unobservable"}}})]),event=>seen.push(event));
assert.equal(result.response.execution.status,"unobservable");
assert.equal(JSON.stringify(seen),JSON.stringify([{stage:"understanding_request",sequence:1},{stage:"executing_action",sequence:2}]));
await assert.rejects(readConversationStream(stream([line({type:"stage",stage:"executing_action",sequence:1})]),()=>{}),/without a final response/);
await assert.rejects(readConversationStream(stream([line({type:"error",ok:false})]),()=>{}),/outcome unavailable/);
await assert.rejects(readConversationStream(stream([line({type:"response",ok:true,response:{message:"x"}}),line({type:"stage",stage:"response_prepared",sequence:1})]),()=>{}),/Unexpected frame/);
assert.equal(canStreamConversation(undefined), false);
assert.equal(canStreamConversation({location:{protocol:"capacitor:"}}), false);
assert.equal(canStreamConversation({location:{protocol:"file:"}}), false);
assert.equal(canStreamConversation({location:{protocol:"https:"}, Capacitor:{isNativePlatform:()=>true}}), false);
assert.equal(canStreamConversation({location:{protocol:"https:"}, Capacitor:{isNativePlatform:()=>false}}), true);
assert.equal(canStreamConversation({location:{protocol:"https:"}}), true);
const service=fs.readFileSync("src/services/oyiService.ts","utf8");
assert.ok(service.includes('adapter: "fetch", responseType: "stream"'));
const moduleSrc = ts.transpileModule(service,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2021,esModuleInterop:true}}).outputText;
const loadService = (window, post) => {
  const exports = {};
  const require = id => id === "./api" ? {post} : id === "./conversationProgress" ?
    {canStreamConversation,readConversationStream} : {};
  vm.runInNewContext(moduleSrc,{exports,require,window,Response});
  return exports.oyiService;
};
const body={ok:true,response:{message:"Fixture reply"}};
for(const window of [
  {location:{protocol:"capacitor:"}},
  {location:{protocol:"https:"},Capacitor:{isNativePlatform:()=>true}},
]) {
  const requests=[];
  const service=loadService(window, (...args)=>{requests.push(args);return Promise.resolve({data:body})});
  const result=await service.chat({message:"What can you help with?"},()=>{});
  assert.equal(result.message,"Fixture reply");
  assert.equal(requests.length,1);
  assert.equal(requests[0][0],"/oyi/runtime/conversation");
  assert.equal(requests[0].length,2);
}
const browserRequests=[];
const browser=loadService({location:{protocol:"https:"}},(...args)=>{
  browserRequests.push(args);
  return Promise.resolve({data:stream([line({type:"stage",stage:"executing_action",sequence:1})]),headers:{"content-type":"application/x-ndjson"}});
});
await assert.rejects(browser.chat({message:"Fixture"},()=>{}),/without a final response/);
assert.equal(browserRequests.length,1);
assert.equal(browserRequests[0][2].responseType,"stream");
assert.ok(service.includes("await new Response(res.data).json()"));
const workspace=fs.readFileSync("src/app/components/OyiConversationWorkspace.tsx","utf8");
assert.ok(workspace.includes("item.id === pendingId && item.pending"));
assert.ok(workspace.includes("canonicalProgressLabel(event.stage)"));
assert.ok(workspace.includes('import { canonicalProgressLabel } from "../../services/conversationProgress";'));
assert.ok(workspace.includes('type: "turn.stage", turnId, stage: event.stage, sequence: event.sequence'));
console.log("Consumer canonical progress stream regression passed");
