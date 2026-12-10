"use client";
import {useEffect,useRef,useState} from "react";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import {communityService,type CommunityComment,type CommunityPost} from "@/services/communityService";
import CommunityCard,{communityCardData,canUseCommunityWrite} from "./CommunityCard";

export default function ConversationCommunityPost({card,estateId}:{card:Record<string,any>;estateId:string|null}){
 const {user}=useAuth();
 const context=useActiveContext();
 const postId=typeof card.post_id==="string"?card.post_id:"";
 const allowed=Boolean(user?.id&&context.ready&&!context.switching&&estateId&&postId&&card.estate_id===estateId&&context.estate_id===estateId);
 const scope=allowed?String(user?.id)+":"+estateId+":"+context.home_id+":"+postId:"";
 const scopeRef=useRef(scope);scopeRef.current=scope;
 const [verified,setVerified]=useState<{scope:string;post:CommunityPost}|null>(null);
 const [expanded,setExpanded]=useState(card.comments_requested===true);
 const [comments,setComments]=useState<CommunityComment[]>([]);
 const [draft,setDraft]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [loadingComments,setLoadingComments]=useState(false);
 const [check,setCheck]=useState(0);
 const mutation=useRef(false);
 const current=verified?.scope===scope&&allowed?verified.post:null;
 useEffect(()=>{
  let cancelled=false;
  setVerified(null);setExpanded(card.comments_requested===true);setComments([]);setDraft("");setError("");setBusy(false);
  if(scope)communityService.getPost(postId).then(p=>{
    if(cancelled||scopeRef.current!==scope)return;
    if(p?.id===postId&&p.estate_id===estateId)setVerified({scope,post:p});
    else setError("This community post is unavailable.");
  }).catch(()=>{if(!cancelled)setError("This community post is unavailable.");});
  return()=>{cancelled=true;};
 },[scope,postId,estateId,check,card.comments_requested]);
 useEffect(()=>{
  if(!current||!expanded)return;
  let cancelled=false;setLoadingComments(true);
  communityService.listComments(postId).then(rows=>{if(!cancelled&&scopeRef.current===scope)setComments(rows);}).catch(()=>{if(!cancelled&&scopeRef.current===scope)setError("Discussion unavailable. Close and reopen to retry.");}).finally(()=>{if(!cancelled)setLoadingComments(false);});
  return()=>{cancelled=true;};
 },[scope,Boolean(current),expanded,postId]);
 // Refresh on return to the tab and after a confirmed mutation on another
 // mounted Community card. Never reuse a response across an account/home switch.
 useEffect(()=>{
  if(!scope||!current)return;
  let cancelled=false,refreshing=false;
  const refresh=async()=>{
   if(cancelled||refreshing||mutation.current||document.visibilityState!=="visible"||scopeRef.current!==scope)return;
   refreshing=true;
   try{
    const p=await communityService.getPost(postId);
    if(cancelled||mutation.current||scopeRef.current!==scope)return;
    if(p?.id!==postId||p.estate_id!==estateId){setVerified(null);setError("Post access could not be verified.");return;}
    setVerified({scope,post:p});
    if(expanded){
     const rows=await communityService.listComments(postId);
     if(!cancelled&&!mutation.current&&scopeRef.current===scope)setComments(rows);
    }
   }catch{if(!cancelled&&scopeRef.current===scope)setError("Community refresh unavailable. Reopen the post to retry.");}
   finally{refreshing=false;}
  };
  const onChange=(event:Event)=>{
   const detail=(event as CustomEvent).detail;
   if(detail?.postId===postId)void refresh();
  };
  window.addEventListener("focus",refresh);
  document.addEventListener("visibilitychange",refresh);
  window.addEventListener("oyi:community-interaction",onChange);
  return()=>{cancelled=true;window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);window.removeEventListener("oyi:community-interaction",onChange);};
 },[scope,Boolean(current),expanded,postId,estateId]);
 const canWrite=Boolean(allowed&&current&&canUseCommunityWrite(user));
 async function refreshPost(expected:string){
  const p=await communityService.getPost(postId);
  if(scopeRef.current!==expected)return;
  if(p?.id!==postId||p.estate_id!==estateId){setVerified(null);throw Error("Post access could not be verified.");}
  setVerified({scope:expected,post:p});
 }
 async function act(kind:"like"|"comment"){
  if(!canWrite||mutation.current||!scope)return;
  const content=draft.trim();if(kind==="comment"&&!content)return;
  const expected=scope;mutation.current=true;setBusy(true);setError("");
  try{
   const result=kind==="like"?await communityService.reactToPost(postId,"like"):await communityService.createComment(postId,{content});
   if(result?.error||result?.fallback||!result)throw Error(result?.error||"Interaction could not be confirmed.");
   if(scopeRef.current!==expected)return;
   if(kind==="comment"){
    setDraft("");
    const rows=await communityService.listComments(postId);
    if(scopeRef.current===expected)setComments(rows);
   }
   await refreshPost(expected);
  }catch(e:any){if(scopeRef.current===expected)setError(e?.message||"Community interaction failed.");}
  finally{mutation.current=false;if(scopeRef.current===expected)setBusy(false);}
 }
 if(!allowed)return null;
 if(!current)return <div className="text-xs text-[color:var(--ois-ink-550)]">{error||"Verifying community post…"} {error?<button type="button" onClick={()=>setCheck(n=>n+1)} className="underline">Retry</button>:null}</div>;
 return <div className="min-w-0">
  <CommunityCard data={communityCardData(current,user)} featured={Boolean(current.is_pinned&&(!current.pinned_until||Date.parse(current.pinned_until)>Date.now()))}
   open={expanded} comments={comments} commentDraft={draft} onCommentDraft={setDraft}
   onToggleComments={()=>{setError("");setExpanded(v=>!v);}}
   onSendComment={()=>void act("comment")} onLike={()=>void act("like")} busy={busy||loadingComments}
   userId={String(user?.id||"")} canWrite={canWrite}/>
  {loadingComments?<p role="status" className="text-xs text-[color:var(--ois-ink-550)]">Loading discussion…</p>:null}
  {error?<p role="alert" className="text-xs text-[color:var(--ois-semantic-danger)]">{error}</p>:null}
 </div>;
}
