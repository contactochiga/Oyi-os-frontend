import { redirect } from "next/navigation";
export default async function ActivityPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
 const params=await searchParams;
 const target=new URLSearchParams({view:"activity"});
 if(params.filter==="attention"||params.filter==="alerts")target.set("filter","attention");
 redirect("/notifications?"+target.toString());
}
