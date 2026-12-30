import "server-only";
import { addDays, appDay, dowOf, localMinutes } from "./day";
import { CALORIE_FLOOR, dayPct, isDone, scheduled, type DayRow, type Habit, type Kind, type Meal } from "./logic";
import { db } from "./supabase";
import type { Profile } from "./supabase-server";

export type HabitFull = Habit & { position: number; ramp: { by: number; to: number } | null; locked: boolean };

const blankRow = (habitId: string): DayRow => ({ habit_id: habitId, value: 0, done: false, done_at: null, note: null, wake: null, meals: [], min_goal: null, edited: false, posted: false });

export function toHabit(r: Record<string, unknown>, locked = false): HabitFull {
  return {
    id: r.id as string, name: r.name as string, unit: r.unit as string, kind: r.kind as Kind, goal: Number(r.goal), step: Number(r.step),
    days: (r.days as number[]) ?? [0, 1, 2, 3, 4, 5, 6], area: r.area as string, position: Number(r.position ?? 0),
    ramp: (r.ramp as HabitFull["ramp"]) ?? null, locked,
  };
}

export function toRow(r: Record<string, unknown>): DayRow {
  return {
    habit_id: r.habit_id as string, value: Number(r.value ?? 0), done: !!r.done, done_at: (r.done_at as string) ?? null, note: (r.note as string) ?? null,
    wake: r.wake == null ? null : Number(r.wake), meals: (r.meals as Meal[]) ?? [], min_goal: r.min_goal == null ? null : Number(r.min_goal),
    edited: !!r.edited, posted: !!r.posted,
  };
}

/** The live challenge's habit is locked so nobody can lower its goal mid-challenge. */
export async function lockedHabit(userId: string): Promise<{ name: string; unit: string } | null> {
  const { data: m } = await db().from("squad_members").select("squad_id").eq("user_id", userId).maybeSingle();
  if (!m) return null;
  const { data: c } = await db().from("challenges").select("habit_name,unit,type").eq("squad_id", m.squad_id).eq("status", "on").maybeSingle();
  return c?.habit_name && c.unit ? { name: c.habit_name, unit: c.unit } : null;
}

export async function loadHabits(userId: string): Promise<HabitFull[]> {
  const [{ data }, lock] = await Promise.all([db().from("habits").select("*").eq("user_id", userId).order("position"), lockedHabit(userId)]);
  return (data ?? []).map(r => toHabit(r, !!lock && lock.name.toLowerCase() === String(r.name).toLowerCase() && lock.unit === r.unit));
}

export async function loadRows(userId: string, day: string): Promise<Map<string, DayRow>> {
  const { data } = await db().from("habit_days").select("*").eq("user_id", userId).eq("day", day);
  return new Map((data ?? []).map(r => [r.habit_id as string, toRow(r)]));
}

export async function loadDay(profile: Profile, day?: string) {
  const today = appDay(profile.tz);
  const d = day ?? today;
  const [habits, rows] = await Promise.all([loadHabits(profile.id), loadRows(profile.id, d)]);
  return { today, day: d, habits, rows, pct: dayPct(habits, rows, d), now: localMinutes(profile.tz) };
}

export const isPaused = (p: Pick<Profile, "pause_from" | "pause_until">, day: string) => !!(p.pause_from && p.pause_until && day >= p.pause_from && day <= p.pause_until);

// ---------- The one place a log is applied ----------
export type LogInput = {
  habitId: string; day?: string;
  add?: number; set?: number;
  sleep?: { h: number; m: number; wake: number };
  meal?: { name: string; what: string; kcal: number }; removeMeal?: number;
  kg?: number; minimum?: boolean; restore?: DayRow;
};
export type LogOutcome = { error?: string; habit?: HabitFull; row?: DayRow; prev?: DayRow; justDone?: boolean; allDone?: boolean; kcal?: number; floor?: boolean; bounty?: string };

const MAX_FIX_BACK = 2;

export async function applyLog(profile: Profile, input: LogInput): Promise<LogOutcome> {
  const today = appDay(profile.tz);
  const day = input.day ?? today;
  const back = Math.round((new Date(today + "T12:00:00Z").getTime() - new Date(day + "T12:00:00Z").getTime()) / 86400000);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || back < 0 || back > MAX_FIX_BACK) return { error: "You can only fix today and the 2 days before it." };

  const { data: hr } = await db().from("habits").select("*").eq("id", input.habitId).eq("user_id", profile.id).maybeSingle();
  if (!hr) return { error: "That habit is gone. Refresh and try again." };
  const habit = toHabit(hr);
  if (!scheduled(habit, day) && !input.restore) return { error: `Rest day for ${habit.name}. Your streak is safe.` };

  const { data: existing } = await db().from("habit_days").select("*").eq("habit_id", habit.id).eq("day", day).maybeSingle();
  const prev = existing ? toRow(existing) : blankRow(habit.id);
  const next: DayRow = { ...prev, meals: [...prev.meals] };
  const cap = Math.max(habit.goal * 20, 1000);

  if (input.restore) {
    Object.assign(next, { value: input.restore.value, note: input.restore.note, wake: input.restore.wake, meals: input.restore.meals ?? [], min_goal: input.restore.min_goal, done_at: input.restore.done_at });
  } else if (habit.kind === "sleep") {
    const s = input.sleep;
    if (!s || !(s.h >= 0 && s.h <= 16) || !(s.m >= 0 && s.m <= 59) || !(s.wake >= 0 && s.wake < 1440)) return { error: "Pick how long you slept and when you woke." };
    next.note = `${Math.round(s.h)}h ${Math.round(s.m)}m`; next.wake = Math.round(s.wake); next.value = Math.round(s.h * 60 + s.m);
  } else if (habit.kind === "meal") {
    if (input.removeMeal != null) next.meals.splice(input.removeMeal, 1);
    else if (input.meal) {
      const kcal = Math.round(Number(input.meal.kcal));
      const what = String(input.meal.what ?? "").trim().slice(0, 60);
      if (!what) return { error: "Say what you ate." };
      if (!(kcal >= 0 && kcal <= 5000)) return { error: "Calories should be between 0 and 5,000." };
      if (next.meals.length >= 8) return { error: "That's 8 meals today. Remove one first." };
      next.meals.push({ name: String(input.meal.name || "Meal").slice(0, 20), what, kcal });
    }
    next.value = next.meals.length;
  } else if (habit.kind === "weigh") {
    const kg = Number(input.kg);
    if (!(kg >= 25 && kg <= 350)) return { error: "Enter your weight in kg, between 25 and 350." };
    next.value = Math.round(kg * 10) / 10;
  } else if (habit.kind === "once") {
    next.value = input.set != null ? (input.set ? 1 : 0) : prev.value >= 1 ? 0 : 1;
  } else {
    const v = input.set != null ? Number(input.set) : prev.value + Number(input.add ?? habit.step);
    if (!Number.isFinite(v)) return { error: "That number didn't make sense." };
    next.value = Math.max(0, Math.min(cap, Math.round(v * 100) / 100));
  }
  if (input.minimum) next.min_goal = Math.max(1, Math.ceil(habit.goal / 2));

  next.done = isDone(habit, next);
  if (!input.restore) next.done_at = next.done ? prev.done_at ?? new Date().toISOString() : null;
  next.edited = prev.edited || back > 0;

  const { error } = await db().from("habit_days").upsert({ ...next, user_id: profile.id, day, updated_at: new Date().toISOString() }, { onConflict: "habit_id,day" });
  if (error) return { error: "Couldn't save that. Try again." };

  // First weigh-in becomes the starting point for kilos shared later.
  if (habit.kind === "weigh" && profile.start_kg == null) await db().from("profiles").update({ start_kg: next.value }).eq("id", profile.id);

  const out: LogOutcome = { habit, row: next, prev, justDone: next.done && !prev.done };
  if (habit.kind === "meal") {
    out.kcal = next.meals.reduce((a, m) => a + (m.kcal || 0), 0);
    out.floor = next.meals.length >= habit.goal && out.kcal < CALORIE_FLOOR;
  }
  if (day === today) {
    const [habits, rows] = await Promise.all([loadHabits(profile.id), loadRows(profile.id, day)]);
    const p = dayPct(habits, rows, day);
    out.allDone = p.total > 0 && p.done === p.total && (out.justDone ?? false);
    if (out.justDone) out.bounty = await tryBounty(profile, habit, next);
    else if (prev.done && !next.done) await dropBounty(profile.id, day);
  }
  return out;
}

/** First to the bounty's number before its deadline takes the crown. */
async function tryBounty(profile: Profile, habit: Habit, row: DayRow): Promise<string | undefined> {
  const { data: m } = await db().from("squad_members").select("squad_id").eq("user_id", profile.id).maybeSingle();
  if (!m) return;
  const day = appDay(profile.tz);
  const { data: b } = await db().from("bounties").select("*").eq("squad_id", m.squad_id).eq("day", day).is("winner", null).maybeSingle();
  if (!b || b.habit_name.toLowerCase() !== habit.name.toLowerCase() || b.unit !== habit.unit) return;
  if (localMinutes(profile.tz) >= b.by_min || row.value < Number(b.n)) return;
  const { data: won } = await db().from("bounties").update({ winner: profile.id, won_at: new Date().toISOString() }).eq("id", b.id).is("winner", null).select("id");
  if (!won?.length) return;
  await squadActivity(m.squad_id, profile.id, "bounty", `took the crown: ${b.habit_name} first, before ${b.by_min / 60} am.`);
  return "You took the crown.";
}

async function dropBounty(userId: string, day: string) {
  await db().from("bounties").update({ winner: null, won_at: null }).eq("winner", userId).eq("day", day);
}

/** Tells everyone else in the squad. */
export async function squadActivity(squadId: string, actor: string, kind: string, body: string, postId?: string) {
  const { data: members } = await db().from("squad_members").select("user_id").eq("squad_id", squadId);
  const rows = (members ?? []).filter(x => x.user_id !== actor).map(x => ({ user_id: x.user_id, actor, kind, body, post_id: postId ?? null }));
  if (rows.length) await db().from("activity").insert(rows);
}

export const weekdayOf = (day: string) => dowOf(day);
export { addDays };
