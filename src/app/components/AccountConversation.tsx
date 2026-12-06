"use client";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import OyiConversationWorkspace from "./OyiConversationWorkspace";

export default function AccountConversation({workspace,blocked=false}:{workspace:string;blocked?:boolean}){
 const {user}=useAuth();
 const context=useActiveContext();
 if(!user?.id||!context.ready||context.switching||!context.home_id||!context.estate_id)return null;
 return <div inert={blocked} hidden={blocked}><OyiConversationWorkspace key={JSON.stringify([user.id,context.estate_id,context.home_id,context.contextKey,workspace])} embedded embeddedModule="ai" settingsCategory={workspace.startsWith("Settings") ? workspace.split(" · ")[1] || "Overview" : undefined}/></div>;
}
