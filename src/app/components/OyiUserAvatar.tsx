"use client";
import {useState} from "react";
export default function OyiUserAvatar({name,url,className="h-9 w-9"}:{name:string;url?:string|null;className?:string}){
 const [failed,setFailed]=useState("");
 const words=name.trim().split(/\s+/).filter(Boolean);
 const initials=(words.length>1?words[0][0]+words[words.length-1][0]:name.slice(0,2)).toUpperCase()||"?";
 const src=typeof url==="string"?url.trim():"";
 return <span className={"oyi-user-avatar relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full text-xs font-semibold "+className} aria-hidden="true">{initials}{src&&src!==failed?<img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" onError={()=>setFailed(src)}/>:null}</span>;
}
