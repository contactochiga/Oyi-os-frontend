import {redirect} from "next/navigation";
export default async function LegacyPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const incoming=await searchParams;
 const params=new URLSearchParams({section:"visitors"});
 const id=incoming.visitorId;
 if(typeof id==="string"&&id.trim()&&id.length<=128)params.set("visitorId",id);
 redirect("/security?"+params.toString());
}
