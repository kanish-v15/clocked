import "server-only";
import { cookies } from "next/headers";
import { serverClient } from "./supabase-server";

export const INVITE_COOKIE = "clocked_invite";
export const INVITE_CODE = /^[a-z0-9]{6,16}$/;

export type InvitePreview = { code: string; squadName: string; captainName: string; members: number };

// The squad behind the invite link this browser opened, if any.
export async function invitePreview(): Promise<InvitePreview | null> {
  const store = await cookies();
  const code = store.get(INVITE_COOKIE)?.value;
  if (!code || !INVITE_CODE.test(code)) return null;
  const sb = await serverClient();
  const { data } = await sb.rpc("squad_preview", { p_code: code });
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return null;
  return { code, squadName: row.squad_name, captainName: row.captain_name || "A friend", members: row.members };
}
