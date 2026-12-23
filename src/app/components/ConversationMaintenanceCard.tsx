"use client";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {useRouter} from "next/navigation";
import {OyiMaintenanceCard,OyiMaintenanceRequestLink,OyiDetailLinkText,type MaintenanceCardV1,type MaintenanceCardAction} from "oyi-interaction";
import {maintenanceService} from "@/services/maintenanceService";
import {maintenanceMessageAllowed,maintenanceThreadHref} from "@/lib/maintenanceCommunication";
import {useSessionStore} from "@/store/useSessionStore";
import { trustedMaintenanceAvatar } from "@/lib/maintenanceAvatar";
import {useLiveMaintenanceCard} from "./useLiveMaintenanceCard";
export default function ConversationMaintenanceCard({card:snapshot,estateId,homeId,live,ready,renderCaption}:{card:MaintenanceCardV1;estateId:string|null;homeId:string|null;live:boolean;ready:boolean;renderCaption?:(link:ReactNode)=>ReactNode}){
 const router=useRouter();const [busy,setBusy]=useState(false),[notice,setNotice]=useState("");const flight=useRef<AbortController|null>(null);
 const actor=useSessionStore(s=>s.user?.id);const token=useSessionStore(s=>s.token);
 const visible=!!actor&&!!token&&ready&&snapshot.estate_id===estateId&&snapshot.home_id===homeId;
 const hydration=useLiveMaintenanceCard(snapshot,visible,actor,token);const card=hydration.card;
 const current=useRef({estateId,homeId,live,ready,fresh:hydration.fresh,contactId:card.contact?.id});current.current={estateId,homeId,live,ready,fresh:hydration.fresh,contactId:card.contact?.id};
 const scope={estate_id:card.estate_id,home_id:card.home_id};
 useEffect(()=>()=>{flight.current?.abort();flight.current=null},[estateId,homeId,card.request_id]);
 const canMessage=visible&&hydration.fresh&&card.communication.message&&!!card.contact;
 const canCall=false; // Public text release does not include the private native voice pilot.
 async function action(kind:MaintenanceCardAction){
  if(!visible||hydration.denied||flight.current)return;
  if(kind==="view"){router.push("/maintenance?"+new URLSearchParams({requestId:card.request_id,estateId:card.estate_id,homeId:card.home_id}));return;}
  if(!canMessage||(kind==="call"&&!canCall))return;
  const {token,user}=useSessionStore.getState();if(!token||!user?.id)return;const controller=new AbortController();flight.current=controller;setBusy(true);setNotice("");
  const valid=()=>!controller.signal.aborted&&current.current.ready&&current.current.fresh&&current.current.contactId===card.contact?.id&&current.current.estateId===card.estate_id&&current.current.homeId===card.home_id&&useSessionStore.getState().token===token&&useSessionStore.getState().user?.id===user.id;
  try{
   const detail=await maintenanceService.detail(card.request_id,scope);if(!valid())return;
   if("error" in detail||detail.request.id!==card.request_id||detail.request.technician?.verified!==true||detail.request.technician.id!==card.contact?.id||!maintenanceMessageAllowed(detail.request.communication??detail.communication)){setNotice("The assignment or communication availability has changed. Ask Oyi again.");return;}
   const result=await maintenanceService.openCommunicationThread(card.request_id,scope,controller.signal);if(!valid())return;
   const href=maintenanceThreadHref(result,{...scope,request_id:card.request_id});if(!href){setNotice("The conversation could not be verified.");return;}
   router.push(href);
  }catch{if(valid())setNotice("Couldn’t open the work-order conversation.")}finally{if(flight.current===controller){flight.current=null;setBusy(false);}}
 }
 if(!visible)return renderCaption?<>{renderCaption(null)}</>:null;
 const detailLink=hydration.denied?null:<button type="button" className="oyi-inline-detail-link" disabled={busy} onClick={()=>void action("view")}><OyiDetailLinkText>View request</OyiDetailLinkText></button>;
 return <>{renderCaption?.(detailLink)}<div ref={hydration.ref} className={renderCaption?"mt-3":undefined}>{hydration.denied?<p role="status">Request unavailable in this home.</p>:<>{!renderCaption?<OyiMaintenanceRequestLink available={visible} busy={busy} onAction={()=>void action("view")}/>:null}<OyiMaintenanceCard card={card} canView={visible} canMessage={canMessage} canCall={canCall} busy={busy} notice={notice||(hydration.stale?"Status may have changed. Reconnect to refresh.":hydration.loading?"Checking latest request status…":undefined)} avatarSrc={trustedMaintenanceAvatar(card.contact?.avatar_url, process.env.NEXT_PUBLIC_OYI_AVATAR_ORIGIN || process.env.NEXT_PUBLIC_SUPABASE_URL)} onAction={kind=>void action(kind)}/></>}</div></>;
}
