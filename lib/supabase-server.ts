import "server-only";
import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export function supabaseConfigured(): boolean {
  return !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

// The signed-in person's client. Every query through it follows the database's access rules.
export async function serverClient() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: list => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Pages can't set cookies while rendering. The proxy refreshes the session on the next request instead.
        }
      },
    },
  });
}

export type Profile = {
  id: string;
  name: string;
  handle: string | null;
  color: string;
  oath: string;
  tone: "gentle" | "brutal" | null;
  adult_at: string | null;
  backup_me: boolean;
  backup_help: boolean;
  setup_done: boolean;
  created_at: string;
  tz: string;
  streak: number;
  best: number;
  clocked_days: number;
  rank_days: number;
  rank: number;
  miss_run: number;
  comebacks: number;
  comeback_week: number | null;
  at_risk: { missDay: string; streak: number } | null;
  broken: { streak: number; day: string } | null;
  last_rolled: string | null;
  start_kg: number | null;
  respect: number;
  share: Share;
  morning_at: number;
  callout_at: number;
  quiet_from: number;
  quiet_to: number;
  pause_from: string | null;
  pause_until: string | null;
  pause_month: number | null;
  back_from_pause: string | null;
  gentle_day: string | null;
  duels_won: number;
  early_count: number;
};

export type Share = { streak: boolean; workouts: boolean; sleep: boolean; focus: boolean; kilos: boolean; meals: boolean };

// Checks the session with Supabase's sign-in server, so a forged cookie can't pass.
export async function currentUser(): Promise<{ sb: Awaited<ReturnType<typeof serverClient>>; user: User | null; profile: Profile | null }> {
  const sb = await serverClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) return { sb, user: null, profile: null };
  const { data: profile } = await sb.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
  return { sb, user: data.user, profile: (profile as Profile) ?? null };
}
