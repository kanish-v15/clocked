import Link from "next/link";
import { redirect } from "next/navigation";
import DebriefStory, { type DebriefData } from "@/components/DebriefStory";
import { currentUser } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export default async function Debrief({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { sb, user, profile } = await currentUser();
  if (!user || !profile?.setup_done) redirect("/");
  // The person's own client: the database only returns debriefs from their squad.
  const { data } = /^[0-9a-f-]{36}$/.test(id) ? await sb.from("debriefs").select("data,squads(name)").eq("id", id).maybeSingle() : { data: null };
  if (!data) return <div className="center"><div className="empty" style={{ marginTop: 80 }}><b>This debrief isn&apos;t yours to see</b><span>It belongs to another squad, or it was removed.</span><Link className="btn" href="/home">Back to Home</Link></div></div>;
  const sq = (Array.isArray(data.squads) ? data.squads[0] : data.squads) as { name: string } | null;
  return <DebriefStory squad={sq?.name ?? "Your squad"} d={data.data as DebriefData} myId={user.id} />;
}
