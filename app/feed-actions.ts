"use server";

// Reads the screens refresh on their own: story rings, a story, and new messages.
import { ago, loadFeed } from "@/lib/feed";
import { db } from "@/lib/supabase";
import { currentUser } from "@/lib/supabase-server";

export type RingRow = { user_id: string; name: string; handle: string | null; color: string; pct: number; paused: boolean; streak: number | null; rank: number };

export async function ringsAction(): Promise<RingRow[]> {
  const { sb, profile } = await currentUser();
  if (!profile) return [];
  const { data } = await sb.rpc("squad_rings");
  return (data ?? []) as RingRow[];
}

export type StorySlide = { id: string; card: NonNullable<Awaited<ReturnType<typeof loadFeed>>[number]["card"]>; photoUrl: string | null; caption: string | null; when: string; respected: boolean };

/** Someone's posts from the last 24 hours, for their story. Only for yourself or your squad. */
export async function storyAction(userId: string): Promise<StorySlide[] | null> {
  const { profile } = await currentUser();
  if (!profile) return null;
  if (userId !== profile.id) {
    const { data: a } = await db().from("squad_members").select("squad_id").eq("user_id", profile.id).maybeSingle();
    const { data: b } = await db().from("squad_members").select("squad_id").eq("user_id", userId).maybeSingle();
    if (!a || !b || a.squad_id !== b.squad_id) return null;
  }
  const since = Date.now() - 24 * 3600 * 1000;
  const posts = (await loadFeed(profile.id, { userId, limit: 12 })).filter(p => p.card && new Date(p.createdAt).getTime() >= since).reverse();
  return posts.map(p => ({ id: p.id, card: p.card!, photoUrl: p.photoUrl, caption: p.caption, when: ago(p.createdAt), respected: p.respected }));
}

export type ChatMsg = { id: string; sender: string | null; kind: "person" | "sarge" | "coach"; body: string; card: unknown; at: string };

export async function threadAction(thread: string, after?: string): Promise<ChatMsg[] | null> {
  const { sb, profile } = await currentUser();
  if (!profile) return null;
  // The person's own client, so the database decides whether they may read this thread.
  let q = sb.from("messages").select("id,sender,sender_kind,body,card,created_at").eq("thread", thread).order("created_at", { ascending: true }).limit(200);
  if (after) q = q.gt("created_at", after);
  const { data } = await q;
  return (data ?? []).map(m => ({ id: m.id, sender: m.sender, kind: m.sender_kind, body: m.body, card: m.card, at: m.created_at }));
}

export async function unreadAction(): Promise<{ activity: number; threads: number }> {
  const { sb, profile } = await currentUser();
  if (!profile) return { activity: 0, threads: 0 };
  const { count } = await db().from("activity").select("*", { count: "exact", head: true }).eq("user_id", profile.id).eq("read", false);
  const threads = await unreadThreads(sb, profile.id);
  return { activity: count ?? 0, threads };
}

async function unreadThreads(sb: Awaited<ReturnType<typeof currentUser>>["sb"], userId: string): Promise<number> {
  const { data: reads } = await sb.from("thread_reads").select("thread,read_at");
  const readAt = new Map((reads ?? []).map(r => [r.thread, r.read_at]));
  const { data: recent } = await sb.from("messages").select("thread,created_at,sender").order("created_at", { ascending: false }).limit(100);
  const seen = new Set<string>();
  let n = 0;
  for (const m of recent ?? []) {
    if (seen.has(m.thread)) continue;
    seen.add(m.thread);
    if (m.sender === userId) continue;
    const r = readAt.get(m.thread);
    if (!r || r < m.created_at) n++;
  }
  return n;
}

export type DayChip = { text: string; done: boolean };

/** What someone's story shows about their day, limited to what they chose to share. Weight never shows. */
export async function dayChipsAction(userId: string): Promise<DayChip[]> {
  const { profile } = await currentUser();
  if (!profile) return [];
  const self = userId === profile.id;
  if (!self) {
    const { data: a } = await db().from("squad_members").select("squad_id").eq("user_id", profile.id).maybeSingle();
    const { data: b } = await db().from("squad_members").select("squad_id").eq("user_id", userId).maybeSingle();
    if (!a || !b || a.squad_id !== b.squad_id) return [];
  }
  const { data: them } = await db().from("profiles").select("tz,share").eq("id", userId).single();
  if (!them) return [];
  const { appDay } = await import("@/lib/day");
  const { isDone, scheduled, valueText, goalText } = await import("@/lib/logic");
  const { loadHabits, loadRows } = await import("@/lib/today");
  const day = appDay(them.tz);
  const [habits, rows] = await Promise.all([loadHabits(userId), loadRows(userId, day)]);
  const share = them.share as Record<string, boolean>;
  const allowed = (h: (typeof habits)[number]) => {
    if (h.kind === "weigh") return false;
    if (self) return true;
    if (h.kind === "sleep") return !!share.sleep;
    if (h.kind === "meal") return !!share.meals;
    if (h.unit === "min" || h.area === "work") return !!share.focus;
    return !!share.workouts;
  };
  return habits.filter(h => scheduled(h, day) && allowed(h)).map(h => {
    const r = rows.get(h.id);
    return { text: h.kind === "once" ? h.name : `${h.name} ${valueText(h, r)} ${goalText(h, r).replace(/^of /, "/ ")}`, done: isDone(h, r) };
  });
}
