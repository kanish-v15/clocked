import "server-only";
import type * as z from "zod/v4";
import { askClaude, type Turn } from "./claude";
import { askGrok, GROK_MODEL } from "./grok";
import { db } from "./supabase";

/** Sarge's brain, in order: Grok while the xAI credit lasts, then Claude, then null so callers use fixed lines. */
export async function askAI<T extends z.ZodType>(opts: { kind: string; system: string; turns: Turn[]; schema: T; maxTokens?: number }): Promise<z.infer<T> | null> {
  const turns = tidy(opts.turns);
  if (!turns) return null;
  const g = await askGrok({ ...opts, turns });
  if (g.ok || g.usage) {
    try {
      await db().from("ai_calls").insert({ kind: opts.kind, model: `xai:${GROK_MODEL}`, input_tokens: g.usage?.input ?? 0, output_tokens: g.usage?.output ?? 0, cost_usd: g.usage?.cost ?? 0, ok: g.ok });
    } catch { /* the cost log never blocks a reply */ }
  }
  if (g.ok) return g.data;
  return askClaude({ ...opts, turns });
}

/** Both services need the conversation to start with the person and alternate. */
export function tidy(input: Turn[]): Turn[] | null {
  const turns: Turn[] = [];
  for (const t of input) {
    if (!t.content.trim()) continue;
    if (!turns.length && t.role === "assistant") continue;
    const last = turns[turns.length - 1];
    if (last && last.role === t.role) last.content += "\n" + t.content;
    else turns.push({ ...t });
  }
  return turns.length && turns[turns.length - 1].role === "user" ? turns : null;
}
