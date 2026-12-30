import Link from "next/link";
import CardMedia from "./CardMedia";
import { Avatar, Icon } from "./ui";
import type { FeedPost } from "@/lib/feed";
import type { HeatCell } from "@/lib/history";
import { RANKS, rankName } from "@/lib/logic";

type P = { name: string; color: string; handle: string | null; oath: string; rank: number; rank_days: number; streak: number | null; best: number; clocked_days: number; comebacks: number; respect: number; duels_won: number };

export default function ProfileTop({ p, pct, posts, heat, squadName, paused, self, actions, saved, tab = "posts" }: { p: P; pct: number; posts: FeedPost[]; heat: HeatCell[]; squadName: string | null; paused: boolean; self: boolean; actions?: React.ReactNode; saved?: FeedPost[]; tab?: "posts" | "saved" }) {
  const grid = (tab === "saved" ? saved ?? [] : posts).filter(x => x.card);
  const next = p.rank < 3 ? RANKS[p.rank + 1] : null;
  const from = RANKS[p.rank][1];
  const toGo = next ? Math.max(0, next[1] - p.rank_days) : 0;
  const prog = next ? Math.min(100, ((p.rank_days - from) / (next[1] - from)) * 100) : 100;
  const rankIcon = (["rank0", "rank1", "rank2", "rank3"] as const)[Math.max(0, Math.min(3, p.rank))];
  return (
    <>
      <div className="prof">
        <span className={`ring${paused ? " paused" : pct >= 100 ? " full" : ""}`} style={{ ["--p" as string]: pct }}><Avatar name={p.name} color={p.color} /></span>
        <div className="pstats">
          <div><b>{posts.filter(x => x.kind !== "debrief").length}</b><small>posts</small></div>
          <div><b>{p.respect}</b><small>respect</small></div>
          <div><b>{p.streak ?? "··"}</b><small>day streak</small></div>
        </div>
      </div>
      <div className="pbio">
        <span className="nm">{p.name} <span className="patch"><Icon name={rankIcon} size="xs" />{rankName(p.rank).toUpperCase()}</span>{paused && <span className="capt">On pause</span>}</span>
        {p.oath && <q>{p.oath}</q>}
        <span className="muted" style={{ fontSize: 13 }}>{squadName ? `In ${squadName}` : "Not in a squad yet"}{p.handle ? ` · @${p.handle}` : ""}</span>
      </div>
      {next ? (
        <div className="nextrank"><div className="row"><span>{next[0]}</span><span>{toGo} clocked day{toGo === 1 ? "" : "s"} to go</span></div><div className="track"><i style={{ width: `${Math.max(3, prog)}%` }} /></div></div>
      ) : <div className="nextrank"><div className="row"><span>Top rank</span><span>{p.clocked_days} clocked days</span></div></div>}
      {actions}
      <div className="legend" style={{ paddingTop: 12 }}>
        <span>Best streak <b style={{ color: "var(--ink)" }}>{p.best}</b></span>
        <span>Clocked days <b style={{ color: "var(--ink)" }}>{p.clocked_days}</b></span>
        <span>Comebacks <b style={{ color: "var(--ink)" }}>{p.comebacks}</b></span>
        <span>Duels won <b style={{ color: "var(--ink)" }}>{p.duels_won}</b></span>
      </div>
      <div className="heatwrap">
        <span className="lab">Last 13 weeks</span>
        <div className="heatgrid" role="img" aria-label="Days clocked over the last 13 weeks">{heat.map(c => <i key={c.day} className={c.cls} title={`${c.day}: ${c.label}`} />)}</div>
        <div className="legend" style={{ padding: 0 }}><span>Less</span><span className="hcell" style={{ background: "var(--line)" }} /><span className="hcell" style={{ background: "color-mix(in srgb, var(--accent) 30%, transparent)" }} /><span className="hcell s" /><span>All clocked</span><span className="hcell" style={{ background: "var(--sun)" }} /><span>Comeback</span></div>
      </div>
      {self && saved ? (
        <div className="ptabs" role="tablist" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <Link href="/profile" replace scroll={false} aria-pressed={tab === "posts"} aria-label="Your posts" className="ptab"><Icon name="grid" /></Link>
          <Link href="/profile?tab=saved" replace scroll={false} aria-pressed={tab === "saved"} aria-label="Saved posts" className="ptab"><Icon name="save" /></Link>
        </div>
      ) : <div className="ptabs" style={{ gridTemplateColumns: "1fr" }}><span className="ptab" aria-pressed="true" aria-label="Posts"><Icon name="grid" /></span></div>}
      {grid.length ? (
        <div className="pgrid">{grid.map(x => (
          <Link key={x.id} href={`/p/${x.id}`} aria-label={`${x.card!.label} post`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {x.photoUrl ? <img src={x.photoUrl} alt="" /> : <CardMedia card={x.card!} mini />}
          </Link>
        ))}</div>
      ) : tab === "saved" ? <div className="empty"><b>Nothing saved yet</b><span>Tap the bookmark on any post to keep it here.</span></div>
        : <div className="empty"><b>No posts yet</b><span>{self ? "Finish a habit on Clock in, then tap Post it." : "Their posts show up here."}</span></div>}
    </>
  );
}
