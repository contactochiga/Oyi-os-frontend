"use client";
import {useEffect,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import {OyiMaintenanceCard,type MaintenanceCardV1,type MaintenanceCardAction} from "oyi-interaction";
import {maintenanceService} from "@/services/maintenanceService";
import {maintenanceMessageAllowed,maintenanceCallAllowed,maintenanceThreadHref} from "@/lib/maintenanceCommunication";
import {armMaintenanceCallIntent,clearMaintenanceCallIntent} from "@/lib/maintenanceCallIntent";
import {useSessionStore} from "@/store/useSessionStore";
function safeAvatar(raw:string|null|undefined){try{const u=new URL(raw||""),o=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL||"");return u.origin===o.origin&&u.pathname.startsWith("/storage/v1/object/public/profile-avatars/")?u.href:null}catch{return null}}
export default function ConversationMaintenanceCard({card,estateId,homeId,live,ready}:{card:MaintenanceCardV1;estateId:string|null;homeId:string|null;live:boolean;ready:boolean}){
 const router=useRouter();const [busy,setBusy]=useState(false),[notice,setNotice]=useState("");const flight=useRef<AbortController|null>(null);
 const current=useRef({estateId,homeId,live,ready});current.current={estateId,homeId,live,ready};
 const scope={estate_id:card.estate_id,home_id:card.home_id};const visible=ready&&card.estate_id===estateId&&card.home_id===homeId;
 useEffect(()=>()=>{flight.current?.abort();flight.current=null},[estateId,homeId,card.request_id]);
 const canMessage=visible&&live&&card.communication.message&&!!card.contact;
 const canCall=canMessage&&card.communication.call&&process.env.NEXT_PUBLIC_OYI_MAINTENANCE_VOICE==="true";
 async function action(kind:MaintenanceCardAction){
  if(!visible||flight.current)return;
  if(kind==="view"){router.push("/maintenance?"+new URLSearchParams({requestId:card.request_id,estateId:card.estate_id,homeId:card.home_id}));return;}
  if(!canMessage||(kind==="call"&&!canCall))return;
  const {token,user}=useSessionStore.getState();if(!token||!user?.id)return;const started=Date.now(),controller=new AbortController();flight.current=controller;setBusy(true);setNotice("");clearMaintenanceCallIntent();
  const valid=()=>!controller.signal.aborted&&current.current.ready&&current.current.live&&current.current.estateId===card.estate_id&&current.current.homeId===card.home_id&&useSessionStore.getState().token===token&&useSessionStore.getState().user?.id===user.id;
  try{
   const detail=await maintenanceService.detail(card.request_id,scope);if(!valid())return;
   if("error" in detail||detail.request.id!==card.request_id||detail.request.technician?.verified!==true||detail.request.technician.id!==card.contact?.id||!maintenanceMessageAllowed(detail.request.communication??detail.communication)||(kind==="call"&&!maintenanceCallAllowed(detail.request.communication??detail.communication))){setNotice("The assignment or communication availability has changed. Ask Oyi again.");return;}
   const result=await maintenanceService.openCommunicationThread(card.request_id,scope,controller.signal);if(!valid())return;
   const href=maintenanceThreadHref(result,{...scope,request_id:card.request_id});if(!href){setNotice("The conversation could not be verified.");return;}
   if(kind==="call"&&!document.hidden){const threadId=new URLSearchParams(href.split("?")[1]).get("threadId");if(threadId)armMaintenanceCallIntent({threadId,requestId:card.request_id,estateId:card.estate_id,homeId:card.home_id,actorId:user.id,peerId:detail.request.technician.id,sessionToken:token},started);}
   router.push(href);
  }catch{if(valid())setNotice("Couldn’t open the work-order conversation.")}finally{if(flight.current===controller){flight.current=null;setBusy(false);}}
 }
 if(!visible)return null;
 return <OyiMaintenanceCard card={card} canView={visible} canMessage={canMessage} canCall={canCall} busy={busy} notice={notice} avatarSrc={safeAvatar(card.contact?.avatar_url)} onAction={kind=>void action(kind)}/>;
}
