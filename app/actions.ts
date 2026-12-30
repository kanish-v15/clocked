"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COLORS, HANDLE_RULE, RESERVED_HANDLES, STARTERS, type HabitDraft } from "@/lib/habits";
import { INVITE_CODE, INVITE_COOKIE } from "@/lib/invite";
import { db } from "@/lib/supabase";
import { currentUser } from "@/lib/supabase-server";

type Result = { ok?: true; error?: string };

const AREAS = ["fitness", "sleep", "diet", "work", "mind"];
const KINDS = ["count", "once", "sleep", "meal", "weigh"];

// ---------- Sign-in ----------

export async function whereNext(): Promise<"age" | "setup" | "home" | "signin"> {
  const { user, profile } = await currentUser();
  if (!user) return "signin";
  if (profile?.setup_done) return "home";
  return profile?.adult_at ? "setup" : "age";
}

export async function confirmAdult(): Promise<Result> {
  const { sb, user } = await currentUser();
  if (!user) return { error: "Your sign-in ran out. Start again." };
  const { error } = await sb.from("profiles").update({ adult_at: new Date().toISOString() }).eq("id", user.id);
  if (error) return { error: "Couldn't save that. Try again." };
  redirect("/setup");
}

// Under 18: the account and email are deleted straight away, as the screen promises.
export async function declineUnder18(): Promise<Result> {
  const { sb, user } = await currentUser();
  if (!user) return { ok: true };
  await sb.auth.signOut();
  await db().auth.admin.deleteUser(user.id);
  return { ok: true };
}

// ---------- Setup ----------

export async function checkHandle(raw: string): Promise<{ ok: boolean; reason?: string }> {
  const handle = raw.trim().toLowerCase();
  if (!HANDLE_RULE.test(handle)) return { ok: false, reason: "Use 3 to 20 lowercase letters, numbers, dots or underscores." };
  if (RESERVED_HANDLES.includes(handle)) return { ok: false, reason: `@${handle} is taken. Try another.` };
  const { sb } = await currentUser();
  const { data, error } = await sb.rpc("handle_taken", { p_handle: handle });
  if (error) return { ok: false, reason: "Couldn't check that name right now. Try again." };
  return data ? { ok: false, reason: `@${handle} is taken. Try another.` } : { ok: true };
}

export type SetupInput = {
  name: string;
  handle: string;
  color: string;
  oath: string;
  picks: string[];
  extra: HabitDraft[];
  tone: "gentle" | "brutal" | null;
  backupMe: boolean | null;
  backupHelp: boolean | null;
  squadName: string;
  inviteCode?: string;
  tz?: string;
};

/** The phone's time zone, if it's a real one. The day ends at 4 am in it. */
function cleanTz(tz: string | undefined): string {
  try { if (tz) { new Intl.DateTimeFormat("en", { timeZone: tz }); return tz; } } catch { /* not a real zone */ }
  return "Asia/Kolkata";
}

function cleanHabit(h: HabitDraft): HabitDraft | null {
  const name = String(h.name ?? "").trim().slice(0, 40);
  const goal = Number(h.goal), step = Number(h.step);
  const days = Array.isArray(h.days) && h.days.length ? [...new Set(h.days.map(Number))].filter(d => d >= 0 && d <= 6) : [0, 1, 2, 3, 4, 5, 6];
  if (!name || !AREAS.includes(h.area) || !KINDS.includes(h.kind)) return null;
  if (!(goal > 0 && goal <= 100000) || !(step > 0 && step <= 100000) || !days.length) return null;
  const ramp = h.ramp && Number(h.ramp.by) > 0 && Number(h.ramp.to) > 0 ? { by: Number(h.ramp.by), to: Number(h.ramp.to) } : null;
  return { id: String(h.id).slice(0, 20), name, area: h.area, unit: String(h.unit).slice(0, 20), goal, step, kind: h.kind, days, ramp };
}

export async function finishSetup(input: SetupInput): Promise<Result & { squad?: "joined" | "full" | "created" | "none" }> {
  const { sb, user, profile } = await currentUser();
  if (!user) return { error: "Your sign-in ran out. Start again." };
  if (!profile?.adult_at) return { error: "Confirm you're 18 or older first." };

  const name = input.name.trim().slice(0, 40);
  const handle = input.handle.trim().toLowerCase();
  const oath = input.oath.trim().slice(0, 80);
  if (!name) return { error: "Add your name." };
  const handleCheck = await checkHandle(handle);
  if (!handleCheck.ok) return { error: handleCheck.reason };
  if (!oath) return { error: "Write your oath." };
  if (input.tone !== "gentle" && input.tone !== "brutal") return { error: "Pick how Sarge talks to you." };
  if (typeof input.backupMe !== "boolean" || typeof input.backupHelp !== "boolean") return { error: "Answer both backup questions." };

  const fromPicks = STARTERS.filter(s => input.picks.includes(s.id)).map(s => cleanHabit(s));
  const fromPlan = (input.extra ?? []).slice(0, 6).map(cleanHabit);
  const byId = new Map<string, HabitDraft>();
  [...fromPicks, ...fromPlan].forEach(h => { if (h) byId.set(h.id, h); });
  const habits = [...byId.values()];
  if (!habits.length) return { error: "Pick at least one habit." };

  const { error: pErr } = await sb.from("profiles").update({
    name, handle, oath, tone: input.tone,
    color: COLORS.includes(input.color) ? input.color : COLORS[0],
    backup_me: input.backupMe, backup_help: input.backupHelp, tz: cleanTz(input.tz),
  }).eq("id", user.id);
  if (pErr) return { error: pErr.code === "23505" ? `@${handle} was just taken. Try another.` : "Couldn't save your profile. Try again." };

  // Setup can be finished twice (a refresh mid-way), so earlier habits are replaced, not doubled.
  await sb.from("habits").delete().eq("user_id", user.id);
  const { error: hErr } = await sb.from("habits").insert(habits.map((h, i) => ({
    user_id: user.id, name: h.name, area: h.area, unit: h.unit, kind: h.kind, goal: h.goal, step: h.step, days: h.days, ramp: h.ramp ?? null, position: i,
  })));
  if (hErr) return { error: "Couldn't save your habits. Try again." };

  const store = await cookies();
  const typed = (input.inviteCode ?? "").trim().toLowerCase();
  const invite = store.get(INVITE_COOKIE)?.value || (INVITE_CODE.test(typed) ? typed : undefined);
  let squad: "joined" | "full" | "created" | "none" = "none";
  const { data: already } = await sb.from("squad_members").select("squad_id").eq("user_id", user.id).maybeSingle();
  if (already) squad = "joined";
  else if (invite) {
    const { error } = await sb.rpc("join_squad", { p_code: invite });
    squad = error ? (error.message.includes("squad_full") ? "full" : "none") : "joined";
  } else if (input.squadName.trim()) {
    const { error } = await sb.rpc("create_squad", { p_name: input.squadName.trim().slice(0, 40) });
    squad = error ? "none" : "created";
  }
  store.delete(INVITE_COOKIE);

  const { error: dErr } = await sb.from("profiles").update({ setup_done: true }).eq("id", user.id);
  if (dErr) return { error: "Couldn't finish setup. Try again." };
  redirect(`/home?welcome=${squad}`);
}

// ---------- Squads ----------

function squadError(message: string): string {
  if (message.includes("squad_full")) return "That squad is full. Squads stop at 5.";
  return message.replace(/^.*?:\s*/, "") || "Something went wrong. Try again.";
}

export async function createSquadAction(nameRaw: string): Promise<Result> {
  const { sb, user } = await currentUser();
  if (!user) return { error: "Sign in first." };
  const { error } = await sb.rpc("create_squad", { p_name: nameRaw.trim().slice(0, 40) });
  if (error) return { error: squadError(error.message) };
  revalidatePath("/board");
  revalidatePath("/home");
  return { ok: true };
}

export async function joinByCodeAction(codeRaw: string): Promise<Result> {
  const code = codeRaw.trim().toLowerCase();
  if (!INVITE_CODE.test(code)) return { error: "That code doesn't look right. It's the letters and numbers at the end of the invite link." };
  const { sb, user } = await currentUser();
  if (!user) return { error: "Sign in first." };
  const { error } = await sb.rpc("join_squad", { p_code: code });
  if (error) return { error: squadError(error.message) };
  revalidatePath("/board");
  revalidatePath("/home");
  return { ok: true };
}

export async function leaveSquadAction(): Promise<Result> {
  const { sb, user } = await currentUser();
  if (!user) return { error: "Sign in first." };
  const { error } = await sb.rpc("leave_squad");
  if (error) return { error: squadError(error.message) };
  revalidatePath("/board");
  revalidatePath("/home");
  return { ok: true };
}

export async function removeMemberAction(memberId: string): Promise<Result> {
  const { sb, user } = await currentUser();
  if (!user) return { error: "Sign in first." };
  const { error } = await sb.rpc("remove_member", { p_user: memberId });
  if (error) return { error: squadError(error.message) };
  revalidatePath("/board");
  return { ok: true };
}

// ---------- Profile ----------

export async function setToneAction(tone: "gentle" | "brutal"): Promise<Result> {
  const { sb, user } = await currentUser();
  if (!user) return { error: "Sign in first." };
  if (tone !== "gentle" && tone !== "brutal") return { error: "Unknown tone." };
  const { error } = await sb.from("profiles").update({ tone }).eq("id", user.id);
  if (error) return { error: "Couldn't change it. Try again." };
  revalidatePath("/profile");
  return { ok: true };
}

export async function signOutAction(): Promise<void> {
  const { sb } = await currentUser();
  await sb.auth.signOut();
  redirect("/");
}

export async function deleteAccountAction(confirm: string): Promise<Result> {
  if (confirm.trim().toUpperCase() !== "DELETE") return { error: "Type DELETE to confirm." };
  const { sb, user } = await currentUser();
  if (!user) return { error: "Sign in first." };
  // Leaving first hands the captain's role to the longest-standing member, so the squad survives.
  await sb.rpc("leave_squad");
  // Photos live in storage, outside the database, so they're removed by hand.
  const { data: files } = await db().storage.from("proof").list(user.id, { limit: 1000 });
  if (files?.length) await db().storage.from("proof").remove(files.map(f => `${user.id}/${f.name}`));
  await sb.auth.signOut();
  const { error } = await db().auth.admin.deleteUser(user.id);
  if (error) return { error: "Couldn't delete the account. Try again." };
  redirect("/?deleted=1");
}
