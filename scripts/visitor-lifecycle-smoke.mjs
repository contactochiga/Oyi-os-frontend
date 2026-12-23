import assert from "node:assert/strict";
import fs from "node:fs"; import vm from "node:vm"; import ts from "typescript";
const source=fs.readFileSync("src/lib/visitorPass.ts","utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const exports={};vm.runInNewContext(compiled,{exports,Date,URLSearchParams});
const {readVisitorPassReference,effectiveVisitorStatus,isVisitorActive,isVisitorPending,canShareVisitorPass,verifiedVisitorTimeline,validVisitorPhone,validateVisitorCreateDraft,VISITOR_DURATION_HOURS}=exports;
const ref={type:"visitor_pass",version:1,visitor_id:"11111111-1111-4111-8111-111111111111",home_id:"22222222-2222-4222-8222-222222222222",estate_id:"33333333-3333-4333-8333-333333333333",access_code:"00000042"};
const parsed=readVisitorPassReference(ref);assert.equal(parsed.visitor_id,ref.visitor_id);assert.equal(parsed.access_code,undefined);assert.equal(readVisitorPassReference({...ref,version:2}),null);
const pass={...ref,created_by:"actor",expires_at:"2031-12-22T12:00:00Z",status:"active"};
const now=Date.parse("2031-12-22T11:00:00Z"),later=Date.parse("2031-12-22T13:00:00Z");
assert.equal(isVisitorPending(pass,now),true);assert.equal(isVisitorActive(pass,now),false);assert.equal(isVisitorPending(pass,later),false);
assert.equal(canShareVisitorPass(pass,"actor",now),true);assert.equal(canShareVisitorPass(pass,"other",now),false);assert.equal(canShareVisitorPass(pass,"actor",later),false);
for(const status of ["approved","entered","exited","denied"]){
  const row={...pass,status};
  assert.equal(isVisitorActive(row,now),["approved","entered"].includes(status));
  assert.equal(canShareVisitorPass(row,"actor",now),status==="approved");
  assert.equal(effectiveVisitorStatus(row,later),status==="approved"?"expired":status);
}
assert.equal(verifiedVisitorTimeline([{type:"verified",at:"2031-12-22T11:00:00Z"},{type:"invented",at:"2031-12-22T11:00:00Z"}]).length,1);
assert.equal(validVisitorPhone("+234 800 123 4567"),true);assert.equal(validVisitorPhone("123456abc"),false);
const valid={name:" X ",phone:" +234 (800) 123-4567 ",purpose:" Test visit ",expires_hours:12,navigation_mode:"code"};
const normalized=validateVisitorCreateDraft(valid);
assert.equal(normalized.ok,true);assert.equal(normalized.payload.name,"X");assert.equal(normalized.payload.phone,"+2348001234567");assert.equal(normalized.payload.purpose,"Test visit");assert.equal(normalized.payload.expires_hours,12);
assert.deepEqual(Array.from(VISITOR_DURATION_HOURS),[1,2,3,4,5,6,7,8,9,10,11,12]);
for(const hours of VISITOR_DURATION_HOURS)assert.equal(validateVisitorCreateDraft({...valid,expires_hours:hours}).ok,true);
for(const invalid of [{expires_hours:0},{expires_hours:13},{expires_hours:24},{expires_hours:1.5},{expires_hours:"3"},{expires_hours:NaN},{name:" "},{name:"a".repeat(81)},{name:"A\u200dB"},{name:"A\u0007B"},{phone:"+234.8001234567"},{phone:"080\t12345678"},{phone:"080\u00a012345678"},{phone:"123456"},{phone:"1".repeat(16)},{purpose:"a".repeat(241)},{purpose:"visit\u200btest"},{navigation_mode:"link"}]) assert.equal(validateVisitorCreateDraft({...valid,...invalid}).ok,false,JSON.stringify(invalid));
assert.equal(validateVisitorCreateDraft({...valid,name:"a".repeat(80),purpose:"a".repeat(240)}).ok,true);
assert.equal(validateVisitorCreateDraft({...valid,expires_hours:undefined,navigation_mode:undefined}).payload.expires_hours,undefined);
const svcSrc=fs.readFileSync("src/services/visitorService.ts","utf8"),compiledSvc=ts.transpileModule(svcSrc,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
const calls=[],svcExports={};vm.runInNewContext(compiledSvc,{exports:svcExports,require:(name)=>name==="./api"?{__esModule:true,default:{post:async(route,body)=>{calls.push({route,body});return {data:{ok:true}};}}}:exports});
for(const invalid of [{expires_hours:24},{phone:"080.12345678"},{name:"A\u200dB"},{purpose:"a".repeat(241)},{navigation_mode:"link"}]){
  const result=await svcExports.visitorService.create({...valid,...invalid});assert.ok(result.error);assert.equal(calls.length,0);
}
await svcExports.visitorService.create({...valid,estate_id:ref.estate_id,home_id:ref.home_id});assert.equal(calls.length,1);assert.equal(calls[0].body.phone,"+2348001234567");assert.equal(calls[0].body.expires_hours,12);assert.equal(calls[0].body.home_id,ref.home_id);
console.log("Canonical visitor inputs: all 1–12 hours, exact boundaries, control-character/phone rejection and no invalid service POST passed");
console.log("Visitor lifecycle: exact reference, no persisted credential, owner-only share, pending approval, verified gate check, terminal history and expiry passed");

const {conversationVisitorPresentation}=exports;
const scope={estate_id:ref.estate_id,home_id:ref.home_id};
const legacy="Fixture John's visitor pass is awaiting approval. Open the pass for current details and sharing if eligible.";
const linked=conversationVisitorPresentation(legacy,[ref],scope);
assert.equal(linked.text,"Here is the visitor pass.");
assert.equal(linked.linkText,"Open the pass for current details");
assert.equal(linked.href,"/security?section=visitors&visitorId="+ref.visitor_id);
assert.doesNotMatch(JSON.stringify(linked),/00000042/);
assert.equal(conversationVisitorPresentation(legacy,[ref],{...scope,home_id:"wrong"}),null);
assert.equal(conversationVisitorPresentation(legacy,[ref,ref],scope),null);
assert.equal(conversationVisitorPresentation(legacy,[{...ref,visitor_id:"javascript:alert(1)"}],scope),null);
assert.equal(conversationVisitorPresentation("Visitor pass created and verified for John.",[ref],scope).text,"Visitor pass created and verified for John.");
console.log("Compact visitor caption: exact scope, neutral historic status, inline safe route and creation truth preserved.");

const cardSource=fs.readFileSync("src/app/components/VisitorPassCard.tsx","utf8");
const conversationCardSource=fs.readFileSync("src/app/components/ConversationVisitorCard.tsx","utf8");
const workspaceSource=fs.readFileSync("src/app/components/OyiConversationWorkspace.tsx","utf8");
assert.match(conversationCardSource,/actor=\{actor\} compact/);
assert.doesNotMatch(cardSource,/View pass details/);
assert.match(cardSource,/!compact&&verifiedVisitorTimeline/);
assert.match(cardSource,/canShareVisitorPass\(v,actor/);
assert.match(workspaceSource,/href=\{visitorPresentation.href\}/);

assert.match(cardSource,/OyiOperationalProgress label="Visitor progress" variant="milestones"/);
assert.match(workspaceSource,/className="oyi-inline-detail-link"><OyiDetailLinkText>/);
