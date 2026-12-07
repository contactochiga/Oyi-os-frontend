export default function UnreadBadge({count,kind}:{count:number|null;kind:"messages"|"notifications"}) {
 if(typeof count!=="number"||!Number.isFinite(count)||count<=0)return null;
 return <span className="oyi-header-unread" aria-label={`${count} unread ${kind}`}>{count>99?"99+":count}</span>;
}
