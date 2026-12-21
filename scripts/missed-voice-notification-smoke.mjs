import assert from "node:assert/strict";
import fs from "node:fs/promises";
import ts from "typescript";
async function load(name) {
  const source = await fs.readFile(new URL("../src/lib/"+name+".ts",import.meta.url),"utf8");
  const compiled = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
  return import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
}
const {conversationUnread} = await load("conversationUnread");
const {consumerNotificationDestination,consumerMissedVoiceDestination} = await load("consumerNotificationDestination");
assert.deepEqual(conversationUnread({unread_count:2,unread_missed_call_count:1}),{text:2,missedCalls:1,total:3});
assert.deepEqual(conversationUnread({unread_missed_call_count:1}),{text:0,missedCalls:1,total:1});
assert.equal(conversationUnread({unread_count:"1",unread_missed_call_count:"3"}).total,0);
assert.equal(conversationUnread({unread_count:NaN,unread_missed_call_count:-5}).total,0);
assert.equal(conversationUnread({unread_count:1,unread_missed_call_count:Infinity}).total,1);
assert.equal(conversationUnread({state:"failed",notification_key:"thread-voice:v1:forge"}).total,0);
assert.equal(conversationUnread({state:"ringing"}).total,0);
assert.equal(conversationUnread({unread_count:Number.MAX_SAFE_INTEGER,unread_missed_call_count:1}).total,Number.MAX_SAFE_INTEGER);
const canonical="1463e353-67f6-4156-a648-000000000004";
const route={routing:{source_type:"message",source_id:canonical,destination:"page",target:{target_type:"message",target_id:canonical,open_as:"page"}}};
assert.equal(consumerNotificationDestination(route),`/messages?threadId=${canonical}`);
assert.equal(consumerNotificationDestination({routing:{...route.routing,destination:"external"}}),null);
console.log("Authoritative merged unread, no badge from transient call/notification, and canonical missed notification route passed.");

const scope={userId:canonical,estateId:canonical,homeId:canonical};
const verified={...route,user_id:canonical,notification_key:"thread-voice:v1:"+canonical,
  payload:{kind:"chat.dm",thread_id:canonical,message_id:canonical,estate_id:canonical,home_id:canonical}};
assert.equal(consumerMissedVoiceDestination(verified,scope),`/messages?threadId=${canonical}`);
assert.equal(consumerMissedVoiceDestination(verified,{...scope,homeId:"different"}),null);
assert.equal(consumerMissedVoiceDestination({...verified,notification_key:"ordinary-message"},scope),null);
assert.equal(consumerMissedVoiceDestination({...verified,user_id:"another-actor"},scope),null);
