"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import Link from "next/link";
import {Ellipsis,Zap,Watch} from "lucide-react";
import {usePathname} from "next/navigation";

export function consumerMoreModules(href:(key:string)=>string|undefined){
 return [{label:"Automation",href:href("automation"),Icon:Zap},{label:"Watch",href:href("watch"),Icon:Watch}].filter(item=>Boolean(item.href));
}
export default function ConsumerMoreMenu({modules,active}:{modules:ReturnType<typeof consumerMoreModules>;active:string}){
 const trigger=useRef<HTMLButtonElement>(null), panel=useRef<HTMLDivElement>(null);
 const [position,setPosition]=useState<{left:number;top:number}|null>(null);
 const pathname=usePathname();
 useEffect(()=>setPosition(null),[pathname]);
 useEffect(()=>{
  if(!position)return;
  const dismiss=(e:PointerEvent)=>{const target=e.target as Node;if(!trigger.current?.contains(target)&&!panel.current?.contains(target))setPosition(null);};
  const key=(e:KeyboardEvent)=>{if(e.key==="Escape"){setPosition(null);trigger.current?.focus();}};
  const resize=()=>setPosition(null);
  document.addEventListener("pointerdown",dismiss);document.addEventListener("keydown",key);window.addEventListener("resize",resize);
  return()=>{document.removeEventListener("pointerdown",dismiss);document.removeEventListener("keydown",key);window.removeEventListener("resize",resize);};
 },[position]);
 return <><button ref={trigger} type="button" className="oyi-desktop-nav-link" aria-label="More modules" title="More" aria-expanded={Boolean(position)} aria-controls="oyi-shared-more-panel" onClick={()=>{if(position){setPosition(null);return;}const rect=trigger.current?.getBoundingClientRect();if(rect)setPosition({left:Math.min(rect.right+9,window.innerWidth-224),top:Math.max(8,Math.min(rect.top,window.innerHeight-Math.max(56,modules.length*44+12)-8))});}}><Ellipsis size={20}/></button>{position&&typeof document!=="undefined"?createPortal(<div ref={panel} id="oyi-shared-more-panel" className="oyi-shared-more-panel" style={position} aria-label="Additional modules">{modules.length?modules.map(({label,href,Icon})=><Link key={label} href={href!} aria-current={active===label?"page":undefined} onClick={()=>setPosition(null)}><Icon size={18}/><span>{label}</span></Link>):<p>No additional modules</p>}</div>,document.body):null}</>;
}
