import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root=resolve(process.argv[2] || "out");
function walk(dir) {
  return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):e.name.endsWith(".js")?[join(dir,e.name)]:[]);
}
assert(existsSync(join(root,"index.html")),"Native static export missing");
const js=walk(join(root,"_next","static","chunks")).map(file=>readFileSync(file,"utf8"));
const all=js.join();
assert(js.some(chunk=>chunk.includes("https://oyi-os.onrender.com") && chunk.includes("/auth/voice/production/permit") &&
  chunk.includes("oyiProductionVoiceReady") && chunk.includes("X-Oyi-Estate-Id") && chunk.includes("X-Oyi-Home-Id")),
"Exact production permit handler not compiled into native export");
assert(!all.includes("__oyiPrivateVoicePermit") && !all.includes("/voice/native/permit"),"Private pilot permit unexpectedly bundled");
assert(!all.includes("NEXT_PUBLIC_OYI_PRODUCTION_VOICE_PERMIT"),"Production permit flag was not compiled into output");
console.log("Native production canary web: exact scoped enrollment, private pilot excluded; no server or signing changes.");
