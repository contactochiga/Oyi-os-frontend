import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
const source=fs.readFileSync("src/lib/appearancePreference.ts","utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText;
const {resolveAppearance}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
assert.equal(resolveAppearance("dark",true),"dark");
assert.equal(resolveAppearance("light",false),"light");
assert.equal(resolveAppearance("system",true),"light");
assert.equal(resolveAppearance("system",false),"dark");
assert.equal(resolveAppearance(undefined,true),"dark");
assert.ok(fs.readFileSync("src/app/components/AppearanceBridge.tsx","utf8").includes('s.owner===String(user?.id||"")'));
console.log("Appearance activation and account isolation contracts passed");

assert.doesNotMatch(source,/NEXT_PUBLIC_OYI_APPEARANCE_PREVIEW/);
const settings=fs.readFileSync("src/app/settings/page.tsx","utf8");
for(const option of ['value="dark"','value="light"','value="system"'])assert.ok(settings.includes(option));
assert.doesNotMatch(settings,/appearancePreviewEnabled|light theme under validation/);
assert.match(fs.readFileSync("src/app/components/AppearanceBridge.tsx","utf8"),/media.addEventListener\("change",apply\)/);
