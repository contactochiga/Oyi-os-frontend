"use client";
import {useEffect,useState} from "react";
import API from "@/services/api";
export default function CommunityAttachment({postId,index,type,name,className}:{postId:string;index:number;type:"image"|"video";name?:string|null;className?:string}){
 const [url,setUrl]=useState<string|null>(null),[status,setStatus]=useState<"loading"|"ready"|"unavailable">("loading"),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let live=true;setUrl(null);setStatus("loading");
 API.get("/community/post/"+encodeURIComponent(postId)+"/media/"+index).then(({data})=>{
 if(!live)return;if(data?.post_id!==postId||data?.index!==index||typeof data?.url!=="string"||!data.url.startsWith("https://"))throw Error("Invalid attachment access");
 setUrl(data.url);setStatus("ready");
 }).catch(()=>{if(live)setStatus("unavailable");});
 return()=>{live=false;};},[postId,index,attempt]);
 function failed(){setUrl(null);setStatus("unavailable");}
 if(!url||status!=="ready")return <div className="flex min-h-24 flex-col items-center justify-center gap-2 bg-black/20 p-3 text-center text-xs text-white/60"><span>{status==="loading"?"Loading attachment…":(name||"Attachment")+" unavailable"}</span>{status==="unavailable"&&<button type="button" className="text-sky-200" onClick={()=>setAttempt(v=>v+1)}>Retry</button>}</div>;
 return type==="video"?<video src={url} controls onError={failed} className={className}/>:<img src={url} alt={name||"Community image"} onError={failed} className={className}/>;
}
