import Link from "next/link";
import { threadAction } from "@/app/feed-actions";
import Chat from "@/components/Chat";
import { Avatar, Icon } from "@/components/ui";
import { mySquad } from "@/lib/squad";
import { currentUser } from "@/lib/supabase-server";
import { dmThread } from "@/lib/threads";

export default async function ChatPage({ params }: { params: Promise<{ thread: string }> }) {
  const raw = decodeURIComponent((await params).thread);
  const { sb, user, profile } = await currentUser();
  if (!user || !profile) return null;
  const squad = await mySquad(sb, user.id);
  const people = Object.fromEntries((squad?.members ?? []).map(m => [m.id, { name: m.name, color: m.color }]));
  let thread = "", kind: "sarge" | "squad" | "dm" = "sarge", title = "Sarge", sub = "Your coach", other: { name: string; color: string } | null = null;
  if (raw === "sarge" || raw === `sarge:${user.id}`) { thread = `sarge:${user.id}`; sub = profile.tone === "brutal" ? "Brutal" : "Gentle"; }
  else if (squad && (raw === "squad" || raw === `squad:${squad.id}`)) { thread = `squad:${squad.id}`; kind = "squad"; title = squad.name; sub = `${squad.members.length} people`; }
  else if (raw.startsWith("dm:")) {
    const [, a, b] = raw.split(":");
    const otherId = a === user.id ? b : b === user.id ? a : null;
    const m = squad?.members.find(x => x.id === otherId);
    if (m) { thread = dmThread(user.id, m.id); kind = "dm"; title = m.name; sub = m.handle ? `@${m.handle}` : "In your squad"; other = m; }
  }
  if (!thread) {
    return <div className="center"><div className="tbar"><span className="ttl"><Link className="iconbtn" href="/inbox" aria-label="Back"><Icon name="back" /></Link><b>Messages</b></span></div><div className="empty"><b>You can't open this chat</b><span>It belongs to someone outside your squad.</span><Link className="btn" href="/inbox">Back to messages</Link></div></div>;
  }
  const initial = (await threadAction(thread)) ?? [];
  return (
    <div className="center">
      <div className="tbar">
        <span className="chathead">
          <Link className="iconbtn" href="/inbox" aria-label="Back"><Icon name="back" /></Link>
          {kind === "sarge" ? <span className="stripes"><Icon name="sarge" /></span> : kind === "squad" ? <span className="stripes"><Icon name="users" /></span> : <Avatar name={other!.name} color={other!.color} />}
          <span><b>{title}</b><small>{sub}</small></span>
        </span>
      </div>
      <Chat thread={thread} kind={kind} myId={user.id} people={people} initial={initial} tone={profile.tone} />
    </div>
  );
}
