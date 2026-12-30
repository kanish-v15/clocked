import "server-only";
import type { Card } from "./logic";
import { db } from "./supabase";

export type FeedComment = { id: string; name: string; body: string; coach: boolean };
export type FeedPost = {
  id: string; kind: "card" | "photo" | "debrief"; createdAt: string; day: string | null;
  user: { id: string; name: string; handle: string | null; color: string; streak: number; rank: number } | null;
  card: Card | null; caption: string | null; photoUrl: string | null; respect: number; respected: boolean; saved: boolean;
  comments: FeedComment[]; commentCount: number; own: boolean; habitId: string | null;
  debrief: { id: string; headline: string; health: number; delta: number; mvp: string | null; slack: string | null; faces: { name: string; color: string }[]; chal: string | null } | null;
};

/** Posts the viewer is allowed to see: their own, and their squad's. */
export async function loadFeed(viewerId: string, opts: { userId?: string; postId?: string; ids?: string[]; limit?: number; allComments?: boolean } = {}): Promise<FeedPost[]> {
  const { data: m } = await db().from("squad_members").select("squad_id").eq("user_id", viewerId).maybeSingle();
  const sid = m?.squad_id as string | undefined;
  let q = db().from("posts").select("*,profiles!posts_user_id_fkey(id,name,handle,color,streak,rank)").order("created_at", { ascending: false }).limit(opts.limit ?? 30);
  q = sid ? q.or(`user_id.eq.${viewerId},squad_id.eq.${sid}`) : q.eq("user_id", viewerId);
  if (opts.userId) q = q.eq("user_id", opts.userId);
  if (opts.postId) q = q.eq("id", opts.postId);
  if (opts.ids) q = opts.ids.length ? q.in("id", opts.ids) : q.eq("id", "00000000-0000-0000-0000-000000000000");
  const { data: posts, error } = await q;
  if (error) console.error("feed query failed", error.message);
  const list = posts ?? [];
  if (!list.length) return [];
  const ids = list.map(p => p.id);
  const [{ data: mine }, { data: comments }, { data: debs }, { data: saves }] = await Promise.all([
    db().from("respects").select("post_id").eq("user_id", viewerId).in("post_id", ids),
    db().from("comments").select("id,post_id,body,user_id,coach_of,created_at,profiles!comments_user_id_fkey(name),coach:profiles!comments_coach_of_fkey(name)").in("post_id", ids).order("created_at"),
    db().from("debriefs").select("id,data").in("id", list.filter(p => p.debrief_id).map(p => p.debrief_id)),
    db().from("saves").select("post_id").eq("user_id", viewerId).in("post_id", ids),
  ]);
  const savedSet = new Set((saves ?? []).map(r => r.post_id));
  const photoPaths = list.filter(p => p.photo_path).map(p => p.photo_path as string);
  const signed = photoPaths.length ? (await db().storage.from("proof").createSignedUrls(photoPaths, 3600)).data ?? [] : [];
  const urlOf = new Map(signed.map(s => [s.path, s.signedUrl]));
  const respected = new Set((mine ?? []).map(r => r.post_id));
  const byPost = new Map<string, FeedComment[]>();
  for (const c of comments ?? []) {
    const who = (one(c.profiles) as { name: string } | null)?.name;
    const coachOf = (one(c.coach) as { name: string } | null)?.name;
    const arr = byPost.get(c.post_id) ?? [];
    arr.push({ id: c.id, name: c.coach_of ? `${coachOf ?? "Their"}'s coach` : who ?? "Someone", body: c.body, coach: !!c.coach_of });
    byPost.set(c.post_id, arr);
  }
  const debOf = new Map((debs ?? []).map(d => [d.id, d.data as Record<string, unknown>]));
  return list.map(p => {
    const u = one(p.profiles) as FeedPost["user"];
    const cs = byPost.get(p.id) ?? [];
    const d = p.debrief_id ? debOf.get(p.debrief_id) : null;
    const rows = (d?.rows as { id: string; name: string; color: string }[] | undefined) ?? [];
    const nameOf = (id: unknown) => rows.find(r => r.id === id)?.name ?? null;
    return {
      id: p.id, kind: p.kind, createdAt: p.created_at, day: p.day, user: u, card: p.card, caption: p.caption,
      photoUrl: p.photo_path ? urlOf.get(p.photo_path) ?? null : null, respect: p.respect_count ?? 0, respected: respected.has(p.id), saved: savedSet.has(p.id),
      comments: opts.allComments ? cs : [...cs.filter(c => c.coach).slice(0, 1), ...cs.filter(c => !c.coach).slice(-2)], commentCount: cs.length,
      own: p.user_id === viewerId, habitId: p.habit_id,
      debrief: d ? { id: p.debrief_id, headline: String(d.headline ?? "The debrief"), health: Number(d.health ?? 100), delta: Number(d.delta ?? 0), mvp: nameOf(d.mvp), slack: nameOf(d.slack), faces: rows.map(r => ({ name: r.name, color: r.color })), chal: d.chal ? `Day ${(d.chal as { n: number }).n} of ${(d.chal as { length: number }).length}` : null } : null,
    } satisfies FeedPost;
  });
}

function one<T>(x: T | T[] | null | undefined): T | null {
  return Array.isArray(x) ? x[0] ?? null : x ?? null;
}

export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export async function savedIds(viewerId: string): Promise<string[]> {
  const { data } = await db().from("saves").select("post_id").eq("user_id", viewerId).order("created_at", { ascending: false }).limit(60);
  return (data ?? []).map(r => r.post_id);
}
