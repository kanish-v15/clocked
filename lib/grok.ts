import "server-only";
import * as z from "zod/v4";

// Grok (xAI) runs Sarge first while the xAI credit lasts. Claude takes over when xAI says no.
// Model, price and schema rules from docs.x.ai (read 3 Nov 2026). The non-reasoning model answers fastest.
export const GROK_MODEL = process.env.XAI_MODEL || "grok-4.20-0309-non-reasoning";
const URL = "https://api.x.ai/v1/chat/completions";
// xAI's list price for that model per million tokens, for prompts under 200K tokens.
const USD_PER_M_IN = 1.25;
const USD_PER_M_OUT = 2.5;

export const grokConfigured = () => !!process.env.XAI_API_KEY;

// When xAI refuses (out of credit, rate limit), this server skips straight to Claude for a while.
let restingUntil = 0;
export const grokResting = (now = Date.now()) => now < restingUntil;
export function restGrok(seconds: number, now = Date.now()) {
  restingUntil = now + Math.max(30, Math.min(seconds, 24 * 3600)) * 1000;
}
export function resetGrokForTests() { restingUntil = 0; }

/** Every field required and no extra fields on any object, so the reply is guaranteed to match. */
export function strictSchema(schema: z.ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema) as Record<string, unknown>;
  delete js.$schema;
  const walk = (n: unknown) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    const o = n as Record<string, unknown>;
    if (o.type === "object" && o.properties && typeof o.properties === "object") {
      o.additionalProperties = false;
      o.required = Object.keys(o.properties as object);
    }
    Object.values(o).forEach(walk);
  };
  walk(js);
  return js;
}

export type GrokResult<T> =
  | { ok: true; data: T; usage: { input: number; output: number; cost: number } }
  | { ok: false; reason: "not_configured" | "resting" | "rate_limited" | "error" | "bad_reply"; usage?: { input: number; output: number; cost: number } };

export async function askGrok<T extends z.ZodType>(opts: { kind: string; system: string; turns: { role: "user" | "assistant"; content: string }[]; schema: T; maxTokens?: number }): Promise<GrokResult<z.infer<T>>> {
  if (!grokConfigured()) return { ok: false, reason: "not_configured" };
  if (grokResting()) return { ok: false, reason: "resting" };
  let res: Response;
  try {
    res = await fetch(URL, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.XAI_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: GROK_MODEL,
        messages: [{ role: "system", content: opts.system }, ...opts.turns],
        response_format: { type: "json_schema", json_schema: { name: opts.kind.replace(/[^a-z0-9_]/gi, "_"), strict: true, schema: strictSchema(opts.schema) } },
        max_tokens: opts.maxTokens ?? 800,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    console.error("Grok call failed", e instanceof Error ? e.message : e);
    return { ok: false, reason: "error" };
  }
  if (res.status === 429) {
    restGrok(Number(res.headers.get("retry-after")) || 60);
    return { ok: false, reason: "rate_limited" };
  }
  if (!res.ok) {
    console.error(`Grok call failed: ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
    // Out of credit or a switched-off key answers 401, 402 or 403: rest an hour rather than fail on every message.
    if ([401, 402, 403].includes(res.status)) restGrok(3600);
    else if (res.status === 400) restGrok(600);
    return { ok: false, reason: "error" };
  }
  const body = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } } | null;
  const input = body?.usage?.prompt_tokens ?? 0, output = body?.usage?.completion_tokens ?? 0;
  const usage = { input, output, cost: (input * USD_PER_M_IN + output * USD_PER_M_OUT) / 1e6 };
  let parsed: unknown = null;
  try { parsed = JSON.parse(body?.choices?.[0]?.message?.content ?? ""); } catch { /* checked below */ }
  const check = opts.schema.safeParse(parsed);
  return check.success ? { ok: true, data: check.data, usage } : { ok: false, reason: "bad_reply", usage };
}
