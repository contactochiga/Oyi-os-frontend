void (async () => {
const { default: assert } = await import("node:assert/strict");
const { default: fs } = await import("node:fs");
const { default: ts } = await import("typescript");
const { default: vm } = await import("node:vm");
const ctx={exports:{},URLSearchParams};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/lib/maintenanceCommunication.ts","utf8"),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,ctx);
const {maintenanceMessageAllowed,maintenanceThreadHref,maintenanceThreadMode,matchesMaintenanceDestination}=ctx.exports;
const id=n=>`1a000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const scope={request_id:id(1),estate_id:id(2),home_id:id(3)}, receipt={...scope,thread_id:id(4)};
assert(maintenanceMessageAllowed({can_accept:false,can_message:true,can_call:false}));
assert(maintenanceMessageAllowed({can_accept:true,can_message:true,can_call:true}));
for(const invalid of [null,{can_message:true},{can_accept:true,can_message:true,can_call:"true"},
  {can_accept:true,can_message:"true",can_call:false}]) assert(!maintenanceMessageAllowed(invalid));
const target=new URL(maintenanceThreadHref(receipt,scope),"https://consumer.invalid");
assert.equal(target.pathname,"/messages"); assert.equal(target.searchParams.get("threadId"),id(4));
for(const key of Object.keys(receipt)) assert.equal(maintenanceThreadHref({...receipt,[key]:key==="thread_id"?"../bad":id(9)},scope),null);
const job={kind:"maintenance",context:{kind:"maintenance",request_id:id(1),contact_state:"active"}};
assert.equal(maintenanceThreadMode(job),"active");
assert.equal(maintenanceThreadMode({...job,context:{...job.context,contact_state:"history_only"}}),"history_only");
assert.equal(maintenanceThreadMode({kind:"maintenance"}),"unavailable");
assert.equal(maintenanceThreadMode({kind:"direct"}),"ordinary");
assert(!matchesMaintenanceDestination({kind:"direct",context:job.context},id(1)));
assert(!matchesMaintenanceDestination(job,id(9)));
assert(matchesMaintenanceDestination(job,id(1)));
console.log("Scoped maintenance communication read/write and navigation guard fixture passed");
const page=fs.readFileSync("src/app/maintenance/page.tsx","utf8");
assert.match(page,/router\.push\(href\)/,"navigate through the packaged Next runtime rather than reload the Capacitor document");
assert.doesNotMatch(page,/window\.location\.assign\(href\)/);
assert.match(page,/createPortal\(/);
assert.match(page,/aria-label="Message about this request"/);
assert.match(page,/aria-label="Call assigned contact \(unavailable\)"[^>]* disabled /);
assert.doesNotMatch(page,/Ask Oyi about this request/);
})().catch(error => { console.error(error); process.exitCode = 1; });
