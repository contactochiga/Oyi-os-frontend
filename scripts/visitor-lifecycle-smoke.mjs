import assert from "node:assert/strict";
import fs from "node:fs"; import vm from "node:vm"; import ts from "typescript";
const source=fs.readFileSync("src/lib/visitorPass.ts","utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const exports={};vm.runInNewContext(compiled,{exports,Date});
const {readVisitorPassReference,effectiveVisitorStatus,isVisitorActive,isVisitorPending,canShareVisitorPass,verifiedVisitorTimeline,validVisitorPhone}=exports;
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
console.log("Visitor lifecycle: exact reference, no persisted credential, owner-only share, pending approval, verified gate check, terminal history and expiry passed");
