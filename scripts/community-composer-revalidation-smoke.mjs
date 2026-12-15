import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const source=fs.readFileSync("src/hooks/useActiveContext.ts","utf8");
const page=fs.readFileSync("src/app/community/page.tsx","utf8");
assert.match(page,/\}, \[generation\]\)/);
assert.match(page,/contextReady && canUseCommunityWrite/);
assert.match(page,/if\(!isCurrent\(expected\)\)return;\s*const res: any = await communityService.uploadMedia/);
assert.match(page,/if\(isCurrent\(expected\)\)setUploading\(false\)/);
assert.match(page,/event.currentTarget.files\);event.currentTarget.value=""/);
assert.match(page,/\[401,403\].includes\(Number\(error\?\.status\)\)/);
assert.match(page,/useLayoutEffect\(\(\) => \{\s*loadRequestRef.current/);
assert.match(source,/document.addEventListener\("visibilitychange",visible\)/);
// Execute the actual hook with deterministic state/effect scheduling and a controlled transport.
let auth={token:"fixture-a",user:{id:"a"}};
let clock=100000,mode="ok",home="h1",pending,reads=0;
let slots=[],index=0,effects=[],dirty=false;
const listeners=new Map(),storage=new Map();
const target={addEventListener:(k,f)=>{if(!listeners.has(k))listeners.set(k,new Set());listeners.get(k).add(f)},removeEventListener:(k,f)=>listeners.get(k)?.delete(f)};
const event=(k)=>{for(const f of [...(listeners.get(k)||[])])f()};
const localStorage={getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
function equal(a,b){return a&&b&&a.length===b.length&&a.every((x,i)=>Object.is(x,b[i]))}
const react={
 useState(initial){const i=index++;if(!slots[i])slots[i]={value:typeof initial==="function"?initial():initial};return [slots[i].value,v=>{const next=typeof v==="function"?v(slots[i].value):v;if(!Object.is(next,slots[i].value)){slots[i].value=next;dirty=true}}]},
 useRef(value){const i=index++;return (slots[i]??={current:value})},
 useMemo(fn,deps){const i=index++;if(!equal(slots[i]?.deps,deps))slots[i]={deps,value:fn()};return slots[i].value},
 useCallback(fn,deps){return react.useMemo(()=>fn,deps)},
 useEffect(fn,deps){const i=index++;if(!equal(slots[i]?.deps,deps)){const prior=slots[i];slots[i]={deps};effects.push(()=>{prior?.cleanup?.();slots[i].cleanup=fn()})}}
};
function payload(){return {data:{estate_id:"e",home_id:home,estate:{id:"e",name:"Estate"},home:{id:home,name:home},available_homes:[{id:home,estate_id:"e"}]}}}
const api={get:async()=>{reads++;if(mode==="hold")return new Promise(r=>{pending=r});if(mode==="network")throw Error("offline");if(mode==="deny")throw {response:{status:403}};return payload()},post:async(_,body)=>{home=body.home_id;return {data:{ok:true,...body}}}};
const exports={};const sandbox={exports,require:n=>n==="react"?react:n.includes("useSessionStore")?{useSessionStore:{getState:()=>auth}}:n.includes("useAuth")?{default:()=>auth}:{default:api},window:{...target,localStorage,dispatchEvent:e=>event(e.type)},document:{...target,visibilityState:"visible"},navigator:{onLine:true},Date:class extends Date{static now(){return clock}},Event:class{constructor(type){this.type=type}},CustomEvent:class{constructor(type){this.type=type}}};
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,sandbox);
let view;
function render(){index=0;dirty=false;view=exports.default();const work=effects;effects=[];work.forEach(f=>f());return view}
async function settle(){for(let i=0;i<12;i++){await Promise.resolve();if(dirty)render()}return view}
render();await settle();assert.equal(view.ready,true);assert.equal(view.home_id,"h1");
const initialReads=reads;for(let i=0;i<8;i++){event("focus");event("visibilitychange");event("online");}await settle();assert.equal(reads,initialReads,"brief resumes must not refetch");
clock+=20000;mode="hold";const before=reads;event("focus");event("visibilitychange");event("online");render();assert.equal(reads,before+1,"stale events share one request");assert.equal(view.ready,true);assert.equal(view.revalidating,true);pending(payload());await settle();assert.equal(view.ready,true);
clock+=20000;mode="hold";event("visibilitychange");render();assert.equal(view.ready,true);pending(payload());await settle();assert.equal(view.ready,true);
clock+=20000;sandbox.navigator.onLine=false;const offlineReads=reads;event("focus");event("visibilitychange");await settle();assert.equal(reads,offlineReads);assert.equal(view.ready,true);sandbox.navigator.onLine=true;mode="network";event("online");render();await settle();assert.equal(view.ready,true);assert.equal(view.home_id,"h1");
clock+=60000;mode="deny";event("focus");render();await settle();assert.equal(view.ready,false);assert.equal(view.home_id,null);
clock+=60000;mode="ok";event("focus");render();await settle();assert.equal(view.ready,true);
await view.selectContext({estate_id:"e",home_id:"h2"});await settle();assert.equal(view.home_id,"h2");assert.equal(view.ready,true);
clock+=20000;mode="hold";event("focus");render();const old=pending;auth={token:null,user:null};render();await settle();assert.equal(view.ready,false);old(payload());await settle();assert.equal(view.home_id,null);
auth={token:"fixture-b",user:{id:"b"}};home="h3";mode="ok";render();await settle();assert.equal(view.home_id,"h3");
console.log("PASS actual context hook: focus, visibility, transient failure, denial, switch, logout, late response and new account; Community mount/async source guards");

const gateSource=fs.readFileSync("src/lib/resumeRevalidation.ts","utf8");
const gateExports={};vm.runInNewContext(ts.transpileModule(gateSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:gateExports});
let runs=0,release,now=0,eligible=true;
const gate=gateExports.createResumeRevalidation(()=>{runs++;return new Promise(r=>{release=r})},20000,()=>eligible,()=>now);
const first=gate.refresh();await gate.refresh();await gate.refresh(true);assert.equal(runs,1);release();await first;
now=1000;await gate.refresh();assert.equal(runs,1);
now=21000;eligible=false;await gate.refresh();assert.equal(runs,1);
eligible=true;const second=gate.refresh();assert.equal(runs,2);release();await second;gate.dispose();now=50000;await gate.refresh();assert.equal(runs,2);
for(const file of ["src/app/community/page.tsx","src/app/components/OyiConversationWorkspace.tsx","src/app/maintenance/page.tsx"])assert.match(fs.readFileSync(file,"utf8"),/subscribeConsumerResume\(refresh\)/,file);
console.log("PASS resume gate: rapid events, freshness, offline eligibility, in-flight coalescing, disposal; Home, Community, Maintenance integration source checks");
