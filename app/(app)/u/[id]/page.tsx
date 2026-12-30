import Link from "next/link";
import { redirect } from "next/navigation";
import type { RingRow } from "@/app/feed-actions";
import { NudgeButton } from "@/components/ActivityActions";
import ProfileTop from "@/components/ProfileTop";
import { Icon } from "@/components/ui";
import { appDay } from "@/lib/day";
import { loadFeed } from "@/lib/feed";
import { heatmap } from "@/lib/history";
import { mySquad } from "@/lib/squad";
import { db } from "@/lib/supabase";
import { currentUser, type Profile } from "@/lib/supabase-server";
import { dmThread } from "@/lib/threads";
import { isPaused } from "@/lib/today";

// A squadmate's profile. Only people in your squad can be opened.
export default async function Person({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { sb, user } = await currentUser();
  if (!user) return null;
  if (id === user.id) redirect("/profile");
  const squad = await mySquad(sb, user.id);
  const member = squad?.members.find(m => m.id === id);
  if (!member) {
    return <div className="center"><div className="tbar"><span className="ttl"><Link className="iconbtn" href="/home" aria-label="Back"><Icon name="back" /></Link><b>Profile</b></span></div><div className="empty"><b>Only your squad can see this</b><span>This person isn&apos;t in your squad.</span></div></div>;
  }
  const { data: p } = await db().from("profiles").select("*").eq("id", id).single();
  const them = p as Profile;
  const today = appDay(them.tz);
  const rings = ((await sb.rpc("squad_rings")).data ?? []) as RingRow[];
  const ring = rings.find(r => r.user_id === id);
  const [posts, heat] = await Promise.all([loadFeed(user.id, { userId: id, limit: 60 }), heatmap(id, today, appDay(them.tz, new Date(them.created_at)))]);
  return (
    <div className="center">
      <div className="tbar"><span className="ttl"><Link className="iconbtn" href="/board" aria-label="Back"><Icon name="back" /></Link><b>{them.handle ?? them.name}</b></span></div>
      <ProfileTop p={{ ...them, streak: them.share?.streak ? them.streak : null }} pct={ring?.pct ?? 0} posts={posts} heat={heat} squadName={squad!.name} paused={isPaused(them, today)} self={false} actions={
        <div className="pbtns" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <Link className="btn" href={`/chat/${dmThread(user.id, id)}`}>Message</Link>
          {!isPaused(them, today) && (ring?.pct ?? 0) < 100 ? <NudgeButton userId={id} label="Nudge" /> : <span className="btn ghost" aria-disabled="true">{isPaused(them, today) ? "On pause" : "All clocked"}</span>}
        </div>
      } />
    </div>
  );
}
