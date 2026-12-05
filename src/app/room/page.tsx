import {redirect} from "next/navigation";
export default async function LegacyRoomPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const {roomId}=await searchParams;
 const query=new URLSearchParams();
 if(typeof roomId==="string"&&roomId.trim()&&roomId.length<=128)query.set("roomId",roomId);
 redirect("/spaces"+(query.size?"?"+query.toString():""));
}
