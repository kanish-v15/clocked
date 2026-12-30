import Link from "next/link";
import { Avatar, Icon } from "@/components/ui";
import { mySquad } from "@/lib/squad";
import { currentUser } from "@/lib/supabase-server";
import { dmThread } from "@/lib/threads";

export default async function Inbox() {
  const { sb, user, profile } = await currentUser();
  if (!user || !profile) return null;
  const squad = await mySquad(sb, user.id);
  const threads = [
    { id: `sarge:${user.id}`, href: "/chat/sarge", title: "Sarge", sub: "", pin: true, face: <span className="stripes"><Icon name="sarge" /></span> },
    ...(squad ? [{ id: `squad:${squad.id}`, href: `/chat/squad:${squad.id}`, title: squad.name, sub: "", pin: false, face: <span className="stripes"><Icon name="users" /></span> }] : []),
    ...(squad?.members.filter(m => m.id !== user.id).map(m => ({ id: dmThread(user.id, m.id), href: `/chat/${dmThread(user.id, m.id)}`, title: m.name, sub: "", pin: false, face: <Avatar name={m.name} color={m.color} /> })) ?? []),
  ];
  const ids = threads.map(t => t.id);
  const [{ data: last }, { data: reads }] = await Promise.all([
    sb.from("messages").select("thread,body,sender,sender_kind,created_at").in("thread", ids).order("created_at", { ascending: false }).limit(200),
    sb.from("thread_reads").select("thread,read_at"),
  ]);
  const latest = new Map<string, { body: string; sender: string | null; created_at: string }>();
  for (const m of last ?? []) if (!latest.has(m.thread)) latest.set(m.thread, m);
  const readAt = new Map((reads ?? []).map(r => [r.thread, r.read_at]));
  return (
    <div className="center">
      <div className="tbar"><span className="ttl"><Link className="iconbtn" href="/home" aria-label="Back"><Icon name="back" /></Link><b>Messages</b></span></div>
      {threads.map(t => {
        const m = latest.get(t.id);
        const unread = !!m && m.sender !== user.id && (!readAt.get(t.id) || readAt.get(t.id)! < m.created_at);
        return (
          <Link key={t.id} href={t.href} className={`inrow${unread ? " unread" : ""}`}>
            {t.face}
            <span><b>{t.title}{t.pin && <span className="pin">Pinned</span>}</b><small>{m ? `${m.sender === user.id ? "You: " : ""}${m.body}` : t.pin ? "Tell Sarge what you did, or ask what's left." : "No messages yet"}</small></span>
            {unread ? <span className="udot" aria-label="Unread" /> : <span />}
          </Link>
        );
      })}
      {!squad && <p className="muted" style={{ padding: "16px", fontSize: 13.5 }}>Join a squad to message friends.</p>}
    </div>
  );
}
