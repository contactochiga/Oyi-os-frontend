const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const {createContext,runInContext}=require("node:vm");
const paths=["nativeProductionVoicePermit"];
const appId="71234567-0000-4000-8000-000000000001";
const permitId="71234567-0000-4000-8000-000000000002";
const b64=(n,fill)=>Buffer.alloc(n,fill).toString("base64url");
const scope={actorId:appId,estateId:appId,homeId:appId};
const hint={v:1,installationId:appId,nonce:b64(32,4),publicKeySpki:b64(91,3)};
const data=()=>({permitId,permit:b64(32,5),expiresAt:new Date(Date.now()+20_000).toISOString()});
function load(window,env,fetch,navigator={onLine:true}){
  const modules={};
  const ctx=createContext({window,navigator,process:{env},fetch,AbortController,Event,setTimeout,clearTimeout});
  for(const name of paths){
    const script=ts.transpileModule(fs.readFileSync(`src/services/${name}.ts`,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const module={exports:{}};
    runInContext(`(function(module,exports,require){${script}})`,ctx)(module,module.exports,key=>modules[key]);
    modules["./"+name]=module.exports;
  }
  return modules["./nativeProductionVoicePermit"];
}
(async()=>{
  let bearer="first";
  let sent=0;
  const base=Object.assign(new EventTarget(),{location:{protocol:"capacitor:",hostname:"localhost",port:""},
    Capacitor:{isNativePlatform:()=>true,getPlatform:()=>"ios"}});
  const bad={...base,location:{...base.location,hostname:"other"}};
  let ready=0,invalid=0;
  const handlers={oyiProductionVoiceReady:{postMessage(x){assert.equal(JSON.stringify(x),JSON.stringify(scope));ready++;assert.equal(typeof base.__oyiProductionVoicePermit,"function");}},
    oyiProductionVoiceInvalidate:{postMessage(x){assert.ok(x===null||x==="logout");invalid++;}}};
  base.webkit={messageHandlers:handlers};
  bad.webkit=base.webkit;
  const env={NEXT_PUBLIC_OYI_PRODUCTION_VOICE_PERMIT:"true"};
  load(base,{},()=>{throw Error("disabled");}).bindProductionVoicePermit(()=>bearer,scope);
  assert.equal(ready,0);
  load(bad,env,()=>{throw Error("wrong origin");}).bindProductionVoicePermit(()=>bearer,scope);
  const https={...base,location:{...base.location,protocol:"https:"}};
  load(https,env,()=>{throw Error("wrong scheme");}).bindProductionVoicePermit(()=>bearer,scope);
  assert.equal(ready,0);
  let wait;
  const api=load(base,env,async(url,opts)=>{
    sent++;
    assert.equal(url,"https://oyi-os.onrender.com/auth/voice/production/permit");
    assert.equal(opts.headers.Authorization,`Bearer ${bearer}`);
    assert.equal(opts.redirect,"error"); assert.equal(opts.credentials,"omit");
    assert.deepEqual(JSON.parse(opts.body),hint);
    assert.equal(opts.headers["X-Oyi-Estate-Id"],scope.estateId);
    assert.equal(opts.headers["X-Oyi-Home-Id"],scope.homeId);
    if(sent===2) await new Promise(r=>{wait=r;});
    return {ok:true,json:async()=>data()};
  });
  assert.equal(base.__oyiProductionVoicePermit,undefined);
  const stop=api.bindProductionVoicePermit(()=>bearer,scope);
  assert.equal(ready,1);
  assert.equal(await base.__oyiProductionVoicePermit({...hint,actorId:appId}),null);
  assert.equal(sent,0);
  assert.equal((await base.__oyiProductionVoicePermit(hint)).permitId,permitId);
  const pending=base.__oyiProductionVoicePermit(hint);
  bearer="other";wait();
  assert.equal(await pending,null);
  api.invalidateProductionVoicePermit();
  assert.equal(invalid,1);
  stop();assert.equal(base.__oyiProductionVoicePermit,undefined);
  let logoutPosts=0;
  const online=load(base,env,async(url,opts)=>{
    logoutPosts++;
    assert.equal(url,"https://oyi-os.onrender.com/auth/logout");
    assert.equal(opts.method,"POST"); assert.equal(opts.body,"{}");
    return {ok:true,json:async()=>({ok:true,voiceRevoked:true})};
  });
  assert.equal(await online.revokeProductionVoiceBeforeLogout("ordinary-fixture"),true);
  const unconfirmed=load(base,env,async()=>({ok:true,json:async()=>({ok:true,voiceRevoked:false})}));
  assert.equal(await unconfirmed.revokeProductionVoiceBeforeLogout("ordinary-fixture"),false);
  const offline=load(base,env,async()=>{throw Error("offline network");},{onLine:false});
  assert.equal(offline.revokeProductionVoiceBeforeLogout("ordinary-fixture"),null);
  assert.equal(logoutPosts,1);
  console.log("WK permit fixture: no flag/wrong origin, ready after hook, exact hints, permit-only reply, session-change cancellation.");
})().catch(error=>{console.error(error);process.exitCode=1;});
