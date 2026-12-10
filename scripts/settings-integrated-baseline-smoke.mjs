import assert from "node:assert/strict";
import fs from "node:fs";
const read=p=>fs.readFileSync("src/app/"+p,"utf8");
const nav=read("components/BottomNav.tsx");
assert.ok(nav.includes('label:"Access"'));
assert.ok(nav.includes('aria-label="More modules"'));
assert.ok(!nav.includes('label: "Visitors"'));
assert.ok(!nav.includes('label: "Services"'));
assert.ok(read("components/ConsumerDesktopRail.tsx").includes("oyi-desktop-account"));
assert.ok(read("settings/page.tsx").includes("PhysicalWorkspaceChrome"));
assert.ok(read("settings/page.tsx").includes("AccountConversation"));
for(const [from,to] of Object.entries({"profile":"/settings","account":"/settings","profile/proximity":"/settings/proximity","devices/integrations":"/settings/connected-systems","support":"/settings/support"}))assert.ok(read(from+"/page.tsx").includes('redirect("'+to+'")'));
console.log("Consolidated Consumer UI and Settings route source contracts passed");

assert.match(read("home/page.tsx"), /redirect\("\/ai"\)/, "Legacy Home must redirect to Oyi Intelligence");
assert.match(read("ai/page.tsx"), /<OyiConversationWorkspace\s*\/>/);
assert.match(nav, /label:"Home",href:href\("intelligence"\)/);
const workspace=read("components/OyiConversationWorkspace.tsx");
assert.match(workspace,/card\.type === "community_post"/);
assert.match(workspace,/estateId=\{activeContext\.estate_id \|\| null\}/);
assert.match(read("components/community/ConversationCommunityPost.tsx"),/<CommunityAttachment/);
console.log("Conversational Home and Community multimedia baseline gates passed");

const community=read("community/page.tsx");
assert.doesNotMatch(community,/onAskOyi|priorityNotices|grid grid-cols-3 gap-2/);
assert.match(community,/unreadCounts\[key\]/);
assert.match(community,/onRefresh=\{\(\)=>load\(\)\}/);
assert.match(community,/uploadFailed/);
