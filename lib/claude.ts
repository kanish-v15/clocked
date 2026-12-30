import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type * as z from "zod/v4";
import { db } from "./supabase";

// Sarge and the nightly debrief run on Claude Haiku 5.5: fast and cheap enough for a beta of five people.
export const SARGE_MODEL = "claude-haiku-5-5";

let client: Anthropic | null = null;
export const claudeConfigured = () => !!process.env.ANTHROPIC_API_KEY;

function anthropic(): Anthropic {
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 20_000, maxRetries: 1 });
  return client;
}

export type Turn = { role: "user" | "assistant"; content: string };

// Haiku 5.5's price per million tokens for prompts of 100K tokens or fewer, which every Clocked prompt is.
const USD_PER_M_IN = 0.1;
const USD_PER_M_OUT = 0.5;

async function logCall(kind: string, usage: { input_tokens?: number | null; output_tokens?: number | null } | null, ok: boolean) {
  const inp = usage?.input_tokens ?? 0, out = usage?.output_tokens ?? 0;
  try {
    await db().from("ai_calls").insert({ kind, model: SARGE_MODEL, input_tokens: inp, output_tokens: out, cost_usd: (inp * USD_PER_M_IN + out * USD_PER_M_OUT) / 1e6, ok });
  } catch { /* the cost log never blocks a reply */ }
}

/** Asks Claude for a reply in a fixed shape. Returns null on any failure, so callers fall back to fixed lines. */
export async function askClaude<T extends z.ZodType>(opts: { kind: string; system: string; turns: Turn[]; schema: T; maxTokens?: number }): Promise<z.infer<T> | null> {
  if (!claudeConfigured()) return null;
  // The conversation has to start with the person and alternate. Merge anything that doesn't.
  const turns: Turn[] = [];
  for (const t of opts.turns) {
    if (!t.content.trim()) continue;
    if (!turns.length && t.role === "assistant") continue;
    const last = turns[turns.length - 1];
    if (last && last.role === t.role) last.content += "\n" + t.content;
    else turns.push({ ...t });
  }
  if (!turns.length || turns[turns.length - 1].role !== "user") return null;
  try {
    const res = await anthropic().messages.parse({
      model: SARGE_MODEL,
      max_tokens: opts.maxTokens ?? 600,
      system: opts.system,
      messages: turns,
      thinking: { type: "disabled" },
      output_config: { effort: "low", format: zodOutputFormat(opts.schema) },
    });
    const parsed = res.stop_reason === "refusal" || res.stop_reason === "max_tokens" ? null : ((res.parsed_output as z.infer<T> | null) ?? null);
    await logCall(opts.kind, res.usage, !!parsed);
    return parsed;
  } catch (e) {
    await logCall(opts.kind, null, false);
    if (e instanceof Anthropic.APIError) console.error(`Claude call failed: ${e.status} ${e.name}`);
    else console.error("Claude call failed", e instanceof Error ? e.message : e);
    return null;
  }
}
