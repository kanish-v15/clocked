import "server-only";
import * as z from "zod/v4";
import { askAI } from "./ai";
import { addDays, appDay, daysBetween, dowOf, localMinutes } from "./day";
import { dayPct, HEAT, isDone, remainText, rollDay, scheduled, V, type Habit, type StreakState } from "./logic";
import { notify } from "./push";
import { db } from "./supabase";
import type { Profile } from "./supabase-server";
import { squadThread } from "./threads";
import { isPaused, loadHabits, loadRows, toHabit, toRow, type HabitFull } from "./today";

// Runs every 15 minutes. Every step is keyed in sent_log, so a late or repeated run never does anything twice.
const WINDOW = 120; // a timed message older than 2 hours is skipped, not sent late
const DEFAULT_DEBRIEF = 1320;
const BACKUP_AT = 1290; // 9:30 pm: a friend who's done gets asked to nudge
const REVIEW_AT = 1140; // Sunday 7 pm: the weekly review

async function claim(key: string): Promise<boolean> {
  const { error } = await db().from("sent_log").insert({ key });
  return !error;
}

const due = (now: number, at: number) => now >= at && now < at + WINDOW;

export type TickReport = { rolled: number; morning: number; callout: number; notes: number; debriefs: number; cleaned: number };

export async function tick(now = new Date()): Promise<TickReport> {
  const report: TickReport = { rolled: 0, morning: 0, callout: 0, notes: 0, debriefs: 0, cleaned: 0 };
  const { data: people } = await db().from("profiles").select("*").eq("setup_done", true);
  for (const p of (people ?? []) as Profile[]) {
    try {
      report.rolled += await rollover(p, now);
      const fresh = ((await db().from("profiles").select("*").eq("id", p.id).single()).data ?? p) as Profile;
      if (await morning(fresh, now)) report.morning++;
      if (await callout(fresh, now)) report.callout++;
      await weeklyReview(fresh, now);
    } catch (e) {
      console.error("tick failed for a person", e instanceof Error ? e.message : e);
    }
  }
  const { data: squads } = await db().from("squads").select("id");
  for (const s of squads ?? []) {
    try {
      const r = await squadStep(s.id, now);
      report.notes += r.note ? 1 : 0;
      report.debriefs += r.debrief ? 1 : 0;
    } catch (e) {
      console.error("tick failed for a squad", e instanceof Error ? e.message : e);
    }
  }
  report.cleaned = await cleanPhotos(now);
  return report;
}

// ---------- 4 am: close finished days ----------
async function rollover(p: Profile, now: Date): Promise<number> {
  const today = appDay(p.tz, now);
  const yesterday = addDays(today, -1);
  if (!p.last_rolled) {
    // A new person starts clean: nothing before their first day counts against them.
    await db().from("profiles").update({ last_rolled: yesterday }).eq("id", p.id);
    return 0;
  }
  if (p.last_rolled >= yesterday) return 0;
  let day = addDays(p.last_rolled, 1);
  if (daysBetween(day, yesterday) > 14) day = addDays(yesterday, -14);
  const { data: habitRows } = await db().from("habits").select("*").eq("user_id", p.id).order("position");
  const habits = (habitRows ?? []).map(r => toHabit(r));
  let st: StreakState = { streak: p.streak, best: p.best, clocked_days: p.clocked_days, rank_days: p.rank_days, rank: p.rank, miss_run: p.miss_run, comebacks: p.comebacks, comeback_week: p.comeback_week, at_risk: p.at_risk, broken: p.broken };
  let pause = { from: p.pause_from, until: p.pause_until };
  let back: string | null = p.back_from_pause;
  let rolled = 0;
  for (; day <= yesterday; day = addDays(day, 1)) {
    const { data: rr } = await db().from("habit_days").select("*").eq("user_id", p.id).eq("day", day);
    const rows = new Map((rr ?? []).map(r => [r.habit_id as string, toRow(r)]));
    const pct = dayPct(habits, rows, day);
    const paused = !!(pause.from && pause.until && day >= pause.from && day <= pause.until);
    const anyDone = [...rows.values()].some(r => r.value > 0 || r.note);
    // A day with nothing due (all rest days) is neither a hit nor a miss.
    const allDone = pct.total === 0 ? false : pct.done === pct.total;
    const restOnly = pct.total === 0 && !paused;
    const res = restOnly ? { state: st, notes: [], comeback: false } : rollDay(st, day, { allDone, anyDone, paused });
    st = res.state;
    await db().from("day_results").upsert({ user_id: p.id, day, all_done: allDone, pct: pct.pct, comeback: res.comeback, paused });
    for (const n of res.notes) {
      await db().from("activity").insert({ user_id: p.id, kind: n.kind, body: n.text });
      if (n.kind === "risk" || n.kind === "rank_up") await notify(p.id, { title: "Sarge", body: n.text, url: "/profile" });
    }
    // The pause ended: an owed comeback moves to the first day back.
    if (pause.until && day === pause.until) {
      back = addDays(day, 1);
      if (st.at_risk) st.at_risk = { ...st.at_risk, missDay: day };
      pause = { from: null, until: null };
    }
    // Plans that ramp up add their weekly step every Monday.
    if (dowOf(addDays(day, 1)) === 0) {
      for (const h of habits.filter(x => x.ramp && x.goal < x.ramp.to)) {
        h.goal = Math.min(h.ramp!.to, Math.round((h.goal + h.ramp!.by) * 100) / 100);
        // Once the plan reaches its goal the ramp is finished, so the weekly review can suggest raises again.
        await db().from("habits").update({ goal: h.goal, ramp: h.goal >= h.ramp!.to ? null : h.ramp }).eq("id", h.id);
      }
    }
    rolled++;
  }
  const { error } = await db().from("profiles").update({ ...st, last_rolled: yesterday, pause_from: pause.from, pause_until: pause.until, back_from_pause: back }).eq("id", p.id);
  if (error) throw new Error(`couldn't save the rolled days: ${error.message}`);
  return rolled;
}

// ---------- Morning plan and evening callout ----------
const toneOf = (p: Profile, day: string) => (p.gentle_day === day ? "gentle" : p.tone ?? "gentle");

function planList(habits: HabitFull[], day: string): string {
  const list = habits.filter(h => scheduled(h, day) && h.kind !== "sleep").map(h => remainText(h, null));
  return list.length > 3 ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more` : list.join(", ");
}

async function morning(p: Profile, now: Date): Promise<boolean> {
  const day = appDay(p.tz, now);
  if (!due(localMinutes(p.tz, now), p.morning_at) || isPaused(p, day)) return false;
  if (!(await claim(`morning:${p.id}:${day}`))) return false;
  const habits = await loadHabits(p.id);
  const list = planList(habits, day);
  if (!list) return false;
  const body = p.back_from_pause === day ? `Welcome back, ${p.name}. ${p.at_risk ? "Finish everything today and your streak survives. " : ""}Today: ${list}.` : V.morning(toneOf(p, day), p.name, list);
  await db().from("messages").insert({ thread: `sarge:${p.id}`, sender_kind: "sarge", body });
  await notify(p.id, { title: "Sarge", body, url: "/clock" });
  return true;
}

async function callout(p: Profile, now: Date): Promise<boolean> {
  const day = appDay(p.tz, now);
  const at = localMinutes(p.tz, now);
  // On a hard day Sarge stops the callout and the backup ask.
  if (isPaused(p, day) || p.gentle_day === day) return false;
  const backupDue = due(at, BACKUP_AT);
  if (!due(at, p.callout_at) && !backupDue) return false;
  const [habits, rows] = await Promise.all([loadHabits(p.id), loadRows(p.id, day)]);
  const left = habits.filter(h => scheduled(h, day) && h.kind !== "weigh" && !isDone(h, rows.get(h.id)));
  if (!left.length) return false;
  const h = left.find(x => x.kind === "count") ?? left[0];
  if (backupDue) await askBackup(p, day, h, rows.get(h.id) ?? null, now);
  if (!due(at, p.callout_at) || !(await claim(`callout:${p.id}:${day}`))) return false;
  const body = V.callout(toneOf(p, day), remainText(h, rows.get(h.id)), h, p.callout_at);
  await db().from("messages").insert({ thread: `sarge:${p.id}`, sender_kind: "sarge", body });
  await notify(p.id, { title: "Sarge", body, url: "/clock" });
  return true;
}

/** Sunday evening: how the week went, and a nudge to raise a goal that was hit every day. */
async function weeklyReview(p: Profile, now: Date) {
  const day = appDay(p.tz, now);
  if (dowOf(day) !== 6 || !due(localMinutes(p.tz, now), REVIEW_AT) || isPaused(p, day)) return;
  if (!(await claim(`review:${p.id}:${day}`))) return;
  const monday = addDays(day, -6);
  const [{ data: results }, { data: logs }, habits] = await Promise.all([
    db().from("day_results").select("day,all_done").eq("user_id", p.id).gte("day", monday).lt("day", day),
    db().from("habit_days").select("habit_id,day,value,done").eq("user_id", p.id).gte("day", monday).lte("day", day),
    loadHabits(p.id),
  ]);
  const clocked = (results ?? []).filter(r => r.all_done).length;
  const finished = (results ?? []).length;
  // A counting habit hit on every day it was due, at least 5 times, can go up about 10%.
  let raise: { h: HabitFull; to: number } | null = null;
  for (const h of habits.filter(x => x.kind === "count" && !x.ramp)) {
    const dueDays = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter(d => scheduled(h, d));
    const hit = dueDays.filter(d => (logs ?? []).some(l => l.habit_id === h.id && l.day === d && Number(l.value) >= h.goal)).length;
    if (dueDays.length >= 5 && hit === dueDays.length) {
      const to = Math.max(h.goal + h.step, Math.round((h.goal * 1.1) / h.step) * h.step);
      raise = { h, to };
      break;
    }
  }
  const tone = toneOf(p, day);
  const head = tone === "gentle" ? `Your week: ${clocked} of ${finished || 6} days fully clocked.` : `Week's in. ${clocked} of ${finished || 6} days clocked.`;
  const tail = raise ? (tone === "gentle" ? ` You hit ${raise.h.name.toLowerCase()} every day. Ready for ${raise.to.toLocaleString("en-US")}?` : ` ${raise.h.name} every damn day. Time to raise it to ${raise.to.toLocaleString("en-US")}.`) : clocked >= 5 ? (tone === "gentle" ? " That's a strong week. Same again." : " Solid. Don't get comfortable.") : (tone === "gentle" ? " Pick one habit to protect next week." : " Not good enough. Pick one habit and own it next week.");
  const body = head + tail;
  await db().from("messages").insert({ thread: `sarge:${p.id}`, sender_kind: "sarge", body, card: raise ? [{ type: "raise", habitId: raise.h.id, name: raise.h.name, to: raise.to, unit: raise.h.unit }] : null });
  await notify(p.id, { title: "Sarge", body, url: "/chat/sarge" });
}

/** Both people must have said yes: this person to "send a friend after me", the friend to "ask me to nudge". */
async function askBackup(p: Profile, day: string, h: Habit, row: Parameters<typeof remainText>[1], now: Date) {
  if (!p.backup_me) return;
  const { data: m } = await db().from("squad_members").select("squad_id").eq("user_id", p.id).maybeSingle();
  if (!m) return;
  const { data: mates } = await db().from("squad_members").select("user_id,profiles(*)").eq("squad_id", m.squad_id).neq("user_id", p.id);
  for (const x of mates ?? []) {
    const f = (Array.isArray(x.profiles) ? x.profiles[0] : x.profiles) as Profile | null;
    const fd = f ? appDay(f.tz, now) : "";
    if (!f || !f.backup_help || isPaused(f, fd)) continue;
    const [fh, fr] = await Promise.all([loadHabits(f.id), loadRows(f.id, fd)]);
    const fp = dayPct(fh, fr, fd);
    if (fp.total === 0 || fp.done < fp.total) continue;
    if (!(await claim(`backup:${p.id}:${day}`))) return;
    const text = `is ${remainText(h, row)} short. Sarge asked you to nudge them before the debrief.`;
    await db().from("activity").insert({ user_id: f.id, actor: p.id, kind: "askbackup", body: text, ref: p.id });
    await notify(f.id, { title: "Sarge", body: `${p.name} ${text}`, url: "/activity" });
    return;
  }
}

// ---------- The squad's evening: note at 45 minutes, then the debrief ----------
async function squadStep(squadId: string, now: Date): Promise<{ note: boolean; debrief: boolean }> {
  const { data: sq } = await db().from("squads").select("*").eq("id", squadId).single();
  if (!sq) return { note: false, debrief: false };
  const { data: cap } = await db().from("profiles").select("tz").eq("id", sq.captain_id).single();
  const tz = cap?.tz ?? "Asia/Kolkata";
  const day = appDay(tz, now);
  const at = localMinutes(tz, now);
  const { data: chal } = await db().from("challenges").select("*").eq("squad_id", squadId).eq("status", "on").maybeSingle();
  const debriefAt = chal?.debrief_at ?? DEFAULT_DEBRIEF;
  const { data: mrows } = await db().from("squad_members").select("user_id,profiles(*)").eq("squad_id", squadId).order("joined_at");
  const members = (mrows ?? []).map(r => (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as Profile).filter(Boolean);
  if (members.length < 2) return { note: false, debrief: false };
  let note = false, debrief = false;
  if (due(at, debriefAt - 45) && at < debriefAt && (await claim(`note:${squadId}:${day}`))) note = await squadNote(squadId, members, chal?.heat ?? "spicy", now);
  if (due(at, debriefAt) && (await claim(`debrief:${squadId}:${day}`))) debrief = await writeDebrief(sq, members, day, chal, now);
  return { note, debrief };
}

async function squadNote(squadId: string, members: Profile[], heat: string, now: Date): Promise<boolean> {
  let any = false;
  for (const m of members) {
    const d = appDay(m.tz, now);
    if (isPaused(m, d) || m.gentle_day === d) continue;
    const [h, r] = await Promise.all([loadHabits(m.id), loadRows(m.id, d)]);
    const left = h.find(x => scheduled(x, d) && x.kind !== "weigh" && !isDone(x, r.get(x.id)));
    if (!left) continue;
    await db().from("messages").insert({ thread: squadThread(squadId), sender_kind: "coach", body: V.squadNote(heat === "mild" ? "gentle" : "brutal", m.name, remainText(left, r.get(left.id))) });
    any = true;
  }
  return any;
}

type Row = { id: string; name: string; color: string; pct: number; val: number | null; off: boolean; soft: boolean };
type DuelOut = { a: string; b: string; va?: number; vb?: number; win?: string | null; ducked?: string };

const DebriefAI = z.object({
  headline: z.string().describe("At most 5 words, like a tabloid headline"),
  mvp: z.string().nullable().describe("One line about the MVP, or null if there is none"),
  slacker: z.string().nullable().describe("One line about the Slacker, or null if there is none"),
  people: z.array(z.object({ id: z.string(), line: z.string().describe("One short line about their day, at most 14 words") })),
});

function heatRules(heat: string) {
  if (heat === "mild") return "Mild: friendly ribbing only. Warm, never mean. No swearing.";
  if (heat === "savage") return "Savage: roast hard and be funny. Swearing is fine (damn, hell, ass, shit). Never slurs.";
  return "Spicy: cheeky and teasing, a little bite. No swearing.";
}

async function writeDebrief(sq: { id: string; name: string; health: number; titles: { day: string; mvp: string | null; slack: string | null } | null; owed: unknown[] }, members: Profile[], day: string, chal: Record<string, unknown> | null, now: Date): Promise<boolean> {
  const c = chal && String(chal.start_day) <= day ? chal : null;
  const heat = String(chal?.heat ?? "spicy");
  const habitName = c?.habit_name ? String(c.habit_name).toLowerCase() : null;
  const rows: Row[] = [];
  for (const m of members) {
    const d = appDay(m.tz, now);
    const [h, r] = await Promise.all([loadHabits(m.id), loadRows(m.id, d)]);
    const pct = dayPct(h, r, d);
    let val: number | null = null;
    if (c) {
      if (c.type === "streak") val = m.streak + (pct.total && pct.done === pct.total ? 1 : 0);
      else if (c.type === "kilos") {
        const { data: w } = await db().from("habit_days").select("value,habits!inner(kind)").eq("user_id", m.id).eq("habits.kind", "weigh").gt("value", 0).order("day", { ascending: false }).limit(1);
        val = m.start_kg && w?.[0] ? Math.max(0, Math.round((m.start_kg - Number(w[0].value)) * 10) / 10) : 0;
      } else {
        const ch = h.find(x => x.name.toLowerCase() === habitName && x.unit === c.unit);
        val = ch ? Number(r.get(ch.id)?.value ?? 0) : 0;
      }
    }
    rows.push({ id: m.id, name: m.name, color: m.color, pct: pct.pct, val, off: isPaused(m, d), soft: m.gentle_day === d });
  }
  if (c) {
    const log = { ...((c.log as Record<string, Record<string, number>>) ?? {}) };
    log[day] = Object.fromEntries(rows.map(r => [r.id, r.val ?? 0]));
    await db().from("challenges").update({ log }).eq("id", c.id as string);
    c.log = log;
  }

  // Health: everyone who isn't paused clocked in, +15. Otherwise -10 for each who didn't. At zero the squad pays up and it refills.
  const missed = rows.filter(r => r.pct < 100 && !r.off);
  const delta = missed.length ? -10 * missed.length : 15;
  let health = Math.max(0, Math.min(100, sq.health + delta));
  let paid: string | null = null;
  const owed = [...(sq.owed ?? [])];
  if (health <= 0) {
    paid = ({ coffee: "a round of coffee", dare: "a dare each", none: "nothing but pride" } as Record<string, string>)[String(chal?.stakes ?? "coffee")] ?? "the stakes";
    owed.push({ day, what: paid });
    health = 100;
  }

  const sorted = [...rows].sort((a, b) => b.pct - a.pct || (b.val ?? 0) - (a.val ?? 0));
  const mvp = sorted[0] && sorted[0].pct >= 100 ? sorted[0].id : null;
  // The Slacker: never two nights running, never someone paused or having a hard day, and only someone who was nudged and still didn't do it.
  const prevSlack = sq.titles && sq.titles.day === addDays(day, -1) ? sq.titles.slack : null;
  const { data: nudged } = await db().from("nudges").select("to_user").in("to_user", rows.map(r => r.id)).eq("day", day);
  const nudgedIds = new Set((nudged ?? []).map(n => n.to_user));
  const cands = sorted.filter(r => !r.off && !r.soft && r.pct < 50 && r.id !== mvp && r.id !== prevSlack && nudgedIds.has(r.id));
  const slack = cands.length ? cands[cands.length - 1].id : null;

  const duels: DuelOut[] = [];
  const { data: ds } = await db().from("duels").select("*").eq("squad_id", sq.id).eq("day", day);
  for (const x of ds ?? []) {
    if (x.status === "pending" || x.status === "declined") {
      await db().from("duels").update({ status: "declined" }).eq("id", x.id);
      duels.push({ a: x.from_user, b: x.to_user, ducked: x.to_user });
      continue;
    }
    if (x.status !== "on") continue;
    const val = async (uid: string) => {
      const m = members.find(y => y.id === uid);
      if (!m) return 0;
      const { data: hh } = await db().from("habits").select("id").eq("user_id", uid).ilike("name", x.habit_name).eq("unit", x.unit).maybeSingle();
      if (!hh) return 0;
      const { data: hd } = await db().from("habit_days").select("value").eq("habit_id", hh.id).eq("day", appDay(m.tz, now)).maybeSingle();
      return Number(hd?.value ?? 0);
    };
    const va = await val(x.from_user), vb = await val(x.to_user);
    const win = va === vb ? null : va > vb ? x.from_user : x.to_user;
    await db().from("duels").update({ status: "done", result: { va, vb, win } }).eq("id", x.id);
    if (win) {
      const { data: w } = await db().from("profiles").select("duels_won").eq("id", win).single();
      await db().from("profiles").update({ duels_won: (w?.duels_won ?? 0) + 1 }).eq("id", win);
    }
    duels.push({ a: x.from_user, b: x.to_user, va, vb, win });
  }

  const target = c ? Number(c.target) : 100;
  const nm = (id: string) => rows.find(r => r.id === id)?.name ?? "Someone";
  const fixed = HEAT[(heat as keyof typeof HEAT)] ?? HEAT.spicy;
  let headline = mvp ? `${nm(mvp)} runs the squad` : missed.length ? "Nobody's perfect tonight" : "Clean sweep";
  let mvpLine = mvp ? fixed.mvp(nm(mvp), c ? target.toLocaleString("en-US") : "of it") : null;
  let slackLine = slack ? fixed.slack(nm(slack), rows.find(r => r.id === slack)?.val ?? 0, target) : null;
  const lines: Record<string, string> = Object.fromEntries(rows.map(r => [r.id, r.off ? "On pause. Streak frozen." : r.pct >= 100 ? "Clocked everything." : `${r.pct}% of the day done.`]));

  const ai = await askAI({
    kind: "debrief",
    schema: DebriefAI,
    maxTokens: 700,
    system: `You write the nightly debrief for ${sq.name}, a squad on Clocked, an app where friends post proof they showed up for their habits.
Heat tonight: ${heatRules(heat)}
Never comment on anyone's body, weight or looks. Never use a real person's name or catchphrases. No emoji. No em dashes.
People marked "paused" or "hard day" get a kind line and are never roasted.
The MVP and the Slacker are already decided. Write their lines and one line per person.`,
    turns: [{ role: "user", content: JSON.stringify({
      day, challenge: c ? { title: c.title, day: daysBetween(String(c.start_day), day) + 1, of: c.length, target } : null,
      health: { now: health, change: delta, paid },
      mvp: mvp ? nm(mvp) : null, slacker: slack ? nm(slack) : null,
      people: rows.map(r => ({ id: r.id, name: r.name, percent_of_day_done: r.pct, challenge_value: r.val, paused: r.off, hard_day: r.soft })),
      duels: duels.map(d => d.ducked ? { between: [nm(d.a), nm(d.b)], ducked_by: nm(d.ducked) } : { between: [nm(d.a), nm(d.b)], score: [d.va, d.vb], winner: d.win ? nm(d.win) : "tie" }),
    }) }],
  });
  if (ai) {
    headline = ai.headline || headline;
    if (mvp && ai.mvp) mvpLine = ai.mvp;
    if (slack && ai.slacker) slackLine = ai.slacker;
    for (const pl of ai.people) if (lines[pl.id] && pl.line) lines[pl.id] = pl.line.slice(0, 140);
  }

  const data = {
    day, heat, health, delta, paid, mvp, slack, headline, mvpLine, slackLine, lines, duels, written_by: ai ? "sarge" : "fixed",
    chal: c ? { title: c.title, n: daysBetween(String(c.start_day), day) + 1, length: c.length, target, unit: c.unit, type: c.type } : null,
    rows: rows.map(r => ({ id: r.id, name: r.name, color: r.color, pct: r.pct, val: r.val, off: r.off })),
  };
  const { data: deb } = await db().from("debriefs").insert({ squad_id: sq.id, day, data }).select("id").single();
  if (!deb) return false;
  await db().from("squads").update({ health, owed, titles: { day, mvp, slack } }).eq("id", sq.id);
  await db().from("posts").insert({ squad_id: sq.id, kind: "debrief", debrief_id: deb.id, day });
  for (const m of members) {
    await db().from("activity").insert({ user_id: m.id, kind: "debrief", body: `The debrief is in for ${sq.name}.`, ref: deb.id });
    await notify(m.id, { title: sq.name, body: "The debrief is in. Find out who got clocked tonight.", url: `/debrief/${deb.id}`, urgent: true });
  }

  await nextBounty(sq.id, members, addDays(day, 1), c);
  if (c && daysBetween(String(c.start_day), day) + 1 >= Number(c.length)) await endChallenge(sq, members, c, day);
  return true;
}

async function nextBounty(squadId: string, members: Profile[], day: string, c: Record<string, unknown> | null) {
  const { data: has } = await db().from("bounties").select("id").eq("squad_id", squadId).eq("day", day).maybeSingle();
  if (has) return;
  // The challenge habit if it counts something, otherwise the counting habit most of the squad has.
  let pick: { name: string; unit: string; goal: number } | null = null;
  const all = (await Promise.all(members.map(m => loadHabits(m.id)))).flat().filter(h => h.kind === "count");
  if (c?.habit_name) {
    const h = all.find(x => x.name.toLowerCase() === String(c.habit_name).toLowerCase() && x.unit === c.unit);
    if (h) pick = h;
  }
  if (!pick) {
    const tally = new Map<string, { h: HabitFull; n: number }>();
    for (const h of all) { const k = `${h.name.toLowerCase()}|${h.unit}`; const t = tally.get(k); tally.set(k, { h: t?.h ?? h, n: (t?.n ?? 0) + 1 }); }
    const best = [...tally.values()].sort((a, b) => b.n - a.n)[0];
    if (best && best.n >= 2) pick = best.h;
  }
  if (!pick) return;
  const n = Math.max(1, Math.round(pick.goal / 2));
  await db().from("bounties").insert({ squad_id: squadId, day, habit_name: pick.name, unit: pick.unit, n, by_min: 480 });
}

async function endChallenge(sq: { id: string; name: string }, members: Profile[], c: Record<string, unknown>, day: string) {
  const log = (c.log as Record<string, Record<string, number>>) ?? {};
  const tally: Record<string, number> = Object.fromEntries(members.map(m => [m.id, 0]));
  const target = Number(c.target);
  if (c.type === "reps" || c.type === "custom") Object.values(log).forEach(d => Object.entries(d).forEach(([id, v]) => { if (id in tally && v >= target) tally[id]++; }));
  else { const last = log[day] ?? {}; members.forEach(m => (tally[m.id] = Number(last[m.id] ?? 0))); }
  const standings = members.map(m => ({ id: m.id, name: m.name, color: m.color, n: tally[m.id] })).sort((a, b) => b.n - a.n);
  const habits = (await Promise.all(members.map(m => loadHabits(m.id)))).flat();
  const has = (name: string) => habits.some(h => h.name.toLowerCase() === name);
  const proposals: { title: string; why: string; type: string; habit: string | null; target: number; length: number }[] = [];
  if (has("sleep")) proposals.push({ title: "7 days of 7-hour sleep", why: "Sleep is the habit squads let slide first.", type: "custom", habit: "Sleep", target: 1, length: 7 });
  if (has("steps")) proposals.push({ title: "30 days of 8,000 steps", why: "Steps slip on weekends. A month fixes that.", type: "reps", habit: "Steps", target: 8000, length: 30 });
  proposals.push({ title: "Longest streak in 30 days", why: "Go again, and this time nobody breaks.", type: "streak", habit: null, target: 30, length: 30 });
  if (has("read")) proposals.push({ title: "20 pages a day for 7 days", why: "Reading is easy to skip. Make it a race.", type: "reps", habit: "Read", target: 20, length: 7 });
  const ended = { day, title: c.title, length: c.length, type: c.type, target, stakes: c.stakes, standings, winner: standings[0]?.id, loser: standings[standings.length - 1]?.id, proposals: proposals.slice(0, 3) };
  await db().from("challenges").update({ status: "ended", ended }).eq("id", c.id as string);
  const winner = standings[0]?.name ?? "Someone";
  await db().from("messages").insert({ thread: squadThread(sq.id), sender_kind: "coach", body: `${c.title} is over. ${winner} won. Pick the next one on the Board.` });
  for (const m of members) await db().from("activity").insert({ user_id: m.id, kind: "challenge_end", body: `${c.title} is over. ${m.id === standings[0]?.id ? "You won" : `${winner} won`}.` });
}

// ---------- Photos are kept 7 days ----------
async function cleanPhotos(now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - 7 * 86400000).toISOString();
  const { data } = await db().from("posts").select("id,photo_path").not("photo_path", "is", null).lt("created_at", cutoff).limit(100);
  if (!data?.length) return 0;
  await db().storage.from("proof").remove(data.map(p => p.photo_path as string));
  await db().from("posts").update({ photo_path: null, kind: "card" }).in("id", data.map(p => p.id));
  return data.length;
}
