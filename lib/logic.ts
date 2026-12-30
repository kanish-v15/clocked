// Clocked's rules as plain functions: done-ness, streaks, ranks, typed logs and Sarge's fixed lines.
// The same rules as design/prototype.html. Pure code, so tests can check them directly.
import { addDays, DAY_NAMES, dowOf, hm, t12, weekOf } from "./day";

export type Kind = "count" | "once" | "sleep" | "meal" | "weigh";
export type Habit = { id: string; name: string; unit: string; kind: Kind; goal: number; step: number; days: number[]; area: string };
export type Meal = { name: string; what: string; kcal: number };
export type DayRow = { habit_id: string; value: number; done: boolean; done_at: string | null; note: string | null; wake: number | null; meals: Meal[]; min_goal: number | null; edited: boolean; posted: boolean };
export type Tone = "gentle" | "brutal";

export const CALORIE_FLOOR = 1200;
export const PACE_KG_PER_WEEK = 1;
export const RANKS = [["Recruit", 0], ["Private", 7], ["Corporal", 30], ["Sergeant", 90]] as const;
export const rankName = (r: number) => RANKS[Math.max(0, Math.min(3, r))][0];

export const scheduled = (h: Habit, day: string) => h.days.includes(dowOf(day));
export const goalOf = (h: Habit, row?: Pick<DayRow, "min_goal"> | null) => (row?.min_goal ? Number(row.min_goal) : Number(h.goal));

export function isDone(h: Habit, row: Partial<DayRow> | null | undefined): boolean {
  if (!row) return false;
  if (h.kind === "sleep") return !!row.note;
  if (h.kind === "weigh") return Number(row.value) > 0;
  if (h.kind === "meal") return (row.meals?.length ?? 0) >= Number(h.goal);
  return Number(row.value ?? 0) >= goalOf(h, row as DayRow);
}

export const countsForDay = (h: Habit) => h.kind !== "weigh";

export function dayPct(habits: Habit[], rows: Map<string, Partial<DayRow>>, day: string): { done: number; total: number; pct: number } {
  const list = habits.filter(h => countsForDay(h) && scheduled(h, day));
  const done = list.filter(h => isDone(h, rows.get(h.id))).length;
  return { done, total: list.length, pct: list.length ? Math.round((done / list.length) * 100) : 0 };
}

// ---------- Streaks ----------
export type StreakState = {
  streak: number; best: number; clocked_days: number; rank_days: number; rank: number; miss_run: number; comebacks: number;
  comeback_week: number | null; at_risk: { missDay: string; streak: number } | null; broken: { streak: number; day: string } | null;
};
export type RollNote = { kind: "comeback" | "risk" | "broken" | "rank_up" | "rank_down"; text: string };

/** Applies one finished day to a person's streak. The rules: a day counts when every habit due that day is clocked; rest days never break it;
 *  one comeback a week saves a streak if you finish everything the next day; a paused day freezes everything; a full week with nothing clocked drops a rank. */
export function rollDay(s: StreakState, day: string, result: { allDone: boolean; anyDone: boolean; paused: boolean }): { state: StreakState; notes: RollNote[]; comeback: boolean } {
  const st: StreakState = { ...s, at_risk: s.at_risk ? { ...s.at_risk } : null };
  const notes: RollNote[] = [];
  let comeback = false;
  st.broken = null;
  if (result.allDone) {
    if (st.at_risk && st.at_risk.missDay === addDays(day, -1)) {
      st.streak = st.at_risk.streak + 1; st.comebacks += 1; st.at_risk = null; comeback = true;
      notes.push({ kind: "comeback", text: "Comeback. Your streak survived." });
    } else st.streak += 1;
    st.clocked_days += 1; st.rank_days += 1; st.miss_run = 0; st.best = Math.max(st.best, st.streak);
    // Ranks only rise on a day you clocked, so a drop can't undo itself.
    while (st.rank < 3 && st.rank_days >= RANKS[st.rank + 1][1]) { st.rank += 1; notes.push({ kind: "rank_up", text: `You made ${rankName(st.rank)}.` }); }
  } else if (result.paused) {
    // Frozen. A comeback that was owed moves to the first day back, handled by the caller.
  } else {
    st.miss_run = (result.anyDone ? 0 : st.miss_run) + (result.anyDone ? 0 : 1);
    const wk = weekOf(addDays(day, 1));
    if (st.at_risk && st.at_risk.missDay === addDays(day, -1)) {
      st.broken = { streak: st.at_risk.streak, day: addDays(day, 1) }; st.streak = 0; st.at_risk = null;
      notes.push({ kind: "broken", text: `Your ${st.broken.streak}-day streak ended.` });
    } else if (st.streak > 0 && st.comeback_week !== wk) {
      st.at_risk = { missDay: day, streak: st.streak }; st.comeback_week = wk;
      notes.push({ kind: "risk", text: `You missed ${DAY_NAMES[dowOf(day)]}. Finish everything tomorrow and your ${st.streak}-day streak survives.` });
    } else if (st.streak > 0) {
      st.broken = { streak: st.streak, day: addDays(day, 1) }; st.streak = 0;
      notes.push({ kind: "broken", text: `Your ${st.broken.streak}-day streak ended.` });
    }
    if (st.miss_run >= 7 && st.rank > 0) {
      // Seven clocked days win the lost rank back.
      st.rank_days = Math.max(0, RANKS[st.rank][1] - 7); st.rank -= 1; st.miss_run = 0;
      notes.push({ kind: "rank_down", text: `A full week with nothing clocked. You're back to ${rankName(st.rank)}. Clock 7 days to win it back.` });
    }
  }
  return { state: st, notes, comeback };
}

// ---------- Typed logs ----------
export type ParsedLog = { habitId: string; add?: number; set?: number; label: string };

/** Reads simple typed logs like "40 pushups, 2 glasses". Sarge's model does this better; this is the fallback. */
export function parseLogs(text: string, habits: Habit[]): ParsedLog[] {
  const t = text.toLowerCase(), out: ParsedLog[] = [];
  const find = (test: (h: Habit) => boolean) => habits.find(h => h.kind !== "weigh" && test(h));
  const num = (re: RegExp) => { const m = t.match(re); return m ? parseFloat(m[1]) : null; };
  let v: number | null, h: Habit | undefined;
  if ((v = num(/(\d+)\s*(?:push[\s-]?ups?|reps?)/)) && (h = find(x => /push/i.test(x.name)))) out.push({ habitId: h.id, add: v, label: `${h.name} +${v}` });
  if ((v = num(/(\d+)\s*(?:glass(?:es)?|cups?)\b/)) && (h = find(x => x.unit === "glasses" || /water/i.test(x.name)))) out.push({ habitId: h.id, add: v, label: `${h.name} +${v}` });
  if ((v = num(/(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?)\s*(?:of\s*)?(?:focus|work|deep)/)) && (h = find(x => x.unit === "min"))) out.push({ habitId: h.id, add: Math.round(v * 60), label: `${h.name} +${hm(Math.round(v * 60))}` });
  else if ((v = num(/(\d+)\s*min(?:ute)?s?\b/)) && (h = find(x => x.unit === "min"))) out.push({ habitId: h.id, add: v, label: `${h.name} +${v} min` });
  if ((v = num(/(\d+)\s*pages?/)) && (h = find(x => x.unit === "pages"))) out.push({ habitId: h.id, add: v, label: `${h.name} +${v} pages` });
  if ((v = num(/(\d+(?:\.\d+)?)\s*k\s*steps/)) && (h = find(x => x.unit === "steps"))) out.push({ habitId: h.id, add: Math.round(v * 1000), label: `${h.name} +${Math.round(v * 1000).toLocaleString("en-US")}` });
  else if ((v = num(/(\d{3,6})\s*steps/)) && (h = find(x => x.unit === "steps"))) out.push({ habitId: h.id, add: v, label: `${h.name} +${v.toLocaleString("en-US")}` });
  if ((v = num(/(?:ran|run|running)\s*(\d+(?:\.\d+)?)\s*k/)) && (h = find(x => x.unit === "km"))) out.push({ habitId: h.id, add: v, label: `${h.name} +${v} km` });
  if (/\bgym\b|worked out|lifted/.test(t) && (h = find(x => x.kind === "once" && /gym/i.test(x.name)))) out.push({ habitId: h.id, set: 1, label: `${h.name}: done` });
  for (const x of habits) {
    if (out.some(o => o.habitId === x.id) || x.kind === "meal" || x.kind === "sleep" || x.kind === "weigh") continue;
    const nm = x.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = t.match(new RegExp("(\\d+(?:\\.\\d+)?)\\s*(?:[a-z]+\\s+){0,2}" + nm));
    if (m) out.push({ habitId: x.id, add: +m[1], label: `${x.name} +${m[1]}` });
    else if (x.kind === "once" && t.includes(x.name.toLowerCase())) out.push({ habitId: x.id, set: 1, label: `${x.name}: done` });
  }
  return out;
}

// ---------- Safety ----------
/** Checked before anything else, in both tones. When it trips, Sarge drops the act for the day. */
export const DISTRESS = /(can.?t do this any ?more|can.?t take it|want to die|wanna die|kill myself|end it all|end my life|hopeless|(no|what.?s the) point (in |of )?(anything|living|life|going on|trying)|hate myself|give up on everything|worthless|so depressed|don.?t want to (be here|wake up|live)|better off without me|nobody would (miss|care)|self.?harm|hurt myself|cutting myself|suicid)/i;
export const HELP_TEXT = { india: "Tele-MANAS, free and open 24 hours", indiaNumber: "14416", elsewhere: "findahelpline.com lists free lines in your country" };

// ---------- Sarge's fixed lines ----------
export function remainText(h: Habit, row?: Partial<DayRow> | null): string {
  const left = Math.max(0, goalOf(h, row as DayRow) - Number(row?.value ?? 0));
  if (h.unit === "min") return `${hm(left)} of focus`;
  if (h.kind === "once") return h.name.toLowerCase();
  if (h.unit === "reps") return `${left} ${h.name.toLowerCase()}`;
  return `${left.toLocaleString("en-US")} ${h.unit}`;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const V = {
  morning: (tone: Tone, name: string, list: string) => tone === "gentle" ? `Morning, ${name}. Today: ${list}. One thing at a time.` : `Up. Today: ${list}. No negotiating with yourself.`,
  callout: (tone: Tone, r: string, h: Habit | null, at: number) => tone === "gentle" ? `It's ${t12(at)}. ${cap(r)} left. A small step now makes bedtime easy.` : h && h.unit !== "reps" ? `${t12(at)}. ${cap(r)} left. Put the phone down and go do it.` : `${t12(at)}. ${cap(r)} left. Get your ass on the floor.`,
  done: (tone: Tone) => tone === "gentle" ? "Lovely. That's clocked." : "Clocked. That's the standard. Keep it.",
  allDone: (tone: Tone) => tone === "gentle" ? "Everything's clocked. Rest well." : "All clocked. Now do it again tomorrow.",
  partial: (tone: Tone, r: string) => tone === "gentle" ? `Good going. ${cap(r)} left whenever you're ready.` : `${cap(r)} left. Half done is not done.`,
  excuse: (tone: Tone, r: string | null, again: boolean) => tone === "gentle" ? (r ? `Tired is real. A little now, then rest. ${cap(r)} left.` : "Tired is real. Do the smallest version, then rest.") : (again ? "That's the second time you've played the tired card this week. " : "Tired is noted. ") + (r ? `${cap(r)} left. Half now, the rest before bed. Move.` : "Do the smallest version now. Move."),
  unknown: () => 'I log numbers and hold you to them. Try "30 pushups" or "2 glasses of water".',
  squadNote: (tone: Tone, name: string, r: string) => tone === "gentle" ? `${name} has ${r} left. 45 minutes to the debrief.` : `${name} is ${r} short with 45 minutes to the debrief. Somebody say something.`,
  distress: () => "I'm dropping the act. That sounded heavy, and you matter more than any streak. Nothing is due tonight. If it feels like too much, talk to someone now.",
  floor: (kcal: number) => `That's ${kcal.toLocaleString("en-US")} kcal today. Under ${CALORIE_FLOOR.toLocaleString("en-US")} is too low to train on. Eat something real before bed.`,
  caption: (tone: Tone, what: string, at: number) => {
    const late = at >= 1200 || at < 240;
    if (late) return tone === "gentle" ? `${cap(what)}. Late, but it's in.` : `${cap(what)} at ${t12(at)}. Late as hell, but it counts.`;
    return tone === "gentle" ? `${cap(what)}. Done by ${t12(at)}.` : `${cap(what)} by ${t12(at)}. No excuses today.`;
  },
  coachComment: (tone: Tone) => tone === "gentle" ? "Proud of that. Same again tomorrow." : "That's the standard. Now do it again tomorrow.",
};

export const HEAT = {
  mild: { mvp: (n: string, t: string) => `${n} hit all ${t}. Nice and steady.`, slack: (n: string, v: number, t: number) => v ? `${n} got to ${v} of ${t}. Close.` : `${n} hasn't started. Tomorrow's a new day.` },
  spicy: { mvp: (n: string, t: string) => `${n} finished all ${t}. Showing off again.`, slack: (n: string, v: number, t: number) => v ? `${n} stopped at ${v}. ${t - v} short and acting like it's fine.` : `${n} logged zero. The squad is not convinced.` },
  savage: { mvp: (n: string, t: string) => `${n} did all ${t}. Everyone else, take notes.`, slack: (n: string, v: number, t: number) => v ? `${n} quit at ${v}. The other ${t - v} are still waiting, and so are we.` : `${n} did jack shit. Not one damn rep.` },
} as const;

// ---------- Cards ----------
export type Card = { style: "blue" | "sun" | "ink" | "flare"; label: string; right: string; big: string; size: "" | "md" | "sm"; what: string; led: string; stamp: string };

export function cardFor(h: Habit, row: Partial<DayRow>, streak: number, rank: number, atMin: number, style: Card["style"] = "blue"): Card {
  const v = Number(row.value ?? 0);
  const big = h.kind === "once" ? "DONE" : h.kind === "sleep" ? sleepText(row.note) : h.unit === "min" ? hm(v) : h.unit === "steps" && v >= 1000 ? `${Math.round(v / 100) / 10}K` : String(v);
  const what = h.kind === "once" ? h.name : h.kind === "sleep" ? "Hours slept" : h.unit === "min" ? "Focus" : h.unit === "reps" ? h.name : `${h.unit} · ${h.name}`;
  const late = atMin >= 1200 || atMin < 240;
  return { style, label: h.name, right: `Day ${streak + 1}`, big, size: big.length >= 5 ? "sm" : big.length >= 4 ? "md" : "", what: late ? `${what}, late` : what, led: `STREAK ${streak} · ${rankName(rank).toUpperCase()}`, stamp: `IN ${String(Math.floor(atMin / 60)).padStart(2, "0")}:${String(atMin % 60).padStart(2, "0")}` };
}

export function sleepText(note: string | null | undefined): string {
  const m = String(note ?? "").match(/(\d+)h\s*(\d+)?/);
  return m ? `${m[1]}:${String(m[2] ? +m[2] : 0).padStart(2, "0")}` : "0";
}

export function valueText(h: Habit, row?: Partial<DayRow> | null): string {
  const v = Number(row?.value ?? 0);
  if (h.kind === "sleep") return row?.note ? sleepText(row.note) : "0";
  if (h.kind === "weigh") return v > 0 ? v.toFixed(1) : "Today";
  if (h.kind === "meal") return (row?.meals ?? []).reduce((a, m) => a + (m.kcal || 0), 0).toLocaleString("en-US");
  if (h.unit === "min") return hm(v);
  if (h.kind === "once") return v >= 1 ? "Done" : "0";
  if (h.unit === "steps" && v >= 1000) return `${Math.round(v / 100) / 10}k`;
  return v.toLocaleString("en-US");
}

export function goalText(h: Habit, row?: Partial<DayRow> | null): string {
  const g = goalOf(h, row as DayRow);
  if (h.kind === "sleep") return row?.note ? `up ${hm(row.wake ?? 390)}` : "tap to log";
  if (h.kind === "weigh") return "only you see it";
  if (h.kind === "meal") return `kcal · ${(row?.meals ?? []).length} of ${h.goal}`;
  if (h.unit === "min") return `of ${hm(g)}`;
  if (h.kind === "once") return row?.done_at ? "clocked" : "not yet";
  if (h.unit === "steps") return `of ${g / 1000}k`;
  return `of ${g.toLocaleString("en-US")}${row?.min_goal ? " today" : ""}`;
}
