import "server-only";
import { addDays, dowOf } from "./day";
import { isDone, scheduled, type Habit } from "./logic";
import { db } from "./supabase";
import { toRow } from "./today";

export type HeatCell = { day: string; cls: string; label: string };

/** 13 weeks of days, Monday first, for the profile heatmap. */
export async function heatmap(userId: string, today: string, joined = ""): Promise<HeatCell[]> {
  const end = addDays(today, 6 - dowOf(today));
  const start = addDays(end, -90);
  const { data } = await db().from("day_results").select("day,all_done,pct,comeback,paused").eq("user_id", userId).gte("day", start).lte("day", today);
  const by = new Map((data ?? []).map(r => [r.day as string, r]));
  const cells: HeatCell[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const r = by.get(d);
    const fut = d > today;
    let cls = fut ? "fut" : "";
    if (r?.paused) cls = "ps";
    else if (r?.comeback) cls = "cb";
    else if (r?.all_done) cls = "l3";
    else if (r && r.pct >= 50) cls = "l2";
    else if (r && r.pct > 0) cls = "l1";
    if (d === today) cls += " now";
    if (!fut && d < joined && !r) cls = "fut";
    cells.push({ day: d, cls, label: fut || (d < joined && !r) ? "" : r?.paused ? "paused" : r?.comeback ? "comeback" : r ? `${r.pct}%` : d === today ? "today" : "nothing" });
  }
  // The grid fills by column: 13 columns of 7 days.
  const cols: HeatCell[] = [];
  for (let row = 0; row < 7; row++) for (let col = 0; col < 13; col++) cols.push(cells[col * 7 + row]);
  return cols;
}

export type HistRow = { habit: string; cells: { day: string; cls: string; text: string }[] };

/** The last 7 days, habit by habit. */
export async function history(userId: string, habits: Habit[], today: string, joined: string): Promise<{ days: string[]; rows: HistRow[] }> {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const { data } = await db().from("habit_days").select("*").eq("user_id", userId).gte("day", days[0]).lte("day", today);
  const by = new Map((data ?? []).map(r => [`${r.habit_id}|${r.day}`, toRow(r)]));
  const rows = habits.filter(h => h.kind !== "weigh").map(h => ({
    habit: h.name,
    cells: days.map(d => {
      const r = by.get(`${h.id}|${d}`);
      if (d < joined) return { day: d, cls: "r", text: "" };
      if (!scheduled(h, d)) return { day: d, cls: "r", text: "rest" };
      const done = isDone(h, r);
      const cls = done ? "s" : r && (r.value > 0 || r.note) ? "p" : d === today ? "" : "m";
      return { day: d, cls: `${cls}${r?.edited ? " ed" : ""}`, text: done ? "✓" : r && r.value > 0 && h.kind === "count" ? String(Math.round((r.value / h.goal) * 100)) + "%" : d === today ? "·" : "✕" };
    }),
  }));
  return { days, rows };
}
