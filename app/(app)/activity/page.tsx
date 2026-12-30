import Link from "next/link";
import { DuelAnswer, MarkRead, NudgeButton } from "@/components/ActivityActions";
import CardMedia from "@/components/CardMedia";
import { Avatar, Icon } from "@/components/ui";
import { ago } from "@/lib/feed";
import type { Card } from "@/lib/logic";
import { db } from "@/lib/supabase";
import { currentUser } from "@/lib/supabase-server";

export default async function Activity() {
  const { user, profile } = await currentUser();
  if (!user || !profile) return null;
  const { data } = await db().from("activity").select("*,actor:profiles!activity_actor_fkey(id,name,color),post:posts(id,card,kind)").eq("user_id", user.id).order("created_at", { ascending: false }).limit(60);
  const rows = data ?? [];
  const duelIds = rows.filter(r => r.kind === "duel" && r.ref).map(r => r.ref);
  const { data: duels } = duelIds.length ? await db().from("duels").select("id,status").in("id", duelIds) : { data: [] };
  const pending = new Set((duels ?? []).filter(d => d.status === "pending").map(d => d.id));
  const now = Date.now();
  const today = rows.filter(r => now - new Date(r.created_at).getTime() < 86400000);
  const earlier = rows.filter(r => now - new Date(r.created_at).getTime() >= 86400000);
  const row = (r: (typeof rows)[number]) => {
    const actor = Array.isArray(r.actor) ? r.actor[0] : r.actor;
    const post = Array.isArray(r.post) ? r.post[0] : r.post;
    return (
      <div key={r.id} className={`arow${r.read ? "" : " new"}`}>
        {actor ? <Link href={`/u/${actor.id}`}><Avatar name={actor.name} color={actor.color} /></Link> : <span className="stripes"><Icon name="sarge" /></span>}
        <p>{actor && <b>{actor.name} </b>}{r.body} <span>{ago(r.created_at, now)}</span></p>
        {r.kind === "duel" && r.ref && pending.has(r.ref) ? <DuelAnswer duelId={r.ref} />
          : r.kind === "askbackup" && r.ref ? <NudgeButton userId={r.ref} />
          : r.kind === "debrief" && r.ref ? <Link className="btn sm sun" href={`/debrief/${r.ref}`}>Watch</Link>
          : post?.card ? <Link className="thumb" href={`/p/${post.id}`}><CardMedia card={post.card as Card} mini /></Link> : <span />}
      </div>
    );
  };
  return (
    <div className="center">
      <MarkRead />
      <div className="tbar"><span className="ttl"><Link className="iconbtn" href="/home" aria-label="Back"><Icon name="back" /></Link><b>Activity</b></span></div>
      {rows.length === 0 && <div className="empty"><b>Nothing yet</b><span>Respect, comments, nudges and duels show up here.</span></div>}
      {today.length > 0 && <div className="act-h">Today</div>}
      {today.map(row)}
      {earlier.length > 0 && <div className="act-h">Earlier</div>}
      {earlier.map(row)}
    </div>
  );
}
