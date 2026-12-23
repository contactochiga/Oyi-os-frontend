"use client";
import VisitorsWorkspace from "@/app/components/VisitorsWorkspace";
import useActiveContext from "@/hooks/useActiveContext";
import RemotePanel from "./RemotePanel";
export default function VisitorPanel({lastUpdated,onInteraction}:{lastUpdated?:number;onInteraction?:()=>void}){
  const active=useActiveContext();
  return <RemotePanel title="Visitors" lastUpdated={lastUpdated}>{active.ready&&!active.switching&&active.home_id&&active.estate_id?
    <VisitorsWorkspace key={active.contextKey} embedded homeId={active.home_id} estateId={active.estate_id} onCreated={onInteraction}/>:<p className="text-sm">Select an authorized home to manage visitors.</p>}</RemotePanel>;
}
