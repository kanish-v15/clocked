import Link from "next/link";
import NotifCard from "@/components/NotifCard";
import { AccountActions, ToneChoice } from "@/components/ProfileClient";
import ProfileTop from "@/components/ProfileTop";
import { BackupForm, MemoryList, PauseForm, ShareForm, ThemeChoice, TimesForm } from "@/components/Settings";
import { appDay, DAY_SHORT, monthOf } from "@/lib/day";
import { loadFeed, savedIds } from "@/lib/feed";
import { DAY_LETTERS, habitSummary, type Kind } from "@/lib/habits";
import { heatmap, history } from "@/lib/history";
import { mySquad } from "@/lib/squad";
import { db } from "@/lib/supabase";
import { currentUser } from "@/lib/supabase-server";
import { isPaused, loadDay } from "@/lib/today";

export default async function Profile({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tab = (await searchParams).tab === "saved" ? "saved" : "posts";
  const { sb, user, profile } = await currentUser();
  if (!user || !profile) return null;
  const day = await loadDay(profile);
  const [squad, posts, heat, hist, { data: memory }] = await Promise.all([
    mySquad(sb, user.id),
    loadFeed(user.id, { userId: user.id, limit: 60 }),
    heatmap(user.id, day.today, joinedDay(profile.created_at, profile.tz)),
    history(user.id, day.habits, day.today, joinedDay(profile.created_at, profile.tz)),
    db().from("sarge_memory").select("id,body").eq("user_id", user.id).order("created_at", { ascending: false }),
  ]);
  const paused = isPaused(profile, day.today);
  const saved = tab === "saved" ? await loadFeed(user.id, { ids: await savedIds(user.id), limit: 60 }) : [];
  const fixable = new Set(hist.days.slice(-3));
  return (
    <div className="center">
      <div className="tbar"><h1>{profile.handle ?? profile.name}</h1></div>
      <ProfileTop p={profile} pct={day.pct.pct} posts={posts} heat={heat} squadName={squad?.name ?? null} paused={paused} self saved={saved} tab={tab} />

      <div className="group-h">This week</div>
      <div className="hist-scroll">
        <table className="hist">
          <thead><tr><th>Habit</th>{hist.days.map((d, i) => <th key={d} className={i === 6 ? "now" : ""}>{DAY_SHORT[(new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7]}</th>)}</tr></thead>
          <tbody>{hist.rows.map(r => <tr key={r.habit}><td>{r.habit}</td>{r.cells.map(c => <td key={c.day}>{fixable.has(c.day) && !c.cls.startsWith("r") ? <Link className={`hcell ${c.cls}`} href={c.day === day.today ? "/clock" : `/clock?day=${c.day}`} aria-label={`Fix ${r.habit} on ${c.day}`}>{c.text}</Link> : <span className={`hcell ${c.cls}`}>{c.text}</span>}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <div className="legend"><span className="hcell s">✓</span>done<span className="hcell p">50%</span>part<span className="hcell m">✕</span>missed<span className="hcell ed">✓</span>edited · Tap the last 3 days to fix them</div>

      <div className="group-h">Notifications</div>
      <NotifCard name={profile.name} />
      <div className="group" style={{ marginTop: 8 }}><TimesForm morning={profile.morning_at} callout={profile.callout_at} quietFrom={profile.quiet_from} quietTo={profile.quiet_to} /></div>

      <div className="group-h">Your coach</div>
      <div className="group"><ToneChoice tone={profile.tone} /></div>
      <div className="group-h">What Sarge remembers</div>
      <div className="group"><MemoryList items={memory ?? []} /></div>

      <div className="group-h">What your squad sees</div>
      <div className="group"><ShareForm share={profile.share} /><p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>Your squad always sees your ring and what you post. Your weight never leaves your phone&apos;s screen.</p></div>

      <div className="group-h">Backup</div>
      <div className="group"><BackupForm me={profile.backup_me} help={profile.backup_help} /></div>

      <div className="group-h">Pause</div>
      <div className="group"><PauseForm pausedFrom={profile.pause_from} pausedUntil={profile.pause_until} usedThisMonth={profile.pause_month === monthOf(day.today) && !profile.pause_until} /></div>

      <div className="group-h">Appearance</div>
      <div className="group"><ThemeChoice /></div>

      <div className="group-h">Your habits</div>
      <div className="group"><div className="list">
        {day.habits.map(h => (
          <Link key={h.id} href="/clock" className="lrow"><span><b>{h.name}{h.locked ? " · in the challenge" : ""}</b><small>{habitSummary({ kind: h.kind as Kind, unit: h.unit, goal: h.goal })} · {DAY_LETTERS.map((l, i) => (h.days.includes(i) ? l : "·")).join(" ")}</small></span></Link>
        ))}
      </div><p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>To edit a habit, hold its tile on Clock in.</p></div>

      <div className="group-h">Account</div>
      <div className="group" style={{ marginBottom: 24 }}><AccountActions email={user.email ?? ""} /></div>
    </div>
  );
}

const joinedDay = (createdAt: string, tz: string) => appDay(tz, new Date(createdAt));
