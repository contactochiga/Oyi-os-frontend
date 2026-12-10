"use client";
import {useEffect,useState} from "react";
import {communityService,type CommunityComment} from "@/services/communityService";
type MediaRef={index:number;type:"image"|"video";available:boolean};
import CommunityAttachment from "./CommunityAttachment";
function Attachment({postId,item}:{postId:string;item:MediaRef}){
 if(!item.available)return <div className="rounded-xl border border-current/10 p-3 text-xs opacity-70">Attachment unavailable</div>;
 return <div className="overflow-hidden rounded-xl"><CommunityAttachment postId={postId} index={item.index} type={item.type} className="max-h-80 w-full object-contain"/></div>;
}
export default function ConversationCommunityPost({card,estateId}:{card:Record<string,any>;estateId:string|null}){
 const postId=typeof card.post_id==="string"?card.post_id:"";
 const allowed=Boolean(estateId&&postId&&card.estate_id===estateId);
 const [expanded,setExpanded]=useState(card.comments_requested===true);
 const [comments,setComments]=useState<CommunityComment[]>([]);
 const [commentState,setCommentState]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [visible,setVisible]=useState(false);
 const [current,setCurrent]=useState<import("@/services/communityService").CommunityPost|null>(null);
 const [check,setCheck]=useState(0);
 // Historical blocks must not be shown until the canonical post is still
 // visible to this session; never trust the old conversation snapshot alone.
 useEffect(()=>{
   let cancelled=false;setVisible(false);setCurrent(null);setExpanded(card.comments_requested===true);setComments([]);setCommentState("idle");
   if(allowed)communityService.getPost(postId).then(p=>{if(!cancelled&&p?.id===postId&&p.estate_id===estateId){setCurrent(p);setVisible(true);}}).catch(()=>{});
   return()=>{cancelled=true;};
 },[allowed,postId,estateId,check,card.comments_requested]);
 useEffect(()=>{
   if(!visible||!expanded)return;
   let cancelled=false;setCommentState("loading");
   communityService.listComments(postId).then(rows=>{if(!cancelled){setComments(rows);setCommentState("ready");}}).catch(()=>{if(!cancelled)setCommentState("error");});
   return()=>{cancelled=true;};
 },[visible,expanded,postId]);
 if(!allowed)return null;
 if(!visible)return <button type="button" onClick={()=>setCheck(n=>n+1)} className="text-xs underline opacity-70">Verify community post access</button>;
 const media:MediaRef[]=Array.isArray(card.media)?card.media.filter((m:MediaRef)=>Number.isInteger(m.index)&&m.index>=0&&["image","video"].includes(m.type)).slice(0,12):[];
 const date=new Date(current?.created_at||card.created_at||"");
 const rawBody=String(current?.body||"");
 let body=rawBody;
 if(rawBody.startsWith("__OYI_POST_V1__:")){try{body=String(JSON.parse(rawBody.slice("__OYI_POST_V1__:".length)).text||"");}catch{body="";}}
 const currentTitle=String(current?.title||"Community update");
 return <article className="space-y-2 rounded-2xl border border-current/10 p-3">
   <header className="flex items-center justify-between gap-2 text-xs"><span className="font-semibold">{current?.is_official?"Facility announcement":"Community post"}</span>{Number.isFinite(date.getTime())?<time className="opacity-60">{date.toLocaleDateString()}</time>:null}</header>
   {current?.is_urgent?<p className="text-xs font-semibold text-red-500">Urgent notice</p>:null}
   <h3 className="text-sm font-semibold">{currentTitle}</h3>
   {body&&body.trim()!==currentTitle.trim()?<p className="whitespace-pre-wrap break-words text-sm leading-6">{body}</p>:null}
   {media.length?<div className={media.length>1?"grid grid-cols-2 gap-2":"grid gap-2"}>{media.map(item=><Attachment key={item.index} postId={postId} item={item}/>)}</div>:null}
   {Number(card.media_count)>media.length?<p className="text-xs opacity-60">Additional attachments are available in Community.</p>:null}
   <button type="button" onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded} className="text-xs font-medium underline underline-offset-4">{expanded?"Hide discussion":"View discussion"}</button>
   {expanded?<div className="space-y-2 border-t border-current/10 pt-2 text-xs">{commentState==="loading"?"Loading discussion…":commentState==="error"?"Discussion unavailable. Close and reopen to retry.":commentState==="ready"&&!comments.length?"No comments yet.":comments.slice(0,30).map(c=><div key={c.id} className={c.parent_comment_id?"ml-3 border-l border-current/15 pl-2":"py-1"}><p className="whitespace-pre-wrap break-words">{c.content}</p>{c.created_at?<time className="opacity-60">{new Date(c.created_at).toLocaleDateString()}</time>:null}</div>)}</div>:null}
 </article>;
}
