import Link from "next/link";
import { headers } from "next/headers";
import type { RingRow } from "@/app/feed-actions";
import { InviteLink, LeaveSquad, MemberActions, NoSquad } from "@/components/BoardClient";
import { AutoRefresh, MemberPlay, StartChallenge, type CountHabit, type Proposal } from "@/components/BoardPlay";
import { Avatar, Icon } from "@/components/ui";
import { addDays, appDay, daysBetween, t12 } from "@/lib/day";
import { rankName } from "@/lib/logic";
import { mySquad } from "@/lib/squad";
import { db } from "@/lib/supabase";
import { currentUser } from "@/lib/supabase-server";
import { loadHabits } from "@/lib/today";

const INVITE_NOTE: Record<string, string> = {
  joined: "You joined the squad.",
  full: "That squad is full. Squads stop at 5.",
  error: "That invite didn't work. You may already be in a squad, or the link is old.",
};
const STAKES: Record<string, string> = { none: "No stakes", coffee: "Loser buys coffee", dare: "Loser does a dare" };

export default async function Board({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const { sb, user, profile } = await currentUser();
  if (!user || !profile) return null;
  const params = await searchParams;
  const squad = await mySquad(sb, user.id);
  const note = params.invite ? INVITE_NOTE[params.invite] : null;

  if (!squad) {
    return (
      <div className="center">
        <div className="tbar"><h1>Board</h1></div>
        {note && <div className="hcard hot"><span className="hi">!</span><div><b>{note}</b></div></div>}
        <NoSquad />
      </div>
    );
  }

  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_SITE_URL || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const isCaptain = squad.captainId === user.id;
  const n = squad.members.length;
  const today = appDay(profile.tz);
  const [{ data: sq }, { data: live }, { data: lastEnded }, rings, myHabits, { data: duels }, { data: bounty }, { data: people }] = await Promise.all([
    db().from("squads").select("health,owed,titles").eq("id", squad.id).single(),
    db().from("challenges").select("*").eq("squad_id", squad.id).eq("status", "on").maybeSingle(),
    db().from("challenges").select("*").eq("squad_id", squad.id).eq("status", "ended").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    sb.rpc("squad_rings").then(r => (r.data ?? []) as RingRow[]),
    loadHabits(user.id),
    db().from("duels").select("*").eq("squad_id", squad.id).gte("day", today).lte("day", addDays(today, 1)).order("day"),
    db().from("bounties").select("*").eq("squad_id", squad.id).eq("day", today).maybeSingle(),
    db().from("profiles").select("id,streak,rank,share").in("id", squad.members.map(m => m.id)),
  ]);
  const prof = new Map((people ?? []).map(p => [p.id, p]));
  const ring = new Map(rings.map(r => [r.user_id, r]));
  const nm = (id: string | null) => (id === user.id ? "You" : squad.members.find(m => m.id === id)?.name ?? "Someone");
  const counts: CountHabit[] = myHabits.filter(x => x.kind === "count" || x.kind === "once").map(x => ({ id: x.id, name: x.name, unit: x.unit, goal: x.goal, kind: x.kind }));

  // The LED board: days on target so far, plus today's live number.
  let board: { id: string; name: string; color: string; score: string; sub: string; sort: number }[] = [];
  if (live) {
    const log = (live.log ?? {}) as Record<string, Record<string, number>>;
    const todayVals = live.habit_name && live.type !== "kilos" ? new Map((((await sb.rpc("squad_counts", { p_habit: live.habit_name, p_unit: live.unit })).data ?? []) as { user_id: string; value: number }[]).map(r => [r.user_id, Number(r.value)])) : new Map<string, number>();
    board = squad.members.map(m => {
      const p = prof.get(m.id);
      if (live.type === "streak") return { id: m.id, name: m.name, color: m.color, score: String(p?.streak ?? 0), sub: "day streak", sort: p?.streak ?? 0 };
      if (live.type === "kilos") {
        const last = Object.keys(log).sort().pop();
        const kg = last ? Number(log[last][m.id] ?? 0) : 0;
        const shared = m.id === user.id || (p?.share as { kilos?: boolean } | undefined)?.kilos;
        return { id: m.id, name: m.name, color: m.color, score: shared ? kg.toFixed(1) : "··", sub: shared ? "kg down" : "kept private", sort: kg };
      }
      const hit = Object.values(log).filter(d => Number(d[m.id] ?? 0) >= Number(live.target)).length;
      if (live.start_day > today) return { id: m.id, name: m.name, color: m.color, score: "0", sub: "ready", sort: 0 };
      const v = todayVals.get(m.id) ?? 0;
      return { id: m.id, name: m.name, color: m.color, score: String(hit), sub: `today ${v.toLocaleString("en-US")} of ${Number(live.target).toLocaleString("en-US")}`, sort: hit * 1e6 + v };
    }).sort((a, b) => b.sort - a.sort);
  }
  const started = live && live.start_day <= today;
  const ended = !live && lastEnded?.ended && daysBetween(String((lastEnded.ended as { day: string }).day), today) <= 7 ? (lastEnded.ended as { title: string; winner: string; loser: string; stakes: string; standings: { id: string; name: string; n: number }[]; proposals: Proposal[] }) : null;
  const dueledIds = new Set((duels ?? []).filter(d => d.status === "pending" || d.status === "on").flatMap(d => (d.from_user === user.id ? [d.to_user] : d.to_user === user.id ? [d.from_user] : [])));
  const titles = sq?.titles as { day: string; mvp: string | null; slack: string | null } | null;
  const owed = ((sq?.owed ?? []) as { day: string; what: string }[]).slice(-3);

  return (
    <div className="center">
      <AutoRefresh />
      <div className="tbar"><h1>Board</h1><Link className="iconbtn" href={`/chat/squad:${squad.id}`} aria-label="Squad chat"><Icon name="comment" /></Link></div>
      {note && <div className={`hcard${params.invite === "joined" ? " sun" : " hot"}`}><span className="hi">{params.invite === "joined" ? "✓" : "!"}</span><div><b>{note}</b></div></div>}
      <div className="sqhead">
        <span className="lab">Your squad</span>
        <h2>{squad.name}</h2>
        <div className="faces">{squad.members.map(m => <Avatar key={m.id} name={m.name} color={m.color} />)}<small>{n} of 5{isCaptain ? " · you're the captain" : ""}</small></div>
      </div>

      <div className="healthcard">
        <div className="row"><span>SQUAD HEALTH</span><b>{sq?.health ?? 100}</b></div>
        <div className="track"><i style={{ width: `${sq?.health ?? 100}%` }} /></div>
        <p>-10 for every miss at the debrief. +15 when everyone clocks in. At zero the squad pays the stakes and it refills.</p>
        {owed.length > 0 && <p>Owed: {owed.map(o => o.what).join(", ")}.</p>}
      </div>

      {live ? (
        <div className="board">
          <div className="bh"><span>{started ? `DAY ${daysBetween(live.start_day, today) + 1} OF ${live.length}` : "STARTS TOMORROW"}</span><span>DEBRIEF {t12(live.debrief_at).toUpperCase()}</span></div>
          <h3>{live.title}</h3>
          {board.map((r, i) => (
            <Link key={r.id} href={r.id === user.id ? "/profile" : `/u/${r.id}`} className={`br${r.id === user.id ? " me" : ""}`}>
              <span className="r">{i + 1}</span><Avatar name={r.name} color={r.color} />
              <span className="nm">{nm(r.id)}<small>{r.sub.toUpperCase()}</small></span>
              <span className="sc">{r.score}</span>
            </Link>
          ))}
          <div className="rules"><span>{STAKES[live.stakes]}</span><span>{live.heat}</span><span>{live.proof === "photo" ? "photo proof" : "trust"}</span>{live.type === "reps" && <span>score = days on target</span>}</div>
        </div>
      ) : ended ? (
        <>
          <div className="endhero" style={{ marginTop: 12 }}>
            <span className="lab" style={{ color: "#0d0f1a" }}>Challenge over</span>
            <h3>{nm(ended.winner)} won</h3>
            <p>{ended.title}. {ended.stakes !== "none" ? `${nm(ended.loser)} ${ended.stakes === "coffee" ? "buys the coffee" : "does the dare"}.` : ""}</p>
          </div>
          <div className="bsec">
            <div className="h"><b>Sarge suggests next</b></div>
            {ended.proposals.map((p, i) => <div key={i} className="proposal"><span><b>{p.title}</b><small>{p.why}</small></span><StartChallenge habits={counts} members={n} proposal={p} label="Start" /></div>)}
            <StartChallenge habits={counts} members={n} label="Something else" />
          </div>
        </>
      ) : (
        <div className="bsec">
          <div className="h"><b>No challenge running</b></div>
          <p className="muted" style={{ fontSize: 13.5 }}>Pick a habit, a target and the stakes. It starts tomorrow and the debrief scores it every night.</p>
          <StartChallenge habits={counts} members={n} />
        </div>
      )}

      {titles && titles.day >= addDays(today, -1) && (titles.mvp || titles.slack) && (
        <div className="bsec"><div className="h"><b>Last debrief</b></div><p style={{ fontSize: 13.5 }}>{titles.mvp ? <>MVP: <b>{nm(titles.mvp)}</b>. </> : null}{titles.slack ? <>Slacker: <b>{nm(titles.slack)}</b>.</> : null}</p></div>
      )}

      {bounty && (
        <div className="spost" style={{ marginTop: 12 }}><div className="bountycard"><span className="crownbig"><Icon name="crown" /></span><span className="lab">Today&apos;s bounty</span><h4>First to {Number(bounty.n).toLocaleString("en-US")} {bounty.habit_name.toLowerCase()} before {t12(bounty.by_min)}</h4><span className="taken">{bounty.winner ? <>{nm(bounty.winner)} took the crown.</> : "Nobody has it yet."}</span></div></div>
      )}

      {(duels ?? []).length > 0 && (
        <div className="bsec">
          <div className="h"><b>Duels</b></div>
          {(duels ?? []).map(d => (
            <div key={d.id} className="duelrow">
              <span className="pair">{[d.from_user, d.to_user].map((uid: string) => { const m = squad.members.find(x => x.id === uid); return <Avatar key={uid} name={m?.name ?? "?"} color={m?.color ?? "#9fb3ff"} />; })}</span>
              <span><b>{nm(d.from_user)} vs {nm(d.to_user)}</b><small>{d.day === today ? "Today" : "Tomorrow"} · most {d.habit_name.toLowerCase()}</small></span>
              <span className="muted" style={{ fontSize: 12.5 }}>{d.status === "pending" ? (d.to_user === user.id ? <Link className="btn sm" href="/activity">Answer</Link> : "Waiting") : d.status === "on" ? "On" : d.status === "declined" ? "Ducked" : d.result?.win ? `${nm(d.result.win)} won` : "Tie"}</span>
            </div>
          ))}
        </div>
      )}

      <div className="bsec">
        <div className="h"><b>Members</b><span className="muted" style={{ fontSize: 12.5 }}>{n} of 5</span></div>
        {squad.members.map(m => {
          const r = ring.get(m.id);
          const p = prof.get(m.id);
          return (
            <div key={m.id} className="member">
              <Link href={m.id === user.id ? "/profile" : `/u/${m.id}`}><Avatar name={m.name} color={m.color} /></Link>
              <span><b>{m.id === user.id ? `${m.name} (you)` : m.name}{squad.captainId === m.id && <span className="capt">Captain</span>}</b><small>{r?.paused ? "On pause" : `${r?.pct ?? 0}% today`} · {rankName(p?.rank ?? 0)}{r?.streak ? ` · ${r.streak}-day streak` : ""}</small></span>
              {m.id !== user.id ? (
                <span style={{ display: "flex", alignItems: "center", gap: 2 }}>
                  <MemberPlay myId={user.id} member={{ id: m.id, name: m.name, pct: r?.pct ?? 0, paused: !!r?.paused }} habits={counts} dueled={dueledIds.has(m.id)} />
                  <MemberActions memberId={m.id} memberName={m.name} isCaptain={isCaptain} />
                </span>
              ) : <span />}
            </div>
          );
        })}
      </div>

      <div className="bsec">
        <div className="h"><b>Invite friends</b><span className="muted" style={{ fontSize: 12.5 }}>{5 - n} {5 - n === 1 ? "spot" : "spots"} left</span></div>
        <InviteLink url={`${origin}/j/${squad.inviteCode}`} full={n >= 5} />
        <p className="muted" style={{ fontSize: 12.5 }}>On iPhone, friends can also type the code <b style={{ fontFamily: "var(--mono)" }}>{squad.inviteCode}</b> when they set up.</p>
      </div>
      <LeaveSquad squadName={squad.name} />
    </div>
  );
}
