"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { deleteHabitAction, logAction, postAction, sargeAction, saveHabitAction, setMinimumAction, undoAction, type HabitInput, type LogReply } from "@/app/play-actions";
import { DAY_LETTERS } from "@/lib/habits";
import { hm as hmText } from "@/lib/day";
import { CALORIE_FLOOR, cardFor, goalOf, goalText, isDone, scheduled, valueText, type Card, type DayRow, type Habit, type Kind } from "@/lib/logic";
import type { SargeCard } from "@/lib/sarge";
import { shrinkPhoto } from "@/lib/story-image";
import { browserClient } from "@/lib/supabase-browser";
import type { LogInput } from "@/lib/today";
import CardMedia from "./CardMedia";
import { Sheet, useToast } from "./Sheet";
import { Icon } from "./ui";

export type ClockHabit = Habit & { locked: boolean };
type Props = {
  userId: string; habits: ClockHabit[]; rows: Record<string, DayRow>; day: string; today: string;
  fixDays: { day: string; label: string }[]; streak: number; rank: number; nowMin: number; paused: boolean;
};
type SheetState =
  | { kind: "exact"; h: ClockHabit } | { kind: "sleep"; h: ClockHabit } | { kind: "meal"; h: ClockHabit } | { kind: "weigh"; h: ClockHabit }
  | { kind: "habit"; h: ClockHabit | null } | { kind: "post"; h: ClockHabit } | null;

const QUEUE_KEY = "clocked-offline-queue";
const blank = (id: string): DayRow => ({ habit_id: id, value: 0, done: false, done_at: null, note: null, wake: null, meals: [], min_goal: null, edited: false, posted: false });

function readQueue(): LogInput[] {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]"); } catch { return []; }
}
function writeQueue(q: LogInput[]) {
  try { q.length ? localStorage.setItem(QUEUE_KEY, JSON.stringify(q)) : localStorage.removeItem(QUEUE_KEY); } catch { /* private mode */ }
}

export default function ClockIn(props: Props) {
  const { habits, day, today } = props;
  const router = useRouter();
  const toast = useToast();
  const [rows, setRows] = useState<Record<string, DayRow>>(props.rows);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [bump, setBump] = useState<string | null>(null);
  const [queued, setQueued] = useState(0);
  const [said, setSaid] = useState<{ reply: string; cards: SargeCard[] } | null>(null);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef<Record<string, number>>({});
  const burst = useRef<Record<string, DayRow>>({});
  const lastAt = useRef<Record<string, number>>({});
  const hold = useRef<{ t: ReturnType<typeof setTimeout> | null; fired: boolean }>({ t: null, fired: false });
  const fixing = day !== today;

  useEffect(() => { setRows(props.rows); }, [props.rows]);

  // Logs made offline wait on the phone and go out, in order, when the connection is back.
  const flush = useCallback(async () => {
    const q = readQueue();
    if (!q.length || !navigator.onLine) return;
    for (const item of q) {
      try { await logAction(item); } catch { setQueued(readQueue().length); return; }
      writeQueue(readQueue().slice(1));
    }
    setQueued(0);
    router.refresh();
  }, [router]);
  useEffect(() => {
    setQueued(readQueue().length);
    flush();
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, [flush]);

  /** Every log goes through one line, one at a time, so fast taps never overwrite each other. */
  function send(h: ClockHabit, input: LogInput, optimistic: DayRow | null, label: (r: DayRow) => string) {
    const before = rows[h.id] ?? blank(h.id);
    // Undo takes back every tap the toast has covered, so a run of taps within 5 seconds counts as one.
    if (!pending.current[h.id] && !(Date.now() - (lastAt.current[h.id] ?? 0) < 5000 && burst.current[h.id])) burst.current[h.id] = before;
    lastAt.current[h.id] = Date.now();
    pending.current[h.id] = (pending.current[h.id] ?? 0) + 1;
    if (optimistic) setRows(r => ({ ...r, [h.id]: optimistic }));
    setBump(h.id); setTimeout(() => setBump(null), 250);
    const run = async () => {
      let res: LogReply;
      try {
        if (!navigator.onLine) throw new Error("offline");
        res = await logAction({ ...input, day });
      } catch {
        writeQueue([...readQueue(), { ...input, day }]);
        setQueued(readQueue().length);
        pending.current[h.id]--;
        toast.show({ text: "You're offline. This log is saved on your phone and sends when you're back." });
        return;
      }
      pending.current[h.id]--;
      if (res.error) {
        if (!pending.current[h.id]) setRows(r => ({ ...r, [h.id]: burst.current[h.id] }));
        toast.show({ text: res.error });
        return;
      }
      if (pending.current[h.id] > 0) return; // a newer tap is on its way; show that one's result
      const row = res.row!;
      setRows(r => ({ ...r, [h.id]: row }));
      const start = burst.current[h.id];
      toast.show({
        text: res.floor ? res.say! : res.say ? `${label(row)}. ${res.say}` : label(row),
        action: { label: "Undo", run: () => undo(h, start) },
        ms: res.floor ? 8000 : 5000,
      });
      if (res.justDone || res.allDone) router.refresh();
    };
    chain.current = chain.current.then(run, run);
  }

  function undo(h: ClockHabit, to: DayRow) {
    delete burst.current[h.id]; delete lastAt.current[h.id];
    setRows(r => ({ ...r, [h.id]: to }));
    chain.current = chain.current.then(async () => {
      const res = await undoAction(h.id, day, to).catch(() => ({ error: "Couldn't undo. Check your connection." }));
      if (res.error) toast.show({ text: res.error });
      else if ("row" in res && res.row) setRows(r => ({ ...r, [h.id]: res.row! }));
      router.refresh();
    });
  }

  const line = (h: Habit) => (r: DayRow) => h.kind === "once" ? `${h.name}: clocked` : `${h.name} · ${valueText(h, r)} ${goalText(h, r)}`;

  function tap(h: ClockHabit) {
    if (hold.current.fired) { hold.current.fired = false; return; }
    if (props.paused && !fixing) return toast.show({ text: "You're on pause. Nothing is due." });
    if (!scheduled(h, day)) return toast.show({ text: `Rest day for ${h.name}. Your streak is safe.` });
    const r = rows[h.id] ?? blank(h.id);
    if (h.kind === "sleep") return setSheet({ kind: "sleep", h });
    if (h.kind === "meal") return setSheet({ kind: "meal", h });
    if (h.kind === "weigh") return setSheet({ kind: "weigh", h });
    if (h.kind === "once") {
      if (r.value >= 1) return toast.show({ text: `${h.name} is already clocked. Hold the tile to change it.` });
      const next = { ...r, value: 1 }; next.done = isDone(h, next);
      return send(h, { habitId: h.id, set: 1 }, next, line(h));
    }
    const next = { ...r, value: r.value + h.step }; next.done = isDone(h, next);
    send(h, { habitId: h.id, add: h.step }, next, line(h));
  }
  function pressStart(h: ClockHabit) {
    hold.current.fired = false;
    if (hold.current.t) clearTimeout(hold.current.t);
    hold.current.t = setTimeout(() => {
      hold.current.fired = true;
      if (h.kind === "count" || h.kind === "once") setSheet({ kind: "exact", h });
      else setSheet({ kind: "habit", h });
      navigator.vibrate?.(12);
    }, 480);
  }
  function pressEnd() { if (hold.current.t) clearTimeout(hold.current.t); hold.current.t = null; }

  async function askSarge(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText(""); setTyping(true); setSaid(null);
    const r = await sargeAction(t).catch(() => null);
    setTyping(false);
    if (!r) return setSaid({ reply: "Sarge didn't get that. Check your connection and try again. Taps still log.", cards: [] });
    if (r.error) return setSaid({ reply: r.error, cards: [] });
    setSaid({ reply: r.reply, cards: r.cards });
    if (r.logged) router.refresh();
  }

  const due = habits.filter(h => scheduled(h, day) && h.kind !== "weigh");
  const doneCount = due.filter(h => isDone(h, rows[h.id])).length;

  return (
    <>
      <div className="ctitle">
        <div><span className="lab">{props.fixDays.find(f => f.day === day)?.label ?? day}</span><h1>{fixing ? "Fix a day" : "Clock in"}</h1></div>
        <span className="lab">{doneCount} of {due.length} done</span>
      </div>
      <div className="chipsrow" style={{ padding: "0 14px 10px" }} role="group" aria-label="Which day">
        {props.fixDays.map(f => <Link key={f.day} href={f.day === today ? "/clock" : `/clock?day=${f.day}`} className="chip" aria-pressed={f.day === day} replace>{f.label}</Link>)}
      </div>
      {fixing && <div className="okbox" style={{ margin: "0 14px 10px" }}>You're fixing {props.fixDays.find(f => f.day === day)?.label.toLowerCase()}. Changes show as edited on your history.</div>}
      {props.paused && !fixing && <div className="okbox" style={{ margin: "0 14px 10px" }}>You're on pause. Nothing is due and your streak is frozen.</div>}
      {queued > 0 && <div className="offline" role="status"><Icon name="wifiOff" size="s" />{queued} log{queued > 1 ? "s" : ""} waiting to send. They go out when you're back online.</div>}

      <div className="tiles">
        {habits.map(h => {
          const r = rows[h.id] ?? blank(h.id);
          const rest = !scheduled(h, day);
          const done = !rest && isDone(h, r);
          const g = goalOf(h, r);
          const fill = h.kind === "count" && !done ? Math.min(100, (r.value / g) * 100) : 0;
          const priv = h.kind === "weigh";
          return (
            <button
              key={h.id} type="button"
              className={`tile${done ? " done" : ""}${rest ? " rest" : ""}${priv && !done ? " priv" : ""}${r.min_goal ? " min" : ""}${bump === h.id ? " bump" : ""}`}
              onClick={() => tap(h)} onPointerDown={() => pressStart(h)} onPointerUp={pressEnd} onPointerLeave={pressEnd} onPointerCancel={pressEnd}
              onContextMenu={e => { e.preventDefault(); }}
              aria-label={`${h.name}: ${rest ? "rest day" : `${valueText(h, r)} ${goalText(h, r)}`}${done ? ", done" : ""}. Hold for more options.`}
            >
              {fill > 0 && <span className="fill" style={{ height: `${fill}%` }} />}
              <span className="a">{rest ? "rest" : done ? <Icon name="check" /> : priv ? <Icon name="lock" /> : h.kind === "once" ? "tap" : h.kind === "count" ? `+${h.unit === "min" ? `${h.step}m` : h.step}` : "log"}</span>
              <span className="n">{h.name}{h.locked ? " · challenge" : ""}</span>
              <span>
                <span className="v">{rest ? "Rest" : valueText(h, r)}</span><br />
                <span className="s">{rest ? DAY_LETTERS.map((l, i) => (h.days.includes(i) ? l : "·")).join(" ") : r.min_goal && !done ? `minimum ${g}` : goalText(h, r)}{r.edited ? " · edited" : ""}</span>
              </span>
              {done && !r.posted && !priv && !fixing && <span className="postit" role="button" tabIndex={0} onClick={e => { e.stopPropagation(); setSheet({ kind: "post", h }); }} onKeyDown={e => { if (e.key === "Enter") { e.stopPropagation(); setSheet({ kind: "post", h }); } }} onPointerDown={e => e.stopPropagation()}>Post it</span>}
            </button>
          );
        })}
        {!fixing && <button type="button" className="tile add" onClick={() => setSheet({ kind: "habit", h: null })}><span className="plus">+</span><span>Add a habit</span></button>}
      </div>

      {!fixing && (
        <>
          <form className="typebar" onSubmit={askSarge}>
            <input value={text} onChange={e => setText(e.target.value)} placeholder='Tell Sarge: "40 pushups and 2 glasses"' aria-label="Tell Sarge what you did" maxLength={600} />
            <button type="submit" className="roundbtn" aria-label="Send to Sarge" disabled={!text.trim() || typing}><Icon name="msg" /></button>
          </form>
          {(typing || said) && (
            <div className="saidbox" aria-live="polite">
              {typing && <div className="typing" aria-label="Sarge is typing"><i /><i /><i /></div>}
              {said?.cards.filter(c => c.type === "logs").flatMap(c => (c as { lines: string[] }).lines).map((l, i) => <span key={i} className="logline">{l}</span>)}
              {said && <div className="agent"><span className="lab"><Icon name="sarge" size="xs" />Sarge</span><p>{said.reply}</p>
                {said.cards.map((c, i) => c.type === "minimum" ? (
                  <div key={i} className="row"><button type="button" className="btn sm" onClick={async () => { const r = await setMinimumAction(c.habitId); toast.show({ text: r.error ?? `Minimum set: ${c.half} ${c.unit} counts as done today.` }); router.refresh(); }}>Do the minimum: {c.half} {c.unit}</button></div>
                ) : c.type === "help" ? <HelpCard key={i} /> : null)}
                <Link className="link" href="/chat/sarge" style={{ alignSelf: "flex-start", color: "var(--sun-ink)" }}>Open the chat</Link>
              </div>}
            </div>
          )}
          <p className="ruleline"><Icon name="info" size="s" />Tap to log. Hold a tile for an exact number or to edit it. Your day closes at 4 am.</p>
        </>
      )}

      {sheet?.kind === "exact" && <ExactSheet h={sheet.h} row={rows[sheet.h.id] ?? blank(sheet.h.id)} onClose={() => setSheet(null)} onSet={(v, min) => { const h = sheet.h; const r = rows[h.id] ?? blank(h.id); const next = { ...r, value: v, min_goal: min ? Math.ceil(h.goal / 2) : r.min_goal }; next.done = isDone(h, next); setSheet(null); send(h, { habitId: h.id, set: v, minimum: min }, next, line(h)); }} onEdit={() => setSheet({ kind: "habit", h: sheet.h })} fixing={fixing} />}
      {sheet?.kind === "sleep" && <SleepSheet h={sheet.h} row={rows[sheet.h.id]} onClose={() => setSheet(null)} onSave={(s) => { const h = sheet.h; const r = rows[h.id] ?? blank(h.id); setSheet(null); send(h, { habitId: h.id, sleep: s }, { ...r, note: `${s.h}h ${s.m}m`, wake: s.wake, done: true }, () => `Sleep: ${s.h}h ${s.m}m, up at ${hmText(s.wake)}`); }} />}
      {sheet?.kind === "meal" && <MealSheet h={sheet.h} row={rows[sheet.h.id] ?? blank(sheet.h.id)} onClose={() => setSheet(null)} onAdd={(m) => { const h = sheet.h; const r = rows[h.id] ?? blank(h.id); const next = { ...r, meals: [...r.meals, m] }; next.value = next.meals.length; next.done = isDone(h, next); send(h, { habitId: h.id, meal: m }, next, nr => `${m.name} logged · ${nr.meals.reduce((a, x) => a + x.kcal, 0).toLocaleString("en-US")} kcal today`); }} onRemove={(i) => { const h = sheet.h; const r = rows[h.id] ?? blank(h.id); const next = { ...r, meals: r.meals.filter((_, k) => k !== i) }; next.value = next.meals.length; next.done = isDone(h, next); send(h, { habitId: h.id, removeMeal: i }, next, () => "Meal removed"); }} />}
      {sheet?.kind === "weigh" && <WeighSheet h={sheet.h} row={rows[sheet.h.id]} onClose={() => setSheet(null)} onSave={(kg) => { const h = sheet.h; const r = rows[h.id] ?? blank(h.id); setSheet(null); send(h, { habitId: h.id, kg }, { ...r, value: kg, done: true }, () => `Weigh-in: ${kg.toFixed(1)} kg. Only you see it`); }} />}
      {sheet?.kind === "habit" && <HabitSheet h={sheet.h} onClose={() => setSheet(null)} onDone={(msg) => { setSheet(null); toast.show({ text: msg }); router.refresh(); }} />}
      {sheet?.kind === "post" && <PostSheet userId={props.userId} h={sheet.h} row={rows[sheet.h.id] ?? blank(sheet.h.id)} streak={props.streak} rank={props.rank} nowMin={props.nowMin} onClose={() => setSheet(null)} onPosted={() => { const h = sheet.h; setRows(r => ({ ...r, [h.id]: { ...(r[h.id] ?? blank(h.id)), posted: true } })); setSheet(null); toast.show({ text: "Posted. Your squad can see it now." }); router.refresh(); }} />}
      {toast.view}
    </>
  );
}

export function HelpCard() {
  return (
    <div className="agent help">
      <span className="lab"><Icon name="shield" size="xs" />Free help, right now</span>
      <p>Tele-MANAS, free and open 24 hours in India</p>
      <a className="num" href="tel:14416">14416</a>
      <p style={{ fontWeight: 500 }}>Somewhere else? <a href="https://findahelpline.com" target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>findahelpline.com</a> lists free lines in your country.</p>
      <p style={{ fontWeight: 500 }}>Nothing is due tonight. Sarge is gentle for the rest of the day.</p>
    </div>
  );
}

function ExactSheet({ h, row, onClose, onSet, onEdit, fixing }: { h: ClockHabit; row: DayRow; onClose: () => void; onSet: (v: number, min: boolean) => void; onEdit: () => void; fixing: boolean }) {
  const [v, setV] = useState(h.kind === "once" ? (row.value >= 1 ? 1 : 0) : row.value);
  const isOnce = h.kind === "once";
  return (
    <Sheet label={h.name} onClose={onClose}>
      <h3>{h.name}</h3>
      {isOnce ? (
        <div className="seg" role="group" aria-label={`${h.name} today`}>
          <button type="button" aria-pressed={v === 0} onClick={() => setV(0)}>Not yet</button>
          <button type="button" aria-pressed={v === 1} onClick={() => setV(1)}>Done</button>
        </div>
      ) : (
        <>
          <div className="stepper">
            <button type="button" aria-label={`Less ${h.unit}`} onClick={() => setV(x => Math.max(0, x - h.step))}>−</button>
            <output aria-live="polite">{h.unit === "min" ? hmText(v) : v.toLocaleString("en-US")}</output>
            <button type="button" aria-label={`More ${h.unit}`} onClick={() => setV(x => x + h.step)}>+</button>
          </div>
          <label className="field"><span>Or type the total</span><input type="number" inputMode="decimal" min={0} value={Number.isFinite(v) ? v : 0} onChange={e => setV(Math.max(0, Number(e.target.value) || 0))} /><span className="hint">{h.unit === "min" ? "In minutes." : `In ${h.unit}.`} Goal: {h.unit === "min" ? hmText(goalOf(h, row)) : goalOf(h, row).toLocaleString("en-US")}.</span></label>
        </>
      )}
      <div className="actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button type="button" className="btn" onClick={() => onSet(v, false)}>Save</button></div>
      {!isOnce && !row.min_goal && !fixing && <button type="button" className="link" onClick={() => onSet(v, true)}>Rough day? Make half the goal count today</button>}
      {!fixing && <button type="button" className="textbtn" onClick={onEdit}>Edit this habit</button>}
    </Sheet>
  );
}

function SleepSheet({ h, row, onClose, onSave }: { h: ClockHabit; row?: DayRow; onClose: () => void; onSave: (s: { h: number; m: number; wake: number }) => void }) {
  const m0 = row?.note?.match(/(\d+)h\s*(\d+)?/);
  const [hrs, setHrs] = useState(m0 ? +m0[1] : 7);
  const [mins, setMins] = useState(m0?.[2] ? +m0[2] : 0);
  const [wake, setWake] = useState(row?.wake ?? 390);
  const wakeStr = `${String(Math.floor(wake / 60)).padStart(2, "0")}:${String(wake % 60).padStart(2, "0")}`;
  return (
    <Sheet label="Log sleep" onClose={onClose}>
      <h3>{h.name}</h3>
      <p className="lead">How long you slept last night, and when you woke up.</p>
      <div className="steprow">
        <div><span className="lab">Hours</span><div className="stepper sm"><button type="button" aria-label="Fewer hours" onClick={() => setHrs(x => Math.max(0, x - 1))}>−</button><output>{hrs}</output><button type="button" aria-label="More hours" onClick={() => setHrs(x => Math.min(16, x + 1))}>+</button></div></div>
        <div><span className="lab">Minutes</span><div className="stepper sm"><button type="button" aria-label="Fewer minutes" onClick={() => setMins(x => (x + 55) % 60)}>−</button><output>{String(mins).padStart(2, "0")}</output><button type="button" aria-label="More minutes" onClick={() => setMins(x => (x + 5) % 60)}>+</button></div></div>
      </div>
      <label className="field"><span>Woke up at</span><input type="time" value={wakeStr} onChange={e => { const [a, b] = e.target.value.split(":").map(Number); if (Number.isFinite(a)) setWake(a * 60 + (b || 0)); }} /></label>
      {hrs < 5 && <div className="warnbox">Under 5 hours. Go easy on hard training today.</div>}
      <div className="actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button type="button" className="btn" onClick={() => onSave({ h: hrs, m: mins, wake })}>Save</button></div>
    </Sheet>
  );
}

const MEAL_NAMES = ["Breakfast", "Lunch", "Dinner", "Snack"];

function MealSheet({ h, row, onClose, onAdd, onRemove }: { h: ClockHabit; row: DayRow; onClose: () => void; onAdd: (m: { name: string; what: string; kcal: number }) => void; onRemove: (i: number) => void }) {
  const [name, setName] = useState(MEAL_NAMES[Math.min(row.meals.length, 3)]);
  const [what, setWhat] = useState("");
  const [kcal, setKcal] = useState("");
  const [err, setErr] = useState("");
  const total = row.meals.reduce((a, m) => a + (m.kcal || 0), 0);
  const scale = Math.max(2500, total);
  const enough = row.meals.length >= h.goal;
  function add(e: React.FormEvent) {
    e.preventDefault();
    const k = Math.round(Number(kcal));
    if (!what.trim()) return setErr("Say what you ate.");
    if (!(k >= 0 && k <= 5000) || kcal === "") return setErr("Add the calories, between 0 and 5,000.");
    setErr(""); onAdd({ name, what: what.trim(), kcal: k }); setWhat(""); setKcal(""); setName(MEAL_NAMES[Math.min(row.meals.length + 1, 3)]);
  }
  return (
    <Sheet label="Log meals" onClose={onClose}>
      <h3>{h.name}</h3>
      <div className="kcalbar">
        <div className="row"><span>{total.toLocaleString("en-US")} kcal today</span><span>{row.meals.length} of {h.goal} meals</span></div>
        <div className="track"><i style={{ width: `${(total / scale) * 100}%` }} /><em style={{ left: `${(CALORIE_FLOOR / scale) * 100}%` }} aria-hidden="true" /></div>
        <div className="row"><span>0</span><span>{CALORIE_FLOOR.toLocaleString("en-US")} floor</span></div>
      </div>
      {enough && total < CALORIE_FLOOR && <div className="warnbox">That's {total.toLocaleString("en-US")} kcal today. Under {CALORIE_FLOOR.toLocaleString("en-US")} is too low to train on. Eat something real before bed.</div>}
      {row.meals.length > 0 && <div className="mealrows">{row.meals.map((m, i) => <div key={i}><span><b>{m.name}</b> · {m.what}</span><span>{m.kcal} kcal <button type="button" className="iconbtn" aria-label={`Remove ${m.name}`} onClick={() => onRemove(i)}><Icon name="close" size="xs" /></button></span></div>)}</div>}
      <form onSubmit={add} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="chipsrow" role="group" aria-label="Which meal">{MEAL_NAMES.map(n => <button key={n} type="button" className="chip" aria-pressed={name === n} onClick={() => setName(n)}>{n}</button>)}</div>
        <label className="field"><span>What you ate</span><input value={what} onChange={e => setWhat(e.target.value)} placeholder="2 rotis, dal, curd" maxLength={60} /></label>
        <label className="field"><span>Calories</span><input type="number" inputMode="numeric" min={0} max={5000} value={kcal} onChange={e => setKcal(e.target.value)} placeholder="450" /><span className="hint">A rough number is fine.</span></label>
        {err && <span className="err">{err}</span>}
        <div className="actions"><button type="button" className="btn ghost" onClick={onClose}>Done</button><button type="submit" className="btn">Add {name.toLowerCase()}</button></div>
      </form>
    </Sheet>
  );
}

function WeighSheet({ h, row, onClose, onSave }: { h: ClockHabit; row?: DayRow; onClose: () => void; onSave: (kg: number) => void }) {
  const [kg, setKg] = useState(row?.value ? String(row.value) : "");
  const n = Number(kg);
  const ok = n >= 25 && n <= 350;
  return (
    <Sheet label="Weigh-in" onClose={onClose}>
      <h3>{h.name}</h3>
      <p className="lead">Only you see this. Your squad never sees your weight.</p>
      <label className="field"><span>Weight in kg</span><input type="number" inputMode="decimal" step="0.1" min={25} max={350} value={kg} onChange={e => setKg(e.target.value)} placeholder="72.4" /></label>
      {kg && !ok && <span className="err">Enter a weight between 25 and 350 kg.</span>}
      <div className="actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button type="button" className="btn" disabled={!ok} onClick={() => onSave(Math.round(n * 10) / 10)}>Save</button></div>
    </Sheet>
  );
}

const AREAS = [{ id: "fitness", label: "Fitness" }, { id: "diet", label: "Food and water" }, { id: "work", label: "Work" }, { id: "mind", label: "Mind" }];

const KINDS: { kind: Kind; label: string; hint: string }[] = [
  { kind: "count", label: "Count", hint: "Reps, pages, minutes, glasses" },
  { kind: "once", label: "Done or not", hint: "Gym, meditate, no sugar" },
  { kind: "sleep", label: "Sleep", hint: "Hours and wake time" },
  { kind: "meal", label: "Meals", hint: "What you ate and the calories" },
  { kind: "weigh", label: "Weigh-in", hint: "Only you see it" },
];

function HabitSheet({ h, onClose, onDone }: { h: ClockHabit | null; onClose: () => void; onDone: (msg: string) => void }) {
  const [kind, setKind] = useState<Kind>(h?.kind ?? "count");
  const [name, setName] = useState(h?.name ?? "");
  const [unit, setUnit] = useState(h?.unit ?? "reps");
  const [goal, setGoal] = useState(String(h?.goal ?? 20));
  const [step, setStep] = useState(String(h?.step ?? 5));
  const [days, setDays] = useState<number[]>(h?.days ?? [0, 1, 2, 3, 4, 5, 6]);
  const [area, setArea] = useState(h?.area ?? "fitness");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  async function save() {
    setBusy(true); setErr("");
    const input: HabitInput = { id: h?.id, name, unit, kind, goal: Number(goal), step: Number(step), days, area: kind === "sleep" ? "sleep" : kind === "meal" || kind === "weigh" ? "diet" : area };
    const r = await saveHabitAction(input).catch(() => ({ error: "Couldn't save. Check your connection." }));
    setBusy(false);
    if (r.error) return setErr(r.error);
    onDone(h ? `${name} saved.` : `${name} added. It counts from today.`);
  }
  async function remove() {
    if (!h) return;
    setBusy(true);
    const r = await deleteHabitAction(h.id).catch(() => ({ error: "Couldn't remove it. Check your connection." }));
    setBusy(false);
    if (r.error) return setErr(r.error);
    onDone(`${h.name} removed.`);
  }
  return (
    <Sheet label={h ? `Edit ${h.name}` : "Add a habit"} onClose={onClose}>
      <h3>{h ? "Edit habit" : "Add a habit"}</h3>
      {h?.locked && <div className="okbox">This habit is in your squad's challenge. You can raise the goal, but nothing else until it ends.</div>}
      {!h && <div className="chipsrow" role="group" aria-label="Kind">{KINDS.map(k => <button key={k.kind} type="button" className="chip" aria-pressed={kind === k.kind} onClick={() => { setKind(k.kind); if (!name || KINDS.some(x => x.label === name)) setName(k.kind === "sleep" ? "Sleep" : k.kind === "meal" ? "Meals" : k.kind === "weigh" ? "Weigh-in" : ""); }}>{k.label}</button>)}</div>}
      {!h && <p className="lead">{KINDS.find(k => k.kind === kind)?.hint}</p>}
      <label className="field"><span>Name</span><input value={name} onChange={e => setName(e.target.value)} maxLength={40} placeholder={kind === "once" ? "Meditate" : "Squats"} /></label>
      {kind === "count" && (
        <div className="steprow">
          <label className="field"><span>Counted in</span><input value={unit} onChange={e => setUnit(e.target.value)} maxLength={20} placeholder="reps" /></label>
          <label className="field"><span>Each tap adds</span><input type="number" inputMode="decimal" min={0.5} value={step} onChange={e => setStep(e.target.value)} /></label>
        </div>
      )}
      {(kind === "count" || kind === "meal") && <label className="field"><span>{kind === "meal" ? "Meals a day" : "Daily goal"}</span><input type="number" inputMode="decimal" min={1} value={goal} onChange={e => setGoal(e.target.value)} />{kind === "count" && unit === "min" && <span className="hint">In minutes. 240 is 4 hours.</span>}</label>}
      {(kind === "count" || kind === "once") && <div className="field"><span>Part of life</span><div className="chipsrow" role="group" aria-label="Part of life">{AREAS.map(a => <button key={a.id} type="button" className="chip" aria-pressed={area === a.id} onClick={() => setArea(a.id)}>{a.label}</button>)}</div><span className="hint">Decides what your squad sees in your story. Work habits follow your focus setting.</span></div>}
      <div className="field"><span>Days</span><div className="days7" role="group" aria-label="Days">{DAY_LETTERS.map((l, i) => <button key={i} type="button" aria-pressed={days.includes(i)} aria-label={["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][i]} onClick={() => setDays(d => d.includes(i) ? d.filter(x => x !== i) : [...d, i].sort())}>{l}</button>)}</div></div>
      {err && <span className="err">{err}</span>}
      <div className="actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button type="button" className="btn" disabled={busy} onClick={save}>{h ? "Save" : "Add habit"}</button></div>
      {h && !h.locked && (confirm
        ? <div className="actions"><button type="button" className="btn ghost" onClick={() => setConfirm(false)}>Keep it</button><button type="button" className="btn danger" disabled={busy} onClick={remove}>Remove {h.name}</button></div>
        : <button type="button" className="textbtn" style={{ color: "var(--hot)" }} onClick={() => setConfirm(true)}>Remove this habit</button>)}
    </Sheet>
  );
}

const STYLES: Card["style"][] = ["blue", "sun", "ink", "flare"];
const SWATCH: Record<Card["style"], string> = { blue: "#2442ff", sun: "#ffd23f", ink: "#0d0f1a", flare: "linear-gradient(150deg,#ffd23f,#ff8a3d 50%,#ff3d6e)" };

function PostSheet({ userId, h, row, streak, rank, nowMin, onClose, onPosted }: { userId: string; h: ClockHabit; row: DayRow; streak: number; rank: number; nowMin: number; onClose: () => void; onPosted: () => void }) {
  const [style, setStyle] = useState<Card["style"]>("blue");
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const doneAt = row.done_at ? (() => { const d = new Date(row.done_at!); return d.getHours() * 60 + d.getMinutes(); })() : nowMin;
  const card = cardFor(h, row, streak, rank, doneAt, style);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  async function pick(f: File | undefined) {
    if (!f) return;
    setErr("");
    try { const blob = await shrinkPhoto(f); setPhoto({ blob, url: URL.createObjectURL(blob) }); }
    catch { setErr("Couldn't read that photo. Try another."); }
  }
  async function post() {
    setBusy(true); setErr("");
    let photoPath: string | undefined;
    if (photo) {
      photoPath = `${userId}/${crypto.randomUUID()}.jpg`;
      const { error } = await browserClient().storage.from("proof").upload(photoPath, photo.blob, { contentType: "image/jpeg", upsert: false });
      if (error) { setBusy(false); return setErr("The photo didn't upload. Check your connection, or post the card without it."); }
    }
    const r = await postAction({ habitId: h.id, caption, style, photoPath }).catch(() => ({ error: "Couldn't post. Check your connection." }));
    setBusy(false);
    if (r.error) return setErr(r.error);
    onPosted();
  }
  return (
    <Sheet label={`Post ${h.name}`} onClose={onClose}>
      <h3>Post it</h3>
      <div className="comp">
        <div className="preview">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo ? <img src={photo.url} alt="Your photo" /> : <CardMedia card={card} />}
        </div>
        <div className="swatches" role="group" aria-label="Card colour">
          {STYLES.map(s => <button key={s} type="button" aria-label={`${s} card`} aria-pressed={!photo && style === s} style={{ background: SWATCH[s] }} onClick={() => { setStyle(s); setPhoto(null); }} />)}
          <label className={photo ? "on" : ""} aria-label="Add a photo"><Icon name="camera" /><input className="vh" type="file" accept="image/*" onChange={e => pick(e.target.files?.[0])} /></label>
          {photo && <button type="button" className="link muted" style={{ boxShadow: "none", width: "auto" }} onClick={() => setPhoto(null)}>Use the card</button>}
        </div>
        {photo && <p className="lead" style={{ fontSize: 12.5 }}>Your squad sees the photo for 7 days. Instagram only ever gets the card. Location is removed.</p>}
        <div className="capbox"><span className="lab"><span>Caption</span><span>{caption.length}/220</span></span><textarea value={caption} onChange={e => setCaption(e.target.value.slice(0, 220))} placeholder="Say something, or leave it and Sarge writes one" rows={2} /></div>
        {err && <span className="err">{err}</span>}
        <div className="actions"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button type="button" className="btn" disabled={busy} onClick={post}>{busy ? "Posting" : "Post"}</button></div>
      </div>
    </Sheet>
  );
}
