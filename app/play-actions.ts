"use server";

// Everything a signed-in person does after setup: logging, posting, the squad game, Sarge and settings.
// Each action checks who is asking first, then writes with the server's own client.
import { revalidatePath } from "next/cache";
import { addDays, appDay, localMinutes, monthOf } from "@/lib/day";
import { cardFor, isDone, PACE_KG_PER_WEEK, remainText, scheduled, V, type Card, type DayRow } from "@/lib/logic";
import { notify } from "@/lib/push";
import { talkToSarge, toneFor, type SargeResult } from "@/lib/sarge";
import { db } from "@/lib/supabase";
import { currentUser, type Profile, type Share } from "@/lib/supabase-server";
import { dmThread } from "@/lib/threads";
import { applyLog, loadHabits, loadRows, squadActivity, type LogInput, type LogOutcome } from "@/lib/today";

type Result = { error?: string };
const SQUAD_MIN = 3;

async function me(): Promise<Profile | null> {
  const { profile } = await currentUser();
  return profile?.setup_done ? profile : null;
}
async function squadOf(userId: string): Promise<string | null> {
  const { data } = await db().from("squad_members").select("squad_id").eq("user_id", userId).maybeSingle();
  return data?.squad_id ?? null;
}
async function sameSquad(a: string, b: string): Promise<string | null> {
  const [x, y] = await Promise.all([squadOf(a), squadOf(b)]);
  return x && x === y ? x : null;
}

// ---------- Logging ----------
export type LogReply = Omit<LogOutcome, "habit"> & { say?: string; name?: string };

export async function logAction(input: LogInput): Promise<LogReply> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const out = await applyLog(p, input);
  if (out.error) return { error: out.error };
  const tone = toneFor(p);
  let say: string | undefined;
  if (out.floor) say = V.floor(out.kcal ?? 0);
  else if (out.allDone) say = V.allDone(tone);
  else if (out.justDone) say = V.done(tone);
  if (out.bounty) say = `${out.bounty} ${say ?? ""}`.trim();
  revalidatePath("/home");
  return { row: out.row, prev: out.prev, justDone: out.justDone, allDone: out.allDone, kcal: out.kcal, floor: out.floor, bounty: out.bounty, say, name: out.habit?.name };
}

export async function undoAction(habitId: string, day: string, prev: DayRow): Promise<LogReply> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const out = await applyLog(p, { habitId, day, restore: prev });
  revalidatePath("/home");
  return out.error ? { error: out.error } : { row: out.row };
}

export type HabitInput = { id?: string; name: string; unit: string; kind: "count" | "once" | "sleep" | "meal" | "weigh"; goal: number; step: number; days: number[]; area: string };

export async function saveHabitAction(h: HabitInput): Promise<Result & { id?: string }> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const name = h.name.trim().slice(0, 40);
  const unit = (h.kind === "once" ? "times" : h.kind === "sleep" ? "hours" : h.kind === "meal" ? "meals" : h.kind === "weigh" ? "kg" : h.unit.trim().toLowerCase()).slice(0, 20);
  const days = [...new Set(h.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  const goal = h.kind === "once" || h.kind === "sleep" || h.kind === "weigh" ? 1 : Math.round(Number(h.goal) * 100) / 100;
  const step = h.kind === "count" ? Math.max(0.5, Math.round(Number(h.step) * 100) / 100) : 1;
  if (!name) return { error: "Give the habit a name." };
  if (!unit) return { error: "Say what you count, like reps or pages." };
  if (!days.length) return { error: "Pick at least one day." };
  if (!(goal > 0 && goal <= 100000)) return { error: "Set a daily goal above 0." };
  if (h.kind === "meal" && goal > 8) return { error: "Up to 8 meals a day." };
  if (!["count", "once", "sleep", "meal", "weigh"].includes(h.kind)) return { error: "Pick a kind of habit." };
  const area = ["fitness", "sleep", "diet", "work", "mind"].includes(h.area) ? h.area : "fitness";

  const habits = await loadHabits(p.id);
  if (h.id) {
    const old = habits.find(x => x.id === h.id);
    if (!old) return { error: "That habit is gone. Refresh and try again." };
    if (old.locked && (name.toLowerCase() !== old.name.toLowerCase() || unit !== old.unit || goal < old.goal || days.length < old.days.length)) return { error: "This habit is in your squad's challenge. You can raise the goal, but nothing else until it ends." };
    if (old.kind !== h.kind) return { error: "You can't change what kind of habit it is. Add a new one instead." };
    const { error } = await db().from("habits").update({ name, unit, goal, step, days, area }).eq("id", h.id).eq("user_id", p.id);
    if (error) return { error: "Couldn't save that. Try again." };
    revalidatePath("/clock");
    return { id: h.id };
  }
  if (habits.length >= 12) return { error: "That's 12 habits. Remove one first." };
  if (habits.some(x => x.name.toLowerCase() === name.toLowerCase())) return { error: `You already have ${name}.` };
  const { data, error } = await db().from("habits").insert({ user_id: p.id, name, unit, kind: h.kind, goal, step, days, area, position: habits.length }).select("id").single();
  if (error) return { error: "Couldn't add that. Try again." };
  revalidatePath("/clock");
  return { id: data.id };
}

export async function deleteHabitAction(id: string): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const habits = await loadHabits(p.id);
  const h = habits.find(x => x.id === id);
  if (!h) return {};
  if (h.locked) return { error: "This habit is in your squad's challenge. It stays until the challenge ends." };
  if (habits.length <= 1) return { error: "Keep at least one habit." };
  await db().from("habits").delete().eq("id", id).eq("user_id", p.id);
  revalidatePath("/clock");
  return {};
}

// ---------- Sarge ----------
export async function sargeAction(text: string): Promise<SargeResult> {
  const p = await me();
  if (!p) return { reply: "", cards: [], logged: false, allDone: false, error: "Your sign-in ran out. Sign in again." };
  const r = await talkToSarge(p, text);
  if (r.logged) revalidatePath("/home");
  return r;
}

export async function clearMemoryAction(id?: string): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const q = db().from("sarge_memory").delete().eq("user_id", p.id);
  await (id ? q.eq("id", id) : q);
  revalidatePath("/profile");
  return {};
}

// ---------- Posts ----------
export async function postAction(input: { habitId: string; caption: string; style: Card["style"]; photoPath?: string; share?: boolean }): Promise<Result & { id?: string }> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const day = appDay(p.tz);
  const [habits, rows] = await Promise.all([loadHabits(p.id), loadRows(p.id, day)]);
  const h = habits.find(x => x.id === input.habitId);
  const row = rows.get(input.habitId);
  if (!h) return { error: "That habit is gone. Refresh and try again." };
  if (h.kind === "weigh") return { error: "Weigh-ins stay private. Only you see them." };
  if (!row || !isDone(h, row)) return { error: `Finish ${h.name.toLowerCase()} first. Posts are proof.` };
  if (row.posted) return { error: `You already posted ${h.name.toLowerCase()} today.` };
  const caption = input.caption.trim().slice(0, 220);
  const style = (["blue", "sun", "ink", "flare"] as const).includes(input.style) ? input.style : "blue";
  let photo: string | null = null;
  if (input.photoPath) {
    if (!input.photoPath.startsWith(`${p.id}/`) || input.photoPath.includes("..")) return { error: "That photo didn't upload. Try again." };
    const folder = input.photoPath.split("/").slice(0, -1).join("/");
    const { data: files } = await db().storage.from("proof").list(folder, { search: input.photoPath.split("/").pop() });
    if (!files?.length) return { error: "That photo didn't upload. Try again." };
    photo = input.photoPath;
  }
  const doneAt = row.done_at ? localMinutes(p.tz, new Date(row.done_at)) : localMinutes(p.tz);
  const card = cardFor(h, row, p.streak, p.rank, doneAt, style);
  const squadId = await squadOf(p.id);
  const { data: post, error } = await db().from("posts").insert({
    user_id: p.id, squad_id: squadId, habit_id: h.id, day, kind: photo ? "photo" : "card", card, caption: caption || V.caption(toneFor(p), card.what.toLowerCase(), doneAt), photo_path: photo,
  }).select("id").single();
  if (error || !post) return { error: "Couldn't post that. Try again." };
  await Promise.all([
    db().from("habit_days").update({ posted: true }).eq("habit_id", h.id).eq("day", day),
    db().from("comments").insert({ post_id: post.id, coach_of: p.id, body: V.coachComment(toneFor(p)) }),
    squadId ? squadActivity(squadId, p.id, "post", `posted ${h.name.toLowerCase()}.`, post.id) : Promise.resolve(),
  ]);
  revalidatePath("/home");
  revalidatePath("/profile");
  return { id: post.id };
}

export async function deletePostAction(id: string): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const { data: post } = await db().from("posts").select("id,photo_path,habit_id,day,user_id").eq("id", id).eq("user_id", p.id).maybeSingle();
  if (!post) return {};
  if (post.photo_path) await db().storage.from("proof").remove([post.photo_path]);
  await db().from("posts").delete().eq("id", id);
  if (post.habit_id && post.day) await db().from("habit_days").update({ posted: false }).eq("habit_id", post.habit_id).eq("day", post.day);
  await recountRespect(p.id);
  revalidatePath("/home");
  revalidatePath("/profile");
  return {};
}

async function canSee(p: Profile, postId: string): Promise<{ user_id: string | null; squad_id: string | null } | null> {
  const { data: post } = await db().from("posts").select("user_id,squad_id").eq("id", postId).maybeSingle();
  if (!post) return null;
  if (post.user_id === p.id) return post;
  const sid = await squadOf(p.id);
  return sid && post.squad_id === sid ? post : null;
}

async function recountRespect(userId: string) {
  const { data } = await db().from("posts").select("respect_count").eq("user_id", userId);
  await db().from("profiles").update({ respect: (data ?? []).reduce((a, r) => a + (r.respect_count || 0), 0) }).eq("id", userId);
}

export async function respectAction(postId: string, on: boolean): Promise<Result & { count?: number }> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const post = await canSee(p, postId);
  if (!post) return { error: "That post is gone." };
  if (on) {
    const { error } = await db().from("respects").insert({ post_id: postId, user_id: p.id });
    if (!error && post.user_id && post.user_id !== p.id) await db().from("activity").insert({ user_id: post.user_id, actor: p.id, kind: "respect", body: "gave your post respect.", post_id: postId });
  } else await db().from("respects").delete().eq("post_id", postId).eq("user_id", p.id);
  const { count } = await db().from("respects").select("*", { count: "exact", head: true }).eq("post_id", postId);
  await db().from("posts").update({ respect_count: count ?? 0 }).eq("id", postId);
  if (post.user_id) await recountRespect(post.user_id);
  return { count: count ?? 0 };
}

export async function commentAction(postId: string, body: string): Promise<Result & { id?: string }> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const text = body.trim().slice(0, 300);
  if (!text) return { error: "Write something first." };
  const post = await canSee(p, postId);
  if (!post) return { error: "That post is gone." };
  const { data, error } = await db().from("comments").insert({ post_id: postId, user_id: p.id, body: text }).select("id").single();
  if (error) return { error: "Couldn't send that. Try again." };
  if (post.user_id && post.user_id !== p.id) {
    await db().from("activity").insert({ user_id: post.user_id, actor: p.id, kind: "comment", body: `commented: ${text.slice(0, 80)}`, post_id: postId });
    await notify(post.user_id, { title: p.name, body: `Commented on your post: ${text.slice(0, 100)}`, url: `/p/${postId}` });
  }
  return { id: data.id };
}

// ---------- Squad play ----------
export async function nudgeAction(toUser: string): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  if (toUser === p.id) return { error: "You can't nudge yourself." };
  const sid = await sameSquad(p.id, toUser);
  if (!sid) return { error: "They're not in your squad." };
  const { data: them } = await db().from("profiles").select("*").eq("id", toUser).maybeSingle();
  if (!them) return { error: "They're not in your squad." };
  const day = appDay(them.tz);
  const { error } = await db().from("nudges").insert({ from_user: p.id, to_user: toUser, day });
  if (error) return { error: `You already nudged ${them.name} today.` };
  const [habits, rows] = await Promise.all([loadHabits(toUser), loadRows(toUser, day)]);
  const left = habits.find(h => scheduled(h, day) && h.kind !== "weigh" && !isDone(h, rows.get(h.id)));
  const line = left ? `${remainText(left, rows.get(left.id))} left. Go.` : "Nudge. Get it done.";
  const thread = dmThread(p.id, toUser);
  await db().from("messages").insert({ thread, sender: p.id, sender_kind: "person", body: line });
  await db().from("activity").insert({ user_id: toUser, actor: p.id, kind: "nudge", body: `nudged you: ${line}` });
  await notify(toUser, { title: p.name, body: `Nudged you: ${line}`, url: `/chat/${thread}` });
  return {};
}

export async function sendMessageAction(thread: string, body: string): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const text = body.trim().slice(0, 1200);
  if (!text) return { error: "Write something first." };
  const sid = await squadOf(p.id);
  let others: string[] = [];
  let title = p.name;
  if (thread === `squad:${sid}` && sid) {
    const { data: m } = await db().from("squad_members").select("user_id").eq("squad_id", sid);
    others = (m ?? []).map(x => x.user_id).filter(id => id !== p.id);
    const { data: s } = await db().from("squads").select("name").eq("id", sid).single();
    title = `${p.name} in ${s?.name ?? "your squad"}`;
  } else if (thread.startsWith("dm:")) {
    const [, a, b] = thread.split(":");
    const other = a === p.id ? b : b === p.id ? a : null;
    if (!other || !(await sameSquad(p.id, other))) return { error: "You can only message people in your squad." };
    others = [other];
  } else return { error: "You can't write there." };
  const { error } = await db().from("messages").insert({ thread, sender: p.id, sender_kind: "person", body: text });
  if (error) return { error: "Couldn't send that. Try again." };
  await db().from("thread_reads").upsert({ user_id: p.id, thread, read_at: new Date().toISOString() });
  await Promise.all(others.map(id => notify(id, { title, body: text.slice(0, 120), url: `/chat/${thread}` })));
  return {};
}

export async function markReadAction(thread: string): Promise<void> {
  const p = await me();
  if (!p) return;
  await db().from("thread_reads").upsert({ user_id: p.id, thread, read_at: new Date().toISOString() });
}

export async function readActivityAction(): Promise<void> {
  const p = await me();
  if (!p) return;
  await db().from("activity").update({ read: true }).eq("user_id", p.id).eq("read", false);
}

export type ChallengeInput = { type: "reps" | "streak" | "kilos" | "custom"; habitId?: string; target: number; length: 7 | 30 | 90; proof: "trust" | "photo"; stakes: "none" | "coffee" | "dare"; heat: "mild" | "spicy" | "savage"; debriefAt: 1260 | 1320 | 1380 };

export async function startChallengeAction(c: ChallengeInput): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const sid = await squadOf(p.id);
  if (!sid) return { error: "Start or join a squad first." };
  const { data: members } = await db().from("squad_members").select("user_id").eq("squad_id", sid);
  if ((members?.length ?? 0) < SQUAD_MIN) return { error: `A challenge needs ${SQUAD_MIN} people. Invite ${SQUAD_MIN - (members?.length ?? 0)} more.` };
  if (![7, 30, 90].includes(c.length)) return { error: "Pick 7, 30 or 90 days." };
  if (!["reps", "streak", "kilos", "custom"].includes(c.type)) return { error: "Pick a kind of challenge." };
  const target = Math.round(Number(c.target) * 10) / 10;
  if (!(target > 0)) return { error: "Set a target above 0." };

  let habitName: string | null = null, unit: string | null = null, title = "";
  const habits = await loadHabits(p.id);
  if (c.type === "reps" || c.type === "custom") {
    const h = habits.find(x => x.id === c.habitId);
    if (!h || (h.kind !== "count" && h.kind !== "once")) return { error: "Pick one of your habits that counts something." };
    habitName = h.name; unit = h.unit;
    title = h.kind === "once" ? `${h.name} every day` : `${target.toLocaleString("en-US")} ${h.unit === "reps" ? h.name.toLowerCase() : `${h.unit} of ${h.name.toLowerCase()}`} a day`;
  } else if (c.type === "kilos") {
    const max = Math.floor((c.length / 7) * PACE_KG_PER_WEEK);
    if (target > max) return { error: `${c.length} days allows up to ${max} kg. Faster than 1 kg a week isn't safe.` };
    habitName = "Weigh-in"; unit = "kg"; title = `Lose ${target} kg`;
  } else title = `${Math.round(target)}-day streak race`;

  const start = addDays(appDay(p.tz), 1);
  const { data: chal, error } = await db().from("challenges").insert({
    squad_id: sid, type: c.type, habit_name: habitName, unit, title, target, length: c.length, start_day: start,
    proof: c.proof === "photo" ? "photo" : "trust", stakes: ["none", "coffee", "dare"].includes(c.stakes) ? c.stakes : "coffee",
    heat: ["mild", "spicy", "savage"].includes(c.heat) ? c.heat : "spicy", debrief_at: [1260, 1320, 1380].includes(c.debriefAt) ? c.debriefAt : 1320, created_by: p.id,
  }).select("id").single();
  if (error || !chal) return { error: error?.code === "23505" ? "Your squad already has a challenge running." : "Couldn't start that. Try again." };
  await db().from("squads").update({ health: 100, titles: null }).eq("id", sid);

  // Everyone gets the challenge habit if they don't have it yet.
  if (habitName && unit) {
    for (const m of members ?? []) {
      const { data: has } = await db().from("habits").select("id").eq("user_id", m.user_id).ilike("name", habitName).eq("unit", unit).maybeSingle();
      if (has) continue;
      const { count } = await db().from("habits").select("*", { count: "exact", head: true }).eq("user_id", m.user_id);
      const kind = c.type === "kilos" ? "weigh" : habits.find(x => x.id === c.habitId)?.kind ?? "count";
      await db().from("habits").insert({ user_id: m.user_id, name: habitName, unit, kind, goal: c.type === "kilos" ? 1 : kind === "once" ? 1 : target, step: kind === "count" ? Math.max(1, Math.round(target / 10)) : 1, days: c.type === "kilos" ? [0] : [0, 1, 2, 3, 4, 5, 6], area: c.type === "kilos" ? "diet" : "fitness", position: count ?? 0 });
    }
  }
  const stakes = { none: "No stakes", coffee: "Loser buys coffee", dare: "Loser does a dare" }[c.stakes] ?? "Loser buys coffee";
  await db().from("messages").insert({ thread: `squad:${sid}`, sender_kind: "coach", body: `${title} starts tomorrow. ${c.length} days. ${stakes}. ${c.heat.charAt(0).toUpperCase() + c.heat.slice(1)} debrief.` });
  await squadActivity(sid, p.id, "challenge", `started a challenge: ${title}. It starts tomorrow.`);
  for (const m of (members ?? []).filter(x => x.user_id !== p.id)) await notify(m.user_id, { title: "New challenge", body: `${p.name} started ${title}. It starts tomorrow.`, url: "/board" });
  revalidatePath("/board");
  return {};
}

export async function sendDuelAction(toUser: string, habitId: string): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  if (toUser === p.id) return { error: "Pick someone else." };
  const sid = await sameSquad(p.id, toUser);
  if (!sid) return { error: "They're not in your squad." };
  const h = (await loadHabits(p.id)).find(x => x.id === habitId);
  if (!h || h.kind !== "count") return { error: "Duels need a habit that counts, like pushups or steps." };
  const day = addDays(appDay(p.tz), 1);
  const { data: open } = await db().from("duels").select("id").eq("squad_id", sid).eq("day", day).or(`from_user.eq.${p.id},to_user.eq.${p.id}`).in("status", ["pending", "on"]);
  if (open?.length) return { error: "You already have a duel tomorrow." };
  const { data: duel } = await db().from("duels").insert({ squad_id: sid, from_user: p.id, to_user: toUser, habit_name: h.name, unit: h.unit, day }).select("id").single();
  await db().from("activity").insert({ user_id: toUser, actor: p.id, kind: "duel", body: `challenged you to a duel tomorrow: most ${h.name.toLowerCase()} by the debrief.`, ref: duel?.id });
  await notify(toUser, { title: p.name, body: `Challenged you to a duel tomorrow: most ${h.name.toLowerCase()} wins.`, url: "/activity" });
  revalidatePath("/board");
  return {};
}

export async function answerDuelAction(duelId: string, accept: boolean): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const { data: d } = await db().from("duels").select("*").eq("id", duelId).eq("to_user", p.id).eq("status", "pending").maybeSingle();
  if (!d) return { error: "That duel is already settled." };
  await db().from("duels").update({ status: accept ? "on" : "declined" }).eq("id", duelId);
  if (accept) {
    // The other person needs the habit to be able to score.
    const { data: has } = await db().from("habits").select("id").eq("user_id", p.id).ilike("name", d.habit_name).eq("unit", d.unit).maybeSingle();
    if (!has) {
      const { count } = await db().from("habits").select("*", { count: "exact", head: true }).eq("user_id", p.id);
      await db().from("habits").insert({ user_id: p.id, name: d.habit_name, unit: d.unit, kind: "count", goal: 10, step: 10, days: [0, 1, 2, 3, 4, 5, 6], area: "fitness", position: count ?? 0 });
    }
  }
  const { data: from } = await db().from("profiles").select("name").eq("id", d.from_user).single();
  await db().from("messages").insert({ thread: `squad:${d.squad_id}`, sender_kind: "coach", body: accept ? `Duel on: ${from?.name} vs ${p.name}, tomorrow. Most ${d.habit_name.toLowerCase()} by the debrief.` : `${p.name} turned down ${from?.name}'s duel. Noted for the debrief.` });
  await db().from("activity").insert({ user_id: d.from_user, actor: p.id, kind: "duel", body: accept ? "accepted your duel. Tomorrow, most wins." : "turned down your duel. The debrief will mention it." });
  await notify(d.from_user, { title: p.name, body: accept ? "Accepted your duel. Tomorrow." : "Turned down your duel.", url: "/board" });
  revalidatePath("/board");
  revalidatePath("/activity");
  return {};
}

// ---------- Settings ----------
export async function saveShareAction(share: Share): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const clean: Share = { streak: !!share.streak, workouts: !!share.workouts, sleep: !!share.sleep, focus: !!share.focus, kilos: !!share.kilos, meals: !!share.meals };
  await db().from("profiles").update({ share: clean }).eq("id", p.id);
  revalidatePath("/profile");
  return {};
}

export async function saveTimesAction(t: { morning: number; callout: number; quietFrom: number; quietTo: number }): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const ok = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
  if (!ok(t.morning, 300, 660)) return { error: "The morning plan goes out between 5 and 11 am." };
  if (!ok(t.callout, 1080, 1290)) return { error: "The evening callout goes out between 6 and 9:30 pm." };
  if (!ok(t.quietFrom, 0, 1439) || !ok(t.quietTo, 0, 1439)) return { error: "Pick quiet hours." };
  await db().from("profiles").update({ morning_at: t.morning, callout_at: t.callout, quiet_from: t.quietFrom, quiet_to: t.quietTo }).eq("id", p.id);
  revalidatePath("/profile");
  return {};
}

export async function saveBackupAction(backupMe: boolean, backupHelp: boolean): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  await db().from("profiles").update({ backup_me: !!backupMe, backup_help: !!backupHelp }).eq("id", p.id);
  revalidatePath("/profile");
  return {};
}

export async function pauseAction(days: number): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  if (!Number.isInteger(days) || days < 1 || days > 7) return { error: "Pause for 1 to 7 days." };
  const today = appDay(p.tz);
  if (p.pause_month === monthOf(today)) return { error: "You've used this month's pause. It comes back on the 1st." };
  // The pause starts tomorrow, so today still counts.
  const from = addDays(today, 1), until = addDays(today, days);
  await db().from("profiles").update({ pause_from: from, pause_until: until, pause_month: monthOf(today) }).eq("id", p.id);
  const sid = await squadOf(p.id);
  if (sid) await squadActivity(sid, p.id, "pause", `is on pause for ${days} day${days > 1 ? "s" : ""}. Their streak is frozen.`);
  revalidatePath("/profile");
  revalidatePath("/home");
  return {};
}

export async function endPauseAction(): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const today = appDay(p.tz);
  if (!p.pause_from) return {};
  // A pause that hasn't started is cancelled and doesn't use up the month. One that has started ends now, so today counts again.
  if (p.pause_from > today) await db().from("profiles").update({ pause_from: null, pause_until: null, pause_month: null }).eq("id", p.id);
  else if (p.pause_from === today) await db().from("profiles").update({ pause_from: null, pause_until: null }).eq("id", p.id);
  else await db().from("profiles").update({ pause_until: addDays(today, -1) }).eq("id", p.id);
  revalidatePath("/profile");
  revalidatePath("/home");
  return {};
}

export async function setMinimumAction(habitId: string): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const out = await applyLog(p, { habitId, add: 0, minimum: true });
  revalidatePath("/home");
  revalidatePath("/clock");
  return out.error ? { error: out.error } : {};
}

/** Raising a goal is always allowed, even for a challenge habit. Lowering one goes through the habit editor. */
export async function raiseGoalAction(habitId: string, to: number): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  const { data: h } = await db().from("habits").select("goal,kind").eq("id", habitId).eq("user_id", p.id).maybeSingle();
  if (!h) return { error: "That habit is gone." };
  if (h.kind !== "count" || !(to > Number(h.goal)) || to > Number(h.goal) * 2) return { error: "That isn't a raise Sarge can make." };
  // It starts Monday at 4 am, so today's finished habit stays finished.
  await db().from("habits").update({ ramp: { by: to - Number(h.goal), to } }).eq("id", habitId);
  revalidatePath("/clock");
  return {};
}

export async function saveAction(postId: string, on: boolean): Promise<Result> {
  const p = await me();
  if (!p) return { error: "Your sign-in ran out. Sign in again." };
  if (!(await canSee(p, postId))) return { error: "That post is gone." };
  if (on) await db().from("saves").upsert({ post_id: postId, user_id: p.id });
  else await db().from("saves").delete().eq("post_id", postId).eq("user_id", p.id);
  revalidatePath("/profile");
  return {};
}
