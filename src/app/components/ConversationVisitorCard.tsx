"use client";
import {useSessionStore} from "@/store/useSessionStore";
import VisitorPassCard from "./VisitorPassCard";
import type {VisitorPassReference} from "@/lib/visitorPass";
export default function ConversationVisitorCard({reference,estateId,homeId,ready}:{reference:VisitorPassReference;estateId:string|null;homeId:string|null;ready:boolean}){
  const actor=useSessionStore(s=>s.user?.id),token=useSessionStore(s=>s.token);
  if(!actor||!token||!ready||estateId!==reference.estate_id||homeId!==reference.home_id)return null;
  return <VisitorPassCard reference={reference} actor={actor} compact/>;
}
