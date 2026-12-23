const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function securityDeskThreadHref(result:unknown,expected:{actor:string;deskId:string;estate_id:string;home_id:string;visitorId?:string}){
  if(!result||typeof result!=="object"||Array.isArray(result))return null;
  const data=result as {thread?:Record<string,unknown>;security_context?:Record<string,unknown>};
  const thread=data.thread;
  const shared=data.security_context;
  const ownerRoute=Boolean(shared?.kind==="visitor_security"&&shared.visitor_id===expected.visitorId&&shared.recipient_id===expected.deskId&&expected.visitorId&&uuid.test(expected.visitorId));
  if(!thread||thread.kind!=="direct"||(thread.title!=="Oyi security desk"&&!ownerRoute)||
    thread.estate_id!==expected.estate_id||thread.home_id!==expected.home_id||
    expected.actor===expected.deskId||typeof thread.id!=="string"||
    ![thread.id,expected.actor,expected.deskId,expected.estate_id,expected.home_id].every(v=>uuid.test(v)))return null;
  if(!([thread.user_a_id,thread.user_b_id].includes(expected.actor)&&[thread.user_a_id,thread.user_b_id].includes(expected.deskId)))return null;
  return "/messages?"+new URLSearchParams({threadId:thread.id,estateId:expected.estate_id,homeId:expected.home_id,securityDesk:"1",...(ownerRoute?{securityVisitorId:expected.visitorId!,securityRecipientId:expected.deskId}:{})});
}
