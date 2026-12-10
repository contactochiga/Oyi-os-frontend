"use client";
import OyiUserAvatar from "@/app/components/OyiUserAvatar";
import {AlertTriangle,Building2,ChevronRight,HelpCircle,Image as ImageIcon,Megaphone,MessageCircle,Send,ShieldCheck,ThumbsUp,Users,Video,Wrench} from "lucide-react";
import CommunityAttachment from "./CommunityAttachment";
import LiveSessionPlayer from "./LiveSessionPlayer";
import type {CommunityComment} from "@/services/communityService";
const BODY_META_PREFIX="__OYI_POST_V1__:";
type TabKey="all"|"announcements"|"urgent"|"discussions"|"media"|"questions"|"events"|"live"|"neighbours";
type PostAttachment={id:string;type:"image"|"video";url:string;name?:string|null};
function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function when(value?: string | null) {
  if (!value) return "Now";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Now";
  const diff = Date.now() - date.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function normalizeText(value: any) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function parseBody(post: any) {
  const raw = String(post?.body ?? post?.content ?? "");
  if (!raw.startsWith(BODY_META_PREFIX)) return { text: raw, attachments: mediaFromPost(post), liveLink: post?.live_link || null };
  try {
    const json = JSON.parse(raw.slice(BODY_META_PREFIX.length));
    return {
      text: String(json?.text || ""),
      attachments: mediaFromPost({ media: json?.attachments }),
      liveLink: json?.liveLink ? String(json.liveLink) : post?.live_link || null,
    };
  } catch {
    return { text: raw, attachments: mediaFromPost(post), liveLink: post?.live_link || null };
  }
}

function mediaFromPost(post: any): PostAttachment[] {
  const media = Array.isArray(post?.media) ? post.media : [];
  return media
    .map((item: any, index: number) => ({
      id: String(item?.id || `${index}`),
      type: item?.type === "video" || item?.mediaType === "video" ? "video" : "image",
      url: String(item?.url || ""),
      name: item?.name ? String(item.name) : null,
    }))
    .filter((item: PostAttachment) => Boolean(item.url));
}

function categoryFor(post: any): Exclude<TabKey, "all"> {
  const category=String(post?.category||"").toLowerCase();
  if(category==="live"||post?.live_session)return "live";
  if(category==="event"&&post?.is_official===true)return "events";
  if(post?.is_official===true&&post?.is_urgent===true)return "urgent";
  if(post?.is_official===true)return "announcements";
  if(category==="question")return "questions";
  if(category==="media"||mediaFromPost(post).length)return "media";
  return "discussions";
}

function toneFor(tab: TabKey) {
  if (tab === "urgent") return { Icon: AlertTriangle, ring: "text-[color:var(--ois-semantic-danger)] border-red-300/18 bg-red-500/12 shadow-[0_0_16px_rgba(248,113,113,0.16)]", chip: "text-[color:var(--ois-semantic-danger)] bg-red-500/12 border-red-300/18" };
  if (tab === "announcements") return { Icon: Megaphone, ring: "text-[color:var(--ois-semantic-success)] border-emerald-300/15 bg-emerald-400/10 shadow-[0_0_14px_rgba(52,211,153,0.12)]", chip: "text-[color:var(--ois-semantic-success)] bg-emerald-400/10 border-emerald-300/15" };
  if (tab === "media") return { Icon: ImageIcon, ring: "text-[color:var(--ois-semantic-info)] border-cyan-300/15 bg-cyan-400/10 shadow-[0_0_14px_rgba(34,211,238,0.12)]", chip: "text-[color:var(--ois-semantic-info)] bg-cyan-400/10 border-cyan-300/15" };
  if (tab === "questions") return { Icon: HelpCircle, ring: "text-[color:var(--ois-semantic-warning)] border-amber-300/15 bg-amber-400/10 shadow-[0_0_14px_rgba(251,191,36,0.12)]", chip: "text-[color:var(--ois-semantic-warning)] bg-amber-400/10 border-amber-300/15" };
  return { Icon: Users, ring: "text-[color:var(--ois-semantic-info)] border-violet-300/15 bg-violet-400/10 shadow-[0_0_14px_rgba(167,139,250,0.12)]", chip: "text-[color:var(--ois-semantic-info)] bg-violet-400/10 border-violet-300/15" };
}

function categoryLabelFor(post: any, tab: TabKey) {
  const raw = String(post?.category || post?.status || "").trim().toLowerCase();
  const text = [raw, post?.title || "", post?.body || post?.content || ""].join(" ").toLowerCase();
  if (/maintenance|repair|water|power|utility/.test(text)) return "Maintenance";
  if (/security|gate|access|alert|incident/.test(text)) return "Security";
  if (/amenity|booking|gym|pool|club|parking/.test(text)) return "Amenity";
  if (/resident|neighbor|neighbour|discussion|group/.test(text)) return "Resident";
  if (/notice|announcement|policy|update/.test(text) || tab === "announcements") return "Notice";
  return "General";
}

function authorName(post: any, me: any) {
  const explicit = normalizeText(post?.author_name || post?.author?.full_name || post?.author?.name || post?.created_by_name);
  if (explicit) return explicit;
  if (String(post?.author_id || post?.user_id || "") === String(me?.id || "")) return "You";
  return "Resident";
}

function officialIdentity(post: any) {
  if(post?.is_official!==true||post?.source_type!=="facility")return null;
  const sourceLabel = normalizeText(post?.source_label);
  const sourceType = String(post?.source_type || post?.author_type || post?.created_by_type || "").toLowerCase();
  const hasResidentIdentity = Boolean(post?.resident_id || post?.author?.resident_id || post?.author_resident_id) || sourceType === "resident";
  if (hasResidentIdentity) return null;
  const roleText = `${post?.author_role || ""} ${post?.created_by_role || ""} ${post?.created_by_type || ""} ${post?.source || ""}`.toLowerCase();
  const operationalSource = Boolean(post?.facility_user_id || post?.operator_id || post?.staff_id) || /facility|operator|admin|administration|security|maintenance|moderator|operations/.test(`${sourceType} ${roleText}`);
  if (operationalSource || (post?.is_official === true && /facility|operator|admin|administration|security|maintenance|moderator|operations/.test(roleText))) {
    if (/security/i.test(sourceLabel)) return { label: sourceLabel || "Security Desk", Icon: ShieldCheck };
    if (/maintenance/i.test(sourceLabel)) return { label: sourceLabel || "Maintenance Team", Icon: Wrench };
    if (/admin/i.test(sourceLabel)) return { label: sourceLabel || "Administration", Icon: Building2 };
    if (/moderator/i.test(sourceLabel)) return { label: sourceLabel || "Community Moderator", Icon: ShieldCheck };
    if (/security/.test(roleText)) return { label: sourceLabel || "Security Desk", Icon: ShieldCheck };
    if (/maintenance|repair|service/.test(roleText)) return { label: sourceLabel || "Maintenance Team", Icon: Wrench };
    if (/admin|administration/.test(roleText)) return { label: sourceLabel || "Administration", Icon: Building2 };
    if (/moderator/.test(roleText)) return { label: sourceLabel || "Community Moderator", Icon: ShieldCheck };
    return { label: sourceLabel || "Estate Operations", Icon: Megaphone };
  }
  return null;
}

function canUseCommunityWrite(user: any) {
  const scopes = [...(user?.permission_scopes || []), ...(user?.permissions || [])].map(String);
  const role = String(user?.role || "resident").toLowerCase();
  return scopes.includes("community.write") || !["guest", "viewer"].includes(role);
}

export function communityCardData(post:any,user:any){return {post,tab:categoryFor(post),parsed:parseBody(post),author:authorName(post,user),official:officialIdentity(post),id:String(post?.id||post?.post_id||'')};}
export {canUseCommunityWrite};
export default function CommunityCard({ data, featured, open, comments, commentDraft, onCommentDraft, onToggleComments, onSendComment, onLike, busy, userId, canWrite }: { data: { post: any; tab: Exclude<TabKey, "all">; parsed: any; author: string; official?: { label: string; Icon: any } | null; id: string }; featured?: boolean; open: boolean; comments: CommunityComment[]; commentDraft: string; onCommentDraft: (value: string) => void; onToggleComments: (postId: string) => void; onSendComment: () => void; onLike: (postId: string) => void; busy: boolean; userId: string; canWrite:boolean }) {
  const { post, tab, parsed, author, official, id } = data;
  const tone = toneFor(tab);
  const Icon = official?.Icon || tone.Icon;
  const title = normalizeText(post?.title || parsed.text || "Community update");
  const body = normalizeText(parsed.text || post?.body || post?.content || "");
  const likeCount = Number(post?.like_count ?? post?.likes ?? post?.reactions_count ?? 0);
  const commentCount = Number(post?.comment_count ?? post?.comments ?? post?.reply_count ?? comments.length ?? 0);
  const isInternalLive = String(parsed.liveLink || post?.live_link || "").startsWith("oyi-live://");
  const liveSession = post?.live_session || null;
  const isLive = isInternalLive && String(liveSession?.status || "").toLowerCase() !== "ended";
  const authorAvatar = normalizeText(post?.author_avatar_url || post?.profile_image_url || post?.avatar_url || post?.author?.profile_image_url || post?.author?.avatar_url);
  const isOfficial = Boolean(official);
  const attachments = Array.isArray(parsed.attachments) ? parsed.attachments : [];

  return (
    <article className="border-b border-[var(--ois-line-100)] px-1 py-4">
      <div className="flex items-start gap-3">
        {isOfficial ? <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[16px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] text-[color:var(--ois-semantic-info)]"><Icon className="h-4 w-4"/></div> : <OyiUserAvatar name={author} url={authorAvatar} className="h-11 w-11"/>}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-[-0.025em] text-[color:var(--ois-foreground)]">{title}</h2>
            {featured ? <span className="rounded-full border border-sky-300/16 bg-sky-400/10 px-1.5 py-0.5 text-[9px] text-[color:var(--ois-semantic-info)]">Pinned</span> : null}
            {tab === "urgent" ? <span className="rounded-full border border-red-300/18 bg-red-500/12 px-1.5 py-0.5 text-[9px] text-[color:var(--ois-semantic-danger)]">Urgent</span> : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[color:var(--ois-ink-420)]">
            <span className={cn(isOfficial && "font-semibold text-[color:var(--ois-semantic-info)]")}>{official?.label || author}</span>
            {!isOfficial && <span>Resident</span>}
            <span>•</span>
            <span>{when(post?.created_at)}</span>
          </div>
        </div>
      </div>

      {body && body !== title ? <p className="mt-3 whitespace-pre-line text-[13.5px] leading-6 text-[color:var(--ois-ink-680)]">{body}</p> : null}

      {attachments.length ? (
        <div className={cn("mt-3 grid overflow-hidden rounded-lg border border-[var(--ois-line-80)] bg-[var(--ois-wash-25)]", attachments.length === 1 ? "grid-cols-1" : "grid-cols-2 gap-px")}>
          {attachments.slice(0, 4).map((item: PostAttachment, index: number) => item.type === "video" ? (
            <div key={item.id} className="relative">
              <CommunityAttachment postId={id} index={index} type="video" name={item.name} className={cn("w-full bg-black object-cover", attachments.length === 1 ? "max-h-[390px] min-h-[230px]" : "h-40", index === 0 && attachments.length === 3 && "row-span-2 h-full")} />
              <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--ois-line-150)] bg-black/50 px-2 py-1 text-[10px] font-medium text-[color:var(--ois-ink-800)] backdrop-blur"><Video className="h-3 w-3" /> Video</span>
            </div>
          ) : (
            <CommunityAttachment key={item.id} postId={id} index={index} type="image" name={item.name} className={cn("w-full object-cover", attachments.length === 1 ? "max-h-[390px] min-h-[230px]" : "h-40", index === 0 && attachments.length === 3 && "row-span-2 h-full")} />
          ))}
        </div>
      ) : null}

      {isInternalLive ? <div className="mt-3"><LiveSessionPlayer postId={id} userId={userId || null} userName={author} isLive={isLive} initialViewerCount={Number(liveSession?.viewer_count || 0)} hasGuest={Boolean(liveSession?.has_guest)} /></div> : null}

      <div className="mt-3 flex items-center justify-between border-t border-[var(--ois-line-55)] pt-3">
        <span className={cn("rounded-full border px-2 py-0.5 text-[9.5px] capitalize", tone.chip)}>{categoryLabelFor(post, tab)}</span>
        <div className="flex items-center gap-1.5 text-[11px] text-[color:var(--ois-ink-520)]">
          <button type="button" aria-label="Like post" aria-pressed={post?.liked_by_me===true} onClick={() => onLike(id)} disabled={!canWrite || busy || !id} className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 transition hover:bg-[var(--ois-wash-55)]"><ThumbsUp className={cn("h-3.5 w-3.5",post?.liked_by_me===true&&"fill-current text-[color:var(--ois-semantic-info)]")} />{likeCount}</button>
          <button type="button" aria-label="Toggle comments" aria-expanded={open} onClick={() => onToggleComments(id)} disabled={!id} className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 transition hover:bg-[var(--ois-wash-55)]"><MessageCircle className="h-3.5 w-3.5" />{commentCount}</button>
          <ChevronRight className={cn("h-4 w-4 transition", open && "rotate-90")} />
        </div>
      </div>

      {open ? (
        <div className="mt-3 rounded-lg border border-[var(--ois-line-70)] bg-[var(--ois-wash-25)] p-3">
          {comments.length ? <div className="mb-3 max-h-48 space-y-2 overflow-auto pr-1">{comments.map((comment: any) => <div key={String(comment.id)} className="rounded-[15px] bg-[var(--ois-wash-35)] px-3 py-2.5"><div className="text-[11px] font-medium text-[color:var(--ois-ink-760)]">{comment.author_name || "Resident"}</div><div className="mt-1 text-[12px] leading-5 text-[color:var(--ois-ink-600)]">{comment.content}</div></div>)}</div> : <div className="mb-3 text-[12px] text-[color:var(--ois-ink-400)]">No comments yet.</div>}
          <div className="flex items-center gap-2">
            <input disabled={!canWrite} value={commentDraft} onChange={(event) => onCommentDraft(event.target.value)} placeholder="Write a calm reply..." className="h-9 min-w-0 flex-1 rounded-full border border-[var(--ois-line-80)] bg-[var(--ois-wash-35)] px-3.5 text-[12px] text-[color:var(--ois-foreground)] outline-none placeholder:text-[color:var(--ois-ink-320)]" />
            <button type="button" onClick={onSendComment} disabled={!canWrite || busy || !commentDraft.trim()} className="grid h-9 w-9 place-items-center rounded-full bg-[var(--ois-module-card-raised)] text-[color:var(--ois-foreground)] disabled:opacity-50"><Send className="h-4 w-4" /></button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
