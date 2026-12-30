"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { dayChipsAction, ringsAction, storyAction, type DayChip, type RingRow, type StorySlide } from "@/app/feed-actions";
import { respectAction, sendMessageAction } from "@/app/play-actions";
import { dmThread } from "@/lib/threads";
import CardMedia from "./CardMedia";
import { Avatar, Icon } from "./ui";

const POLL_MS = 20_000;
const SLIDE_MS = 5_000;

// The rings row. It refreshes every 20 seconds while the page is open, so you see friends fill up live.
export default function Stories({ me, initial }: { me: { id: string; name: string; color: string; pct: number }; initial: RingRow[] }) {
  const [rings, setRings] = useState(initial);
  const [open, setOpen] = useState<RingRow | null>(null);
  const [seen, setSeen] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    const pull = async () => { if (document.hidden) return; const r = await ringsAction().catch(() => null); if (alive && r) setRings(r); };
    const t = setInterval(pull, POLL_MS);
    document.addEventListener("visibilitychange", pull);
    return () => { alive = false; clearInterval(t); document.removeEventListener("visibilitychange", pull); };
  }, []);

  const mine = rings.find(r => r.user_id === me.id);
  const others = rings.filter(r => r.user_id !== me.id).sort((a, b) => Number(seen.has(a.user_id)) - Number(seen.has(b.user_id)));
  const myPct = mine?.pct ?? me.pct;
  // After 8 pm, someone with nothing logged and no pause shows as AWOL.
  const [late, setLate] = useState(false);
  useEffect(() => { const t = () => setLate(new Date().getHours() >= 20 || new Date().getHours() < 4); t(); const id = setInterval(t, 60_000); return () => clearInterval(id); }, []);

  return (
    <>
      <div className="stories" role="list" aria-label="Today's rings">
        <button type="button" className="st" role="listitem" onClick={() => setOpen(mine ?? { user_id: me.id, name: me.name, handle: null, color: me.color, pct: myPct, paused: false, streak: null, rank: 0 })} aria-label={`Your day, ${myPct}% done`}>
          <span className="ringwrap">
            <span className={`ring${myPct >= 100 ? " full" : ""}`} style={{ ["--p" as string]: myPct }}><Avatar name={me.name} color={me.color} /></span>
            <Link href="/clock" className="addb" aria-label="Clock in" onClick={e => e.stopPropagation()}><Icon name="plus" /></Link>
          </span>
          <span className="nm">Your day</span>
        </button>
        {others.map(r => (
          <button type="button" key={r.user_id} className="st" role="listitem" onClick={() => { setOpen(r); setSeen(s => new Set(s).add(r.user_id)); }} aria-label={`${r.name}, ${r.paused ? "on pause" : late && r.pct === 0 ? "AWOL, nothing logged" : `${r.pct}% done`}`}>
            <span className="ringwrap">
              <span className={`ring${r.paused ? " paused" : r.pct >= 100 ? " full" : late && r.pct === 0 ? " awol" : seen.has(r.user_id) ? " seen" : ""}`} style={{ ["--p" as string]: r.pct }}><Avatar name={r.name} color={r.color} /></span>
              <span className="pct">{r.paused ? "PAUSE" : `${r.pct}%`}</span>
            </span>
            <span className={`nm${late && r.pct === 0 && !r.paused ? " awol" : ""}`}>{late && r.pct === 0 && !r.paused ? "AWOL" : r.name}</span>
          </button>
        ))}
      </div>
      {open && <StoryViewer ring={open} myId={me.id} self={open.user_id === me.id} onClose={() => setOpen(null)} />}
    </>
  );
}

function StoryViewer({ ring, myId, self, onClose }: { ring: RingRow; myId: string; self: boolean; onClose: () => void }) {
  const [slides, setSlides] = useState<StorySlide[] | null>(null);
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  const [respected, setRespected] = useState<Record<string, boolean>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const total = (slides?.length ?? 0) + 1; // the last slide is their day ring

  const [chips, setChips] = useState<DayChip[]>([]);
  useEffect(() => {
    storyAction(ring.user_id).then(s => setSlides(s ?? [])).catch(() => setSlides([]));
    dayChipsAction(ring.user_id).then(setChips).catch(() => setChips([]));
  }, [ring.user_id]);
  const next = useCallback(() => setI(x => { if (x + 1 >= total) { onClose(); return x; } return x + 1; }), [total, onClose]);
  useEffect(() => {
    if (!slides || held || reply) return;
    timer.current = setTimeout(next, SLIDE_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [i, slides, held, reply, next]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); if (e.key === "ArrowRight") next(); if (e.key === "ArrowLeft") setI(x => Math.max(0, x - 1)); };
    document.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = ""; };
  }, [onClose, next]);

  const s = slides && i < slides.length ? slides[i] : null;
  const isOn = s ? respected[s.id] ?? s.respected : false;
  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = reply.trim();
    if (!text) return;
    setReply("");
    const r = await sendMessageAction(dmThread(myId, ring.user_id), s ? `Re your ${s.card.label.toLowerCase()}: ${text}` : text);
    setNote(r.error ?? "Sent.");
    setTimeout(() => setNote(""), 2000);
  }

  return (
    <div className="story" role="dialog" aria-modal="true" aria-label={`${ring.name}'s story`}>
      <div className="storybox" onPointerDown={() => setHeld(true)} onPointerUp={() => setHeld(false)} onPointerLeave={() => setHeld(false)}>
        <div className="segs" aria-hidden="true">
          {Array.from({ length: total }, (_, k) => <i key={`${k}-${i}`} className={k < i ? "f" : k === i && slides && !held && !reply ? "on" : ""}><b /></i>)}
        </div>
        <div className="shead">
          <Avatar name={ring.name} color={ring.color} />
          <span className="who"><b>{self ? "Your day" : ring.name}</b><span>{s ? s.when : "today"}</span></span>
          <button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
        </div>
        {s?.photoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <div className="sbg"><img src={s.photoUrl} alt="" /></div>
        )}
        <div className="sbody">
          {!slides ? <span className="s-sub">Loading</span> : s ? (
            <>
              {!s.photoUrl && <div className="s-card"><CardMedia card={s.card} /></div>}
              {s.photoUrl && <span className="s-big"><em>{s.card.big}</em> {s.card.what}</span>}
              {s.caption && <span className="s-sub">{s.caption}</span>}
            </>
          ) : (
            <>
              <div className="bigring" style={{ ["--p" as string]: ring.pct }}><div><b>{ring.paused ? "II" : `${ring.pct}%`}</b><small>{ring.paused ? "On pause" : "of today"}</small></div></div>
              <span className="s-big">{ring.paused ? <>On pause. <em>Streak frozen.</em></> : ring.pct >= 100 ? <>All <em>clocked.</em></> : self ? <>Your day so far</> : <>{ring.name} is <em>{ring.pct}%</em> there</>}</span>
              {ring.streak != null && ring.streak > 0 && <span className="s-sub">{ring.streak}-day streak</span>}
              {chips.length > 0 && <div className="s-chips">{chips.map((c, k) => <span key={k} className={c.done ? "" : "x"}>{c.text}</span>)}</div>}
              {slides.length === 0 && <span className="s-sub">{self ? "Clock in and post to fill your story." : "No posts in the last 24 hours."}</span>}
            </>
          )}
        </div>
        <div className="tapzones">
          <button type="button" aria-label="Previous" onClick={() => setI(x => Math.max(0, x - 1))} />
          <button type="button" aria-label="Next" onClick={next} />
        </div>
        {!self && (
          <div className="sfoot">
            <form onSubmit={send}><input value={reply} onChange={e => setReply(e.target.value)} placeholder={note || `Reply to ${ring.name}`} aria-label={`Reply to ${ring.name}`} maxLength={300} onPointerDown={e => e.stopPropagation()} /></form>
            {s && (
              <button type="button" className={`iconbtn${isOn ? " on" : ""}`} aria-label="Respect" aria-pressed={isOn} onPointerDown={e => e.stopPropagation()} onClick={() => { setRespected(r => ({ ...r, [s.id]: !isOn })); respectAction(s.id, !isOn); }}>
                <Icon name={isOn ? "respectF" : "respect"} />
              </button>
            )}
          </div>
        )}
        {self && <div className="sfoot"><Link className="btn sun block" href="/clock">Clock in</Link></div>}
      </div>
    </div>
  );
}
