"use client";
import {useEffect,useState} from "react";
import AccountConversation from "./AccountConversation";
export default function MobileAccountComposer({workspace,blocked=false}:{workspace:string;blocked?:boolean}){
 const [mobile,setMobile]=useState(false);
 useEffect(()=>{const query=window.matchMedia("(max-width:1023px)");const update=()=>setMobile(query.matches);update();query.addEventListener("change",update);return()=>query.removeEventListener("change",update);},[]);
 return mobile?<AccountConversation workspace={workspace} blocked={blocked}/>:null;
}
