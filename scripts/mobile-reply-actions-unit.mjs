// Local deterministic test of the actual accepted geometry helper. No auth or network.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url),filename=new URL('../src/app/components/OyiMobileReply.tsx',import.meta.url);
const src=readFileSync(filename,'utf8');
const code=ts.transpileModule(src,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const mod={exports:{}};
new Function('require','module','exports',code)(require,mod,mod.exports);
const {replyMenuPosition}=mod.exports;
for(const width of [320,390])for(const offset of [0,60])for(const y of [5,150,450,580]){
 const viewport={left:0,top:offset,width,height:640},anchor={left:width-65,top:y+offset,width:50,height:40},menu={width:240,height:220};
 const p=replyMenuPosition(anchor,viewport,menu);
 assert.ok(p.left>=12&&p.left+menu.width<=width-12);assert.ok(p.top>=offset+12&&p.top+menu.height<=offset+640-12);
}
const workspace=readFileSync(new URL('../src/app/components/OyiConversationWorkspace.tsx',import.meta.url),'utf8');
assert.match(workspace, /!desktop && message.role === "assistant"/);
assert.match(workspace, /reading=\{readingReplyId === message.id\}/);
assert.match(workspace, /onStopReading=\{stopReplyReading\}/);
assert.match(src, /Capacitor.isNativePlatform\(\).*Haptics.impact/);
assert.match(src, /navigator.clipboard.writeText\(text\)/);
assert.match(src, /range.selectNodeContents\(content\)/);
assert.match(src, /onPointerMove=\{/);
assert.match(src, /onPointerCancel=\{cancelPress\}/);
assert.match(src, /aria-pressed=\{helpful\}/);
console.log('PASS: 16 narrow/shifted viewport popup positioning cases, motion cancellation and reply action wiring');
