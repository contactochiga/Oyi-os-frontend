import {redirect} from "next/navigation";
export default async function LegacyPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const incoming=await searchParams;
 const params=new URLSearchParams({section:"cameras"});
 const id=incoming.cameraId;
 if(typeof id==="string"&&id.trim()&&id.length<=128)params.set("cameraId",id);
 redirect("/security?"+params.toString());
}
