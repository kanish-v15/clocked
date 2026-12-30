import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { tick } from "@/lib/tick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function allowed(req: Request): boolean {
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${env("CRON_SECRET")}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

// Supabase's timer calls this every 15 minutes with the secret. It closes finished days at 4 am,
// sends the morning plan and the evening callout, and writes each squad's debrief.
// Outside production, ?now= sets the clock so the whole day can be tested in minutes.
export async function POST(req: Request) {
  if (!allowed(req)) return Response.json({ error: "Not allowed." }, { status: 401 });
  const q = new URL(req.url).searchParams.get("now");
  const now = q && process.env.NODE_ENV !== "production" ? new Date(q) : new Date();
  if (Number.isNaN(now.getTime())) return Response.json({ error: "Bad time." }, { status: 400 });
  return Response.json({ at: now.toISOString(), ...(await tick(now)) });
}
