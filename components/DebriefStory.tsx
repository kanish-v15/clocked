"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar, Icon } from "./ui";

export type DebriefData = {
  day: string; heat: string; health: number; delta: number; paid: string | null; mvp: string | null; slack: string | null;
  headline: string; mvpLine: string | null; slackLine: string | null; lines: Record<string, string>; written_by?: string;
  duels: { a: string; b: string; va?: number; vb?: number; win?: string | null; ducked?: string }[];
  chal: { title: string; n: number; length: number } | null;
  rows: { id: string; name: string; color: string; pct: number; val: number | null; off: boolean }[];
};

export default function DebriefStory({ squad, d, myId }: { squad: string; d: DebriefData; myId: string }) {
  const router = useRouter();
  const [i, setI] = useState(0);
  const who = (id: string | null | undefined) => d.rows.find(r => r.id === id);
  const nm = (id: string | null | undefined) => (id === myId ? "You" : who(id)?.name ?? "Someone");
  const slides: React.ReactNode[] = [
    <>
      <span className="s-sub">{squad} · {new Date(d.day + "T12:00:00Z").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" })}</span>
      <span className="s-big">The debrief</span>
      <span className="s-big"><em>{d.headline}</em></span>
      {d.chal && <span className="s-sub">{d.chal.title} · Day {d.chal.n} of {d.chal.length}</span>}
      <span className="heat">{d.heat}</span>
    </>,
    <>
      <span className="s-big">Squad health</span>
      <div className="hbar">
        <div className="row"><span>HEALTH</span><span className={d.delta < 0 ? "neg" : "pos"}>{d.delta > 0 ? "+" : ""}{d.delta}</span></div>
        <div className="track"><i style={{ width: `${d.health}%` }} /></div>
        <div className="row"><span>{d.health} / 100</span><span>{d.delta > 0 ? "Everyone clocked in" : `${Math.abs(d.delta) / 10} missed`}</span></div>
      </div>
      {d.paid && <span className="s-sub">Health hit zero. The squad owes {d.paid}. It's back to 100.</span>}
    </>,
    d.mvp ? (
      <>
        <span className="s-big"><em>MVP</em></span>
        <div className="dcard"><Avatar name={who(d.mvp)?.name ?? "?"} color={who(d.mvp)?.color ?? "#9fb3ff"} /><div><span className="lab"><Icon name="crown" size="xs" /> {nm(d.mvp)}</span><p>{d.mvpLine}</p></div></div>
      </>
    ) : <><span className="s-big">No MVP tonight</span><span className="s-sub">Nobody finished everything. Tomorrow&apos;s open.</span></>,
    d.slack ? (
      <>
        <span className="s-big">Slacker</span>
        <div className="dcard slack"><Avatar name={who(d.slack)?.name ?? "?"} color={who(d.slack)?.color ?? "#9fb3ff"} /><div><span className="lab">{nm(d.slack)}</span><p>{d.slackLine}</p></div></div>
        <span className="s-sub">Only someone who was nudged and still didn&apos;t do it can get this.</span>
      </>
    ) : <><span className="s-big">No slacker tonight</span><span className="s-sub">Nobody ignored a nudge.</span></>,
    ...(d.duels.length ? [
      <>
        <span className="s-big">Duels</span>
        {d.duels.map((x, k) => <div key={k} className="dcard"><Icon name="swords" /><div><p>{x.ducked ? <><b>{nm(x.ducked)}</b> ducked {nm(x.ducked === x.a ? x.b : x.a)}&apos;s duel.</> : x.win ? <><b>{nm(x.win)}</b> won, {Math.max(x.va ?? 0, x.vb ?? 0)} to {Math.min(x.va ?? 0, x.vb ?? 0)}.</> : <>Dead even, {x.va} each.</>}</p></div></div>)}
      </>,
    ] : []),
    <>
      <span className="s-big">Everyone</span>
      {d.rows.map(r => <div key={r.id} className="dcard"><Avatar name={r.name} color={r.color} /><div><span className="lab">{nm(r.id)} · {r.off ? "paused" : `${r.pct}%`}</span><p>{d.lines[r.id]}</p></div></div>)}
      {d.written_by === "fixed" && <span className="s-sub" style={{ fontSize: 12 }}>Sarge was offline, so tonight&apos;s lines are the standard ones.</span>}
    </>,
  ];
  const close = () => router.push("/home");
  const next = () => (i + 1 >= slides.length ? close() : setI(i + 1));
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); if (e.key === "ArrowRight") next(); if (e.key === "ArrowLeft") setI(x => Math.max(0, x - 1)); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  return (
    <div className="story" role="dialog" aria-modal="true" aria-label="The debrief">
      <div className="storybox" style={{ background: "radial-gradient(120% 80% at 80% 0%, #23283d, #0d0f1a 60%)" }}>
        <div className="segs" aria-hidden="true">{slides.map((_, k) => <i key={k} className={k <= i ? "f" : ""}><b /></i>)}</div>
        <div className="shead"><span className="stripes" style={{ width: 32, height: 32, borderRadius: "50%" }}><Icon name="sarge" size="s" /></span><span className="who"><b>{squad}</b><span>The debrief</span></span><button type="button" className="iconbtn" aria-label="Close" onClick={close}><Icon name="close" /></button></div>
        <div className="sbody" key={i}>{slides[i]}</div>
        <div className="tapzones"><button type="button" aria-label="Previous" onClick={() => setI(x => Math.max(0, x - 1))} /><button type="button" aria-label="Next" onClick={next} /></div>
        <div className="sfoot"><span className="s-sub" style={{ flex: 1, textAlign: "center", fontSize: 12.5 }}>{i + 1} of {slides.length} · tap to continue</span></div>
      </div>
    </div>
  );
}
