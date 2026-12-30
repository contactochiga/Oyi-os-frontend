"use client";
import { useState } from "react";
import { defineOyiSurfaceAdapter, OyiSpatialWorkspace, OyiOperationalBlock, OyiOrb, type OyiWorkspaceAction } from "oyi-interaction";
import "oyi-interaction/styles.css";
import { CONSUMER_MODULES, visibleModules } from "@/lib/moduleRegistry";

const context = { scopeKind: "home" as const, scopeLabel: "Sample property", estateId: "fixture-estate", homeId: "fixture-home", buildingId: "fixture-building" };
const adapter = defineOyiSurfaceAdapter({
  surface:"consumer", context:()=>context,
  navigation:()=>visibleModules({id:"fixture-user",role:"resident"},CONSUMER_MODULES).map(({key,label,href})=>({key,label,href})),
  starterSeeds:()=>[], operationalObject:()=>null,
  historyPolicy:{source:"backend_threads",localFallback:"none",maxThreads:24},uiHints:{voiceEntry:false}
});

export default function SpatialPreviewFixture() {
  const [hasModel,setModel]=useState(true);
  const [selection,setSelection]=useState("Home");
  const [chat,setChat]=useState(false);
  const [target,setTarget]=useState("");
  const choose=(action:OyiWorkspaceAction)=>{
    if(action.kind==="module"){setSelection(action.module.label);setTarget(action.module.href);setChat(true);}
    else{setSelection(action.kind[0].toUpperCase()+action.kind.slice(1));setTarget("");setChat(false);}
  };
  const switcher=<div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",padding:"12px 16px",background:"#101c1d",color:"#e4eeea"}}>
    <strong style={{marginRight:"auto"}}>Oyi · consumer workspace preview</strong>
    <button type="button" onClick={()=>setModel(v=>!v)} style={{border:"1px solid #526765",borderRadius:20,padding:"8px 12px"}}>{hasModel?"Test without a model":"Test with a model"}</button>
  </div>;
  const disclaimer=<p style={{fontSize:12,opacity:.72}}>Layout fixture only. No live data, account, device commands or property model.</p>;
  return <div style={{height:"100dvh",background:"#111b1c",color:"#eaf4f0",display:"flex",flexDirection:"column"}}>
    {switcher}
    <div style={{flex:1,minHeight:0,position:"relative"}}>
      <OyiSpatialWorkspace adapter={adapter} model={hasModel?{modelId:"fixture-model",state:"ready",surface:"consumer",estateId:context.estateId,homeId:context.homeId,buildingId:context.buildingId}:null}
        conversationOnly={<section style={{maxWidth:680,margin:"auto",padding:24}}><OyiOrb size="medium" state="idle"/><h1>Conversation-only fallback</h1><p>The existing signed-in conversation workspace is retained when no model is available.</p>{disclaimer}</section>}
        spatialCanvas={<div style={{position:"absolute",inset:0,background:"radial-gradient(ellipse at 35% 30%,#77928e,#243d40 50%,#102425 85%)",display:"grid",placeItems:"center"}}>
          <svg viewBox="0 0 300 450" aria-label="Illustrative building elevation, not an architectural model" style={{height:"83%",maxWidth:"70%",filter:"drop-shadow(12px 18px 20px #0b2224)"}}>
            <path fill="#1e383a" stroke="#b3cfc7" strokeWidth="1.4" d="M65 385V90Q150 25 235 90V385L150 415Z"/>
            <path fill="#648d8e" opacity=".6" d="M65 90Q150 25 235 90V385L150 415V100Z"/>
            {Array.from({length:11},(_,i)=><path key={i} d={`M65 ${100+i*26} Q150 ${62+i*26} 235 ${100+i*26}`} fill="none" stroke={selection==="Floors"&&i===4?"#a1e5c1":"#c3d5cd"} strokeWidth={selection==="Floors"&&i===4?5:2} opacity=".9"/>)}
            <path d="M150 72V414" stroke="#b9ccc5" strokeWidth="2" opacity=".7"/>
            <text x="150" y="435" textAnchor="middle" fontSize="11" fill="#d5e5df">Schematic spatial fixture</text>
          </svg>
        </div>}
        header={<div style={{padding:"12px 18px",pointerEvents:"none"}}><strong>Sample property</strong><div style={{fontSize:12,opacity:.8}}>Interface review</div></div>}
        panelKind={chat?"conversation":"plan"} activeKey={selection==="Home"?"home":selection==="Floors"?"floors":selection==="Spaces"?"spaces":undefined}
        onNavigate={choose}
        contextPanel={<div style={{padding:14}}>
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:12}}><OyiOrb size="small" state="idle"/><strong>Oyi</strong><button type="button" style={{marginLeft:"auto",opacity:.8}} onClick={()=>setChat(v=>!v)}>{chat?"‹ Plan":"Chat ↗"}</button></div>
          {chat?<><p style={{fontSize:14}}>Preview: {selection}</p><OyiOperationalBlock block={{type:"key_value",title:"Existing structured response",items:[{label:"Module",value:selection},{label:"Existing route",value:target||"Conversation"},{label:"Status",value:"Illustrative only"}]}}/>{disclaimer}</>:<><h2 style={{fontSize:14}}>{selection==="Home"?"Building plan":selection}</h2><svg viewBox="0 0 200 120" style={{width:"100%",border:"1px solid #78958b55",borderRadius:10}} aria-label="Sample spatial plan"><path d="M14 18h172v84H14zm58 0v84m56-84v84M14 60h58m56 0h58" stroke="#a6c1b4" strokeWidth="1.5" fill="#aac9bd22"/><circle cx="100" cy="60" r="5" fill="#84dfb6"/></svg><button type="button" onClick={()=>setChat(true)} style={{width:"100%",marginTop:12,border:"1px solid #78958b55",padding:10,borderRadius:12}}>Ask Oyi about this property</button>{disclaimer}</>}
        </div>}
      />
    </div>
  </div>;
}
