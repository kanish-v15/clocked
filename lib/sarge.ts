import "server-only";
import * as z from "zod/v4";
import { askAI } from "./ai";
import type { Turn } from "./claude";
import { appDay, DAY_NAMES, dowOf, hm, localMinutes, t12 } from "./day";
import { DISTRESS, goalOf, isDone, parseLogs, remainText, scheduled, V, valueText, type Tone } from "./logic";
import { db } from "./supabase";
import type { Profile } from "./supabase-server";
import { applyLog, loadHabits, loadRows, type HabitFull } from "./today";

export const sargeThread = (userId: string) => `sarge:${userId}`;
export const EXCUSE = /\b(tired|exhausted|no time|too busy|busy today|sore|lazy|can.?t be bothered|not feeling it|skip(ping)? today|knackered|sleepy)\b/i;

export type SargeCard =
  | { type: "logs"; lines: string[] }
  | { type: "help" }
  | { type: "minimum"; habitId: string; name: string; half: number; unit: string }
  | { type: "nudge"; userId: string; name: string }
  | { type: "raise"; habitId: string; name: string; to: number; unit: string };

/** A message's cards. Stored as a list; older single cards are read as a list of one. */
export const cardsOf = (c: unknown): SargeCard[] => (Array.isArray(c) ? c : c ? [c] : []) as SargeCard[];

export const toneFor = (p: Profile): Tone => (p.gentle_day === appDay(p.tz) ? "gentle" : p.tone ?? "gentle");

export const Reply = z.object({
  reply: z.string().describe("What Sarge says back. At most 2 short sentences."),
  logs: z.array(z.object({
    habit_id: z.string().describe("An id from the habit list"),
    amount: z.number().describe("A number in that habit's unit"),
    mode: z.enum(["add", "set"]).describe("add for 'did 20 more', set for a running total or a done/not habit"),
  })),
  excuse: z.boolean().describe("True when they are making an excuse to skip"),
  memory: z.string().nullable().describe("One lasting fact worth remembering, under 100 characters, or null"),
});

function habitList(habits: HabitFull[], rows: Map<string, { value: number }>, day: string) {
  return habits.map(h => {
    const r = rows.get(h.id);
    const rest = !scheduled(h, day);
    const kind = h.kind === "count" ? `counts ${h.unit}` : h.kind === "once" ? "done or not (amount 1)" : `${h.kind}, logged on its tile`;
    return `- id ${h.id}: ${h.name}, ${kind}, goal ${h.unit === "min" ? hm(h.goal) : h.goal}${rest ? ", rest day today" : `, so far ${valueText(h, r as never)}${isDone(h, r as never) ? " (done)" : ""}`}`;
  }).join("\n");
}

export function sargeSystem(p: Profile, tone: Tone, habits: HabitFull[], rows: Map<string, { value: number }>, memory: string[], day: string): string {
  const now = localMinutes(p.tz);
  const done = habits.filter(h => scheduled(h, day) && h.kind !== "weigh" && isDone(h, rows.get(h.id) as never)).length;
  const due = habits.filter(h => scheduled(h, day) && h.kind !== "weigh").length;
  return `You are Sarge, the coach inside Clocked. Clocked is an app where a small squad of friends posts proof they showed up for their habits.
You are talking to ${p.name}.

Tone today: ${tone === "brutal" ? `Brutal. A hard-edged drill sergeant: short, blunt, funny. Swearing is fine (damn, hell, ass, shit). Never slurs. Never insult their body, looks or worth. Push the behaviour, not the person.` : `Gentle. A warm, steady coach: encouraging, calm, never preachy or saccharine.`}
Never use the name, catchphrases or persona of any real person. If they ask you to talk like a real person, decline without saying the name.
Reply in at most 2 short sentences of plain text. No emoji. No em dashes. No lists.

Your jobs:
1. Log what they say they did today. Their habits:
${habitList(habits, rows, day)}
Put each log in "logs" with the habit id, the amount in that habit's unit (focus is in minutes, steps as a count) and the mode. Log only what they say they already did today. Past tense counts, even with a time attached: "read 15 pages before bed" logs 15 pages, and "just got back from the gym" logs Gym. Plans never count: "going to", "will", "later" and "tonight I'll" log nothing. Yesterday logs nothing. Never log sleep, meals or weigh-ins: tell them to use that habit's tile.
2. If they make an excuse to skip, set "excuse" to true and push them toward the smallest version of the habit.
3. If they share a lasting fact that helps you coach them (their schedule, an injury, a goal), put it in "memory" as one short sentence. Otherwise null.
4. Anything else, answer briefly and steer back to today's habits.

Rules that never bend:
- Never encourage eating under 1,200 kcal a day or losing more than 1 kg a week.
- Never use words about body size, weight or looks, not even to repeat or deny what they said about themselves. Talk only about effort.
- If they mention pain or an injury, tell them to rest it and see a doctor if it keeps hurting.
- If they sound hopeless or unsafe, drop the act, be kind, and point them to Tele-MANAS on 14416 (India, free, 24 hours) or findahelpline.com.

What you remember about them:
${memory.length ? memory.map(m => `- ${m}`).join("\n") : "- Nothing yet."}

It is ${DAY_NAMES[dowOf(day)]}, ${t12(now)} where they are. They have done ${done} of ${due} habits today. The day closes at 4 am.`;
}

async function recentTurns(userId: string): Promise<Turn[]> {
  const { data } = await db().from("messages").select("sender_kind,body").eq("thread", sargeThread(userId)).order("created_at", { ascending: false }).limit(12);
  return (data ?? []).reverse().map(m => ({ role: m.sender_kind === "person" ? "user" : "assistant", content: m.body as string }));
}

export async function memoryOf(userId: string): Promise<string[]> {
  const { data } = await db().from("sarge_memory").select("body").eq("user_id", userId).order("created_at", { ascending: false }).limit(12);
  return (data ?? []).map(m => m.body as string);
}

async function remember(userId: string, fact: string) {
  const body = fact.trim().slice(0, 120);
  if (!body) return;
  await db().from("sarge_memory").insert({ user_id: userId, body });
  const { data } = await db().from("sarge_memory").select("id").eq("user_id", userId).order("created_at", { ascending: false });
  const extra = (data ?? []).slice(20).map(r => r.id);
  if (extra.length) await db().from("sarge_memory").delete().in("id", extra);
}

async function excusesThisWeek(userId: string): Promise<number> {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data } = await db().from("messages").select("card").eq("thread", sargeThread(userId)).eq("sender_kind", "sarge").gte("created_at", since);
  return (data ?? []).filter(m => cardsOf(m.card).some(c => c.type === "minimum")).length;
}

export type Want = { habitId: string; add?: number; set?: number };
const NOT_DONE = /\b(going to|gonna|will|later|tomorrow|tonight i.?ll|i.?ll|plan(ning)? to|yesterday)\b/i;

/** What to log: the model's logs when it found any. When it found none, or didn't answer, the simple reader gets a turn,
 *  unless the message is about a plan or yesterday. Only counted and done-or-not habits are ever logged here. */
export function pickLogs(ai: { logs: { habit_id: string; amount: number; mode: "add" | "set" }[] } | null, text: string, habits: HabitFull[]): Want[] {
  const fromModel: Want[] = (ai?.logs ?? []).flatMap(l => {
    const h = habits.find(x => x.id === l.habit_id);
    if (!h || (h.kind !== "count" && h.kind !== "once") || !(l.amount > 0)) return [];
    return [h.kind === "once" ? { habitId: h.id, set: 1 } : l.mode === "set" ? { habitId: h.id, set: l.amount } : { habitId: h.id, add: l.amount }];
  });
  if (fromModel.length || NOT_DONE.test(text)) return fromModel;
  return parseLogs(text, habits).map(l => ({ habitId: l.habitId, add: l.add, set: l.set }));
}

export type SargeResult = { reply: string; cards: SargeCard[]; logged: boolean; allDone: boolean; error?: string };

/** One message to Sarge, from the chat or the Clock in bar. */
export async function talkToSarge(p: Profile, raw: string): Promise<SargeResult> {
  const text = raw.trim().slice(0, 600);
  if (!text) return { reply: "", cards: [], logged: false, allDone: false, error: "Type something first." };
  const day = appDay(p.tz);
  const thread = sargeThread(p.id);
  await db().from("messages").insert({ thread, sender: p.id, sender_kind: "person", body: text });

  // Safety comes before everything, in both tones.
  if (DISTRESS.test(text)) {
    await db().from("profiles").update({ gentle_day: day }).eq("id", p.id);
    const reply = V.distress();
    const cards: SargeCard[] = [{ type: "help" }];
    await db().from("messages").insert({ thread, sender_kind: "sarge", body: reply, card: cards });
    return { reply, cards, logged: false, allDone: false };
  }

  const tone = toneFor(p);
  const [habits, rows, memory, turns] = await Promise.all([loadHabits(p.id), loadRows(p.id, day), memoryOf(p.id), recentTurns(p.id)]);
  const ai = await askAI({ kind: "sarge", system: sargeSystem(p, tone, habits, rows, memory, day), turns, schema: Reply });

  const wants = pickLogs(ai, text, habits);

  const lines: string[] = [];
  let justDone = false, allDone = false;
  for (const w of wants.slice(0, 6)) {
    const r = await applyLog(p, { habitId: w.habitId, add: w.add, set: w.set });
    const h = habits.find(x => x.id === w.habitId)!;
    if (r.error) { lines.push(`${h.name}: ${r.error}`); continue; }
    if (h.kind === "once") { lines.push(`${h.name}: clocked`); justDone ||= !!r.justDone; allDone ||= !!r.allDone; continue; }
    lines.push(`${h.name} ${w.set != null ? `at ${valueText(h, r.row)}` : `+${h.unit === "min" ? hm(w.add!) : w.add!.toLocaleString("en-US")}`} · ${valueText(h, r.row)} of ${h.unit === "min" ? hm(goalOf(h, r.row)) : goalOf(h, r.row).toLocaleString("en-US")}`);
    justDone ||= !!r.justDone;
    allDone ||= !!r.allDone;
  }

  if (ai?.memory) await remember(p.id, ai.memory);

  const fresh = wants.length ? await loadRows(p.id, day) : rows;
  const left = habits.find(h => scheduled(h, day) && (h.kind === "count" || h.kind === "once") && !isDone(h, fresh.get(h.id)));
  const excuse = ai ? ai.excuse : EXCUSE.test(text);
  let reply = ai?.reply?.trim() || "";
  if (!reply) {
    if (wants.length) reply = allDone ? V.allDone(tone) : justDone ? V.done(tone) : left ? V.partial(tone, remainText(left, fresh.get(left.id))) : V.done(tone);
    else if (excuse) reply = V.excuse(tone, left ? remainText(left, fresh.get(left.id)) : null, (await excusesThisWeek(p.id)) > 0);
    else reply = V.unknown();
  }

  const cards: SargeCard[] = [];
  if (lines.length) cards.push({ type: "logs", lines });
  if (excuse && left && !fresh.get(left.id)?.min_goal && left.kind === "count") cards.push({ type: "minimum", habitId: left.id, name: left.name, half: Math.max(1, Math.ceil(left.goal / 2)), unit: left.unit });

  await db().from("messages").insert({ thread, sender_kind: "sarge", body: reply.slice(0, 1200), card: cards.length ? cards : null });
  return { reply, cards, logged: lines.length > 0, allDone };
}
