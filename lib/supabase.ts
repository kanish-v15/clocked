import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

export type SubscriptionRow = {
  id: string;
  name: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  user_id: string | null;
  created_at: string;
};

export type PushLogRow = {
  id: string;
  subscription_id: string;
  kind: "nightly" | "now";
  sent_at: string;
  status: "sent" | "failed";
  error: string | null;
  received_at: string | null;
};

let client: SupabaseClient | null = null;

// Server-only admin client. It uses the service role key, which skips every access rule,
// so only server code that has already checked who is asking may use it.
export function db(): SupabaseClient {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || env("SUPABASE_URL");
    client = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
