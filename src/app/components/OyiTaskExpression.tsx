"use client";
import { Activity, AlertCircle, ArrowRight, Bell, Clock3, LayoutGrid, Lightbulb, ShieldCheck, Users, Wallet, Wrench, Zap } from "lucide-react";
import { actionResultView } from "oyi-interaction";
type Evidence={pending?:boolean;content?:string;execution?:Record<string,any>;resolved_turn?:Record<string,any>;navigation_route?:string|null;state?:string;confirmations?:unknown[];approvalRequired?:boolean};
export function taskExpression(e:Evidence){
 if(e.pending)return {label:e.content||"Working on your request…",domain:"pending",tone:"neutral"};
 const action=e.execution?.action;
 const operation=String(action?.requested_operation||e.execution?.workflow?.operation||e.resolved_turn?.operation||"");
 const domain=/automation/.test(operation)?"automation":/scene/.test(operation)?"scene":/device|channel|switch/.test(operation)?"device":/visitor/.test(operation)?"visitor":/maintenance/.test(operation)?"maintenance":/wallet|payment/.test(operation)?"wallet":/notification/.test(operation)?"notification":/^community\./.test(operation)?"community":/^messages?\./.test(operation)?"message":/^utilit/.test(operation)?"utility":"general";
 const view=actionResultView({execution:e.execution});
 if(e.confirmations?.length||e.approvalRequired||e.state==="approval_required"||view?.awaiting_user)return {label:"Approval required",domain:"approval",tone:"warning"};
 if(view?.verified&&action?.status==="confirmed"){
 const labels:Record<string,string>={"automation.create":"Automation activated","automation.edit":"Automation updated","automation.pause":"Automation paused","automation.resume":"Automation resumed","automation.delete":"Automation deleted","maintenance.request.create":"Maintenance request submitted"};
 return {label:labels[operation]||(domain==="device"?"Device action confirmed":domain==="visitor"?"Visitor action confirmed":domain==="scene"?"Scene action confirmed":domain==="community"?(/like|reaction/.test(operation)?"Reaction verified":/comment/.test(operation)?"Comment verified":"Community update verified"):domain==="message"?"Message saved":domain==="notification"?"Notification updated":domain==="maintenance"?"Maintenance update verified":domain==="wallet"?"Wallet operation verified":domain==="utility"?"Utility operation verified":"Operation verified"),domain,tone:"success"};
 }
 if(["failed","action_failed","denied","unavailable"].includes(e.state||"")||/^(failed|provider_rejected|timed_out|mismatch|denied)$/.test(String(action?.status||"")))return {label:"Unable to complete",domain:"failure",tone:"danger"};
 if(view||action){const status=String(action?.status||"");if(status==="cancelled")return {label:"Action cancelled",domain,tone:"neutral"};return {label:view?.terminal?"Outcome not verified":"Awaiting confirmation",domain,tone:"warning"};}
 if(e.navigation_route)return {label:"Workspace ready to open",domain:"navigation",tone:"neutral"};
 return null;
}
const icons={automation:Zap,scene:LayoutGrid,device:Lightbulb,visitor:Users,maintenance:Wrench,wallet:Wallet,notification:Bell,community:Users,message:Activity,utility:Zap,general:Activity,approval:ShieldCheck,failure:AlertCircle,navigation:ArrowRight,pending:Clock3};
export default function OyiTaskExpression({evidence}:{evidence:Evidence}){
 const state=taskExpression(evidence);if(!state)return null;
 const Icon=icons[state.domain as keyof typeof icons]||Activity;
 return <span role="status" className="oyi-turn-progress oyi-task-expression" data-tone={state.tone}>{evidence.pending?<span className="oyi-turn-progress-dot" aria-hidden="true"/>:<Icon size={16} aria-hidden="true"/>}{state.label}</span>;
}
