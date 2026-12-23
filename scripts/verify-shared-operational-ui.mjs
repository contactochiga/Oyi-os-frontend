// Fail closed before deployment if the shared UI package or compiled chunk is stale.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import * as interaction from "oyi-interaction";
const require=createRequire(import.meta.url);
for(const key of ["OyiDetailLinkText","OyiOperationalProgress","OyiMaintenanceRequestLink","OyiMaintenanceCard"]) {
  assert.equal(typeof interaction[key],"function",`Shared interaction export unavailable: ${key}. Run a clean npm ci.`);
}
const css=readFileSync(require.resolve("oyi-interaction/styles.css"),"utf8");
for(const marker of ["oyi-inline-detail-link__arrow","oyi-operational-progress"])assert.ok(css.includes(marker),`Stale interaction CSS: ${marker}`);
if(process.argv.includes("--clean")){
  // Next restores a webpack cache keyed before the shared package changed.
  // A valid node_modules import is not proof that cached client modules are valid.
  // Only generated Next build artifacts are removed; application data is untouched.
  assert.ok(existsSync("next.config.ts")||existsSync("next.config.js")||existsSync("next.config.mjs"),"Run from the app checkout");
  rmSync(".next",{recursive:true,force:true});
  console.log("Removed stale generated Next.js compilation cache");
}
if(process.argv.includes("--bundle")){
  const root=".next/static/chunks";
  assert.ok(existsSync(root),"No generated Next.js client chunks");
  function files(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):e.name.endsWith(".js")?[join(dir,e.name)]:[]);}
  const markers=new Set(["oyi-inline-detail-link__arrow","oyi-operational-progress"]);
  for(const path of files(root)){const body=readFileSync(path,"utf8");for(const marker of markers)if(body.includes(marker))markers.delete(marker);if(!markers.size)break;}
  assert.equal(markers.size,0,`Compiled shared UI exports missing: ${[...markers].join(", ")}`);
}
console.log("Shared interaction exports and styles verified"+(process.argv.includes("--bundle")?" in emitted client chunks":""));
