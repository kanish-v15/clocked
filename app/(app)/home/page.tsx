import Link from "next/link";
import { headers } from "next/headers";
import { unreadAction, type RingRow } from "@/app/feed-actions";
import HomeFeed from "@/components/HomeFeed";
import NotifCard from "@/components/NotifCard";
import Stories from "@/components/Stories";
import { Icon } from "@/components/ui";
import { DAY_NAMES, dowOf, t12 } from "@/lib/day";
import { ago, loadFeed } from "@/lib/feed";
import { isDone, scheduled, valueText } from "@/lib/logic";
import { mySquad } from "@/lib/squad";
import { db } from "@/lib/supabase";
import { currentUser } from "@/lib/supabase-server";
import { isPaused, loadDay } from "@/lib/today";

const WELCOME: Record<string, string> = {
  joined: "You're in. Your squad can see you now.",
  full: "That squad filled up before you got in. Squads stop at 5. You can start your own from the Board tab.",
  created: "Your squad is ready. Send the invite link from the Board tab.",
  none: "You're in.",
};

export default async function Home({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const { sb, user, profile } = await currentUser();
  if (!user || !profile) return null;
  const params = await searchParams;
  const [squad, day, posts, unread] = await Promise.all([mySquad(sb, user.id), loadDay(profile), loadFeed(user.id), unreadAction()]);
  const rings = squad ? (((await sb.rpc("squad_rings")).data ?? []) as RingRow[]) : [];
  const [{ data: bounty }, { data: duel }] = squad
    ? await Promise.all([
        db().from("bounties").select("*").eq("squad_id", squad.id).eq("day", day.today).maybeSingle(),
        db().from("duels").select("id,from_user,habit_name,day").eq("to_user", user.id).eq("status", "pending").order("day").limit(1).maybeSingle(),
      ])
    : [{ data: null }, { data: null }];
  const nameOf = (id: string | null) => squad?.members.find(m => m.id === id)?.name ?? "Someone";
  const due = day.habits.filter(h => scheduled(h, day.today));
  const paused = isPaused(profile, day.today);
  const now = Date.now();
  const when = Object.fromEntries(posts.map(p => [p.id, ago(p.createdAt, now)]));

  return (
    <div className="center">
      <div className="tbar">
        <span className="wm">Clocked</span>
        <span className="acts">
          <Link className="iconbtn" href="/activity" aria-label={`Activity${unread.activity ? `, ${unread.activity} new` : ""}`}><Icon name="bell" />{unread.activity > 0 && <span className="badge">{unread.activity}</span>}</Link>
          <Link className="iconbtn" href="/inbox" aria-label={`Messages${unread.threads ? `, ${unread.threads} unread` : ""}`}><Icon name="msg" />{unread.threads > 0 && <span className="badge">{unread.threads}</span>}</Link>
        </span>
      </div>
      <Stories me={{ id: user.id, name: profile.name, color: profile.color, pct: day.pct.pct }} initial={rings} />

      {params.welcome && WELCOME[params.welcome] && <div className="hcard sun"><span className="hi"><Icon name="check" size="s" /></span><div><b>{WELCOME[params.welcome]}</b></div></div>}
      {paused && <div className="hcard"><span className="hi"><Icon name="zzz" size="s" /></span><div><b>You're on pause until {fmtDay(profile.pause_until!)}</b><p>Your streak is frozen and nobody can nudge you. End it early from your profile.</p></div></div>}
      {!paused && profile.at_risk && <div className="hcard hot"><span className="hi"><Icon name="flame" size="s" /></span><div><b>Your {profile.at_risk.streak}-day streak is at risk</b><p>You missed {DAY_NAMES[dowOf(profile.at_risk.missDay)]}. Finish everything today and it survives. One comeback a week.</p><div className="row"><Link className="btn sm" href="/clock">Clock in</Link></div></div></div>}
      {!paused && profile.broken && <div className="hcard"><span className="hi"><Icon name="flame" size="s" /></span><div><b>Your {profile.broken.streak}-day streak ended</b><p>Day 1 starts now. Your best is {profile.best}.</p></div></div>}
      {duel && <div className="hcard"><span className="hi"><Icon name="swords" size="s" /></span><div><b>{nameOf(duel.from_user)} challenged you to a duel</b><p>{fmtDay(duel.day)}: most {duel.habit_name.toLowerCase()} by the debrief wins.</p><div className="row"><Link className="btn sm" href="/activity">Answer</Link></div></div></div>}
      {bounty && <div className="spost"><div className="bountycard"><span className="crownbig"><Icon name="crown" /></span><span className="lab">Today's bounty</span><h4>First to {Number(bounty.n).toLocaleString("en-US")} {bounty.habit_name.toLowerCase()} before {t12(bounty.by_min)}</h4><span className="taken">{bounty.winner ? <><Icon name="crown" size="xs" /> {bounty.winner === user.id ? "You" : nameOf(bounty.winner)} took the crown.</> : "Nobody has it yet."}</span></div></div>}
      <NotifCard name={profile.name} />

      <div className="yday">
        <div className="h"><b>Your day · {day.pct.done} of {day.pct.total}</b><Link className="btn sm" href="/clock">Clock in</Link></div>
        <div className="bar"><i style={{ width: `${day.pct.pct}%` }} /></div>
        <div className="ychips">
          {day.habits.filter(h => h.kind !== "weigh" || scheduled(h, day.today)).map(h => {
            const rest = !scheduled(h, day.today), r = day.rows.get(h.id), done = !rest && isDone(h, r);
            return <Link key={h.id} href="/clock" className={`ychip${done ? " done" : rest ? " rest" : ""}`}><b>{rest ? "Rest" : valueText(h, r)}</b><small>{h.name.toLowerCase()}</small></Link>;
          })}
        </div>
      </div>
      {!due.length && <p className="muted" style={{ padding: "6px 16px", fontSize: 13 }}>Nothing is due today. Rest days never break a streak.</p>}

      {!squad && (
        <div className="hcard"><span className="hi"><Icon name="users" size="s" /></span><div><b>Start a squad</b><p>Clocked works best with 3 to 5 friends. Start one, or join with an invite code.</p><div className="row"><Link className="btn sm" href="/board">Go to Board</Link></div></div></div>
      )}
      {posts.length ? <HomeFeed posts={posts} when={when} join={squad ? `${await siteOrigin()}/j/${squad.inviteCode}` : undefined} /> : (
        <div className="empty"><b>Your feed fills up as people clock in</b><span>Finish a habit, then post it. Your squad sees it here and gives you respect.</span><Link className="btn" href="/clock">Clock in</Link></div>
      )}
    </div>
  );
}

function fmtDay(d: string) {
  return new Date(d + "T12:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

async function siteOrigin() {
  const h = await headers();
  return process.env.NEXT_PUBLIC_SITE_URL || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
}
