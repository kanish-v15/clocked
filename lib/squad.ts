import "server-only";
import type { serverClient } from "./supabase-server";

export type Member = { id: string; name: string; handle: string | null; color: string; joinedAt: string };
export type SquadView = { id: string; name: string; captainId: string; inviteCode: string; members: Member[] };

type Client = Awaited<ReturnType<typeof serverClient>>;

// The signed-in person's squad with its members, or null. The database's rules limit this to their own squad.
export async function mySquad(sb: Client, userId: string): Promise<SquadView | null> {
  const { data: mine } = await sb.from("squad_members").select("squad_id").eq("user_id", userId).maybeSingle();
  if (!mine) return null;
  const [{ data: squad }, { data: rows }] = await Promise.all([
    sb.from("squads").select("id,name,captain_id,invite_code").eq("id", mine.squad_id).single(),
    sb.from("squad_members").select("user_id,joined_at,profiles(name,handle,color)").eq("squad_id", mine.squad_id).order("joined_at"),
  ]);
  if (!squad) return null;
  const members: Member[] = (rows ?? []).map(r => {
    const p = (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as { name: string; handle: string | null; color: string } | null;
    return { id: r.user_id as string, name: p?.name || "Someone", handle: p?.handle ?? null, color: p?.color || "#9fb3ff", joinedAt: r.joined_at as string };
  });
  return { id: squad.id, name: squad.name, captainId: squad.captain_id, inviteCode: squad.invite_code, members };
}
