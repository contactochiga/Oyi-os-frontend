const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");
const source = fs.readFileSync("src/services/nativeVoicePermit.ts", "utf8");
const build = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const ctx = { exports: {} };
vm.runInNewContext(build, ctx);
const check = ctx.exports.isBundledPrivateVoiceLocation;
assert.equal(check(new URL("capacitor://localhost")), true);
assert.equal(check(new URL("https://localhost")), true);
for (const url of ["http://localhost", "capacitor://localhost:8000", "capacitor://example.com", "https://localhost.evil.example", "https://localhost:4430", "file:///tmp/app"]) {
  assert.equal(check(new URL(url)), false, url);
}
const native = fs.readFileSync("ios/App/App/NativeVoiceSplitEnrollment.swift", "utf8");
assert.match(native, /scheme == "capacitor" && port == 0/);
assert.match(native, /guard host == "localhost"/);
console.log("Exact native permit origin smoke passed");
