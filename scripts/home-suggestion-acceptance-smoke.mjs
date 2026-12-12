import assert from "node:assert/strict";
import fs from "node:fs";
const source=fs.readFileSync("src/app/components/OyiConversationWorkspace.tsx","utf8");
assert.ok(source.includes("currentHomeSuggestions.length ? currentHomeSuggestions : [...contextual,...ranked,...seeds].slice(0,2)"));
assert.ok(source.includes("data-live-matters={currentHomeSuggestions.length>0}"));
assert.ok(source.includes("!isHomeWelcome && !chatMode"));
assert.ok(source.includes("composer={sharedComposer}"));
assert.ok(source.includes("seenLabels.has(label)||seenPrompts.has(prompt)"));
assert.ok(source.includes("homeSuggestionScopeRef.current!==homeSuggestionScope"));
assert.ok(source.includes("result.scope?.actor_id===actorId&&result.scope.estate_id===estateId&&result.scope.home_id===homeId"));
assert.ok(source.includes("x.id===item.id&&x.prompt===item.prompt"));
assert.ok(source.includes("!candidate||!homeSuggestionScopeRef.current"));
assert.ok(source.includes("!(Date.parse(item.expires_at)>Date.now())"));
assert.ok(source.includes("!(Date.parse(candidate.expires_at)>Date.now())"));
assert.ok(source.includes("if(original)submitSuggestion(original)"));
assert.ok(source.includes("suggestions.slice(0, 3)"));
assert.ok(source.includes("if(!isSuggestionCurrent(expiry))"));
console.log("Home suggestion acceptance source-contract regression passed");

assert.ok(source.includes("description:typeof item.description"));
assert.ok(source.includes("{item.id&&item.description?<small>{item.description}</small>:null}"));

assert.ok(source.includes("candidate.id?.startsWith(\"usage:\")"));
assert.ok(source.includes("target.estate_id!==activeContext.estate_id"));
assert.ok(source.includes("openTarget({...target,open_as:\"page\"});return;"));
