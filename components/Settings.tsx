"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clearMemoryAction, endPauseAction, pauseAction, saveBackupAction, saveShareAction, saveTimesAction } from "@/app/play-actions";
import { t12 } from "@/lib/day";
import type { Share } from "@/lib/supabase-server";
import { Sheet, useToast } from "./Sheet";

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)} />;
}

const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromHHMM = (s: string) => { const [h, m] = s.split(":").map(Number); return (h || 0) * 60 + (m || 0); };

export function TimesForm({ morning, callout, quietFrom, quietTo }: { morning: number; callout: number; quietFrom: number; quietTo: number }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [t, setT] = useState({ morning, callout, quietFrom, quietTo });
  async function save() {
    const r = await saveTimesAction(t).catch(() => ({ error: "Couldn't save. Check your connection." }));
    toast.show({ text: r.error ?? "Saved." });
    if (!r.error) { setOpen(false); router.refresh(); }
  }
  return (
    <>
      <div className="list">
        <button type="button" className="lrow" onClick={() => setOpen(true)}><span><b>Morning plan</b><small>Sarge sends today&apos;s list</small></span><span className="end">{t12(morning)}</span></button>
        <button type="button" className="lrow" onClick={() => setOpen(true)}><span><b>Evening callout</b><small>Only if something&apos;s left</small></span><span className="end">{t12(callout)}</span></button>
        <button type="button" className="lrow" onClick={() => setOpen(true)}><span><b>Quiet hours</b><small>Nothing but the debrief gets through</small></span><span className="end">{t12(quietFrom)} to {t12(quietTo)}</span></button>
      </div>
      {open && (
        <Sheet label="Notification times" onClose={() => setOpen(false)}>
          <h3>When Sarge talks</h3>
          <label className="field"><span>Morning plan</span><input type="time" min="05:00" max="11:00" value={toHHMM(t.morning)} onChange={e => setT({ ...t, morning: fromHHMM(e.target.value) })} /><span className="hint">Between 5 and 11 am.</span></label>
          <label className="field"><span>Evening callout</span><input type="time" min="18:00" max="21:30" value={toHHMM(t.callout)} onChange={e => setT({ ...t, callout: fromHHMM(e.target.value) })} /><span className="hint">Between 6 and 9:30 pm.</span></label>
          <div className="steprow">
            <label className="field"><span>Quiet from</span><input type="time" value={toHHMM(t.quietFrom)} onChange={e => setT({ ...t, quietFrom: fromHHMM(e.target.value) })} /></label>
            <label className="field"><span>Until</span><input type="time" value={toHHMM(t.quietTo)} onChange={e => setT({ ...t, quietTo: fromHHMM(e.target.value) })} /></label>
          </div>
          <div className="actions"><button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button><button type="button" className="btn" onClick={save}>Save</button></div>
        </Sheet>
      )}
      {toast.view}
    </>
  );
}

const SHARE_ROWS: { key: keyof Share; label: string; hint: string }[] = [
  { key: "streak", label: "Streak", hint: "On your ring and the Board" },
  { key: "workouts", label: "Workout numbers", hint: "In your story" },
  { key: "sleep", label: "Sleep", hint: "In your story" },
  { key: "focus", label: "Focus time", hint: "In your story" },
  { key: "meals", label: "Meals", hint: "In your story" },
  { key: "kilos", label: "Kilos lost", hint: "Only in a kilos challenge. Never your weight" },
];

export function ShareForm({ share }: { share: Share }) {
  const toast = useToast();
  const [s, setS] = useState(share);
  async function flip(k: keyof Share, v: boolean) {
    const next = { ...s, [k]: v };
    setS(next);
    const r = await saveShareAction(next).catch(() => ({ error: "Couldn't save. Check your connection." }));
    if (r.error) { setS(s); toast.show({ text: r.error }); }
  }
  return (
    <>
      <div className="list">{SHARE_ROWS.map(r => <div key={r.key} className="lrow"><span><b>{r.label}</b><small>{r.hint}</small></span><Switch on={!!s[r.key]} onChange={v => flip(r.key, v)} label={`Share ${r.label.toLowerCase()}`} /></div>)}</div>
      {toast.view}
    </>
  );
}

export function BackupForm({ me, help }: { me: boolean; help: boolean }) {
  const toast = useToast();
  const [v, setV] = useState({ me, help });
  async function save(next: { me: boolean; help: boolean }) {
    setV(next);
    const r = await saveBackupAction(next.me, next.help).catch(() => ({ error: "Couldn't save. Check your connection." }));
    if (r.error) { setV(v); toast.show({ text: r.error }); }
  }
  return (
    <>
      <div className="list">
        <div className="lrow"><span><b>Let Sarge send a friend after me</b><small>At 9:30 pm, if you&apos;re not done, a friend who is gets asked to nudge you</small></span><Switch on={v.me} onChange={x => save({ ...v, me: x })} label="Let Sarge send a friend after me" /></div>
        <div className="lrow"><span><b>Sarge can ask me to nudge friends</b><small>Only friends who said yes to the one above</small></span><Switch on={v.help} onChange={x => save({ ...v, help: x })} label="Sarge can ask me to nudge friends" /></div>
      </div>
      {toast.view}
    </>
  );
}

export function PauseForm({ pausedUntil, pausedFrom, usedThisMonth }: { pausedUntil: string | null; pausedFrom: string | null; usedThisMonth: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(3);
  const fmt = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  async function go() {
    const r = await pauseAction(days).catch(() => ({ error: "Couldn't pause. Check your connection." }));
    toast.show({ text: r.error ?? `Paused from tomorrow for ${days} day${days > 1 ? "s" : ""}. Your streak is frozen.` });
    if (!r.error) { setOpen(false); router.refresh(); }
  }
  async function end() {
    const r = await endPauseAction().catch(() => ({ error: "Couldn't end it. Check your connection." }));
    toast.show({ text: r.error ?? "Pause ended. Today counts again." });
    router.refresh();
  }
  return (
    <>
      <div className="list">
        {pausedUntil ? (
          <div className="lrow"><span><b>Paused {fmt(pausedFrom!)} to {fmt(pausedUntil)}</b><small>Streak frozen. Nobody can nudge you.</small></span><button type="button" className="btn sm ghost" onClick={end}>End pause</button></div>
        ) : (
          <button type="button" className="lrow" onClick={() => setOpen(true)} disabled={usedThisMonth}><span><b>Pause</b><small>{usedThisMonth ? "Used this month. It comes back on the 1st." : "Sick or travelling? Up to 7 days, once a month"}</small></span><span className="end">{usedThisMonth ? "Used" : "Set up"}</span></button>
        )}
      </div>
      {open && (
        <Sheet label="Pause" onClose={() => setOpen(false)}>
          <h3>Pause</h3>
          <p className="lead">From tomorrow. Your streak freezes, nothing is due, and your squad sees you&apos;re on pause. Once a month.</p>
          <div className="stepper sm"><button type="button" aria-label="Fewer days" onClick={() => setDays(d => Math.max(1, d - 1))}>−</button><output>{days}</output><button type="button" aria-label="More days" onClick={() => setDays(d => Math.min(7, d + 1))}>+</button></div>
          <p className="lead" style={{ textAlign: "center" }}>{days === 1 ? "day" : "days"}</p>
          <div className="actions"><button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button><button type="button" className="btn" onClick={go}>Pause {days} day{days > 1 ? "s" : ""}</button></div>
        </Sheet>
      )}
      {toast.view}
    </>
  );
}

export function MemoryList({ items }: { items: { id: string; body: string }[] }) {
  const router = useRouter();
  const [list, setList] = useState(items);
  async function forget(id?: string) {
    setList(l => (id ? l.filter(x => x.id !== id) : []));
    await clearMemoryAction(id);
    router.refresh();
  }
  return (
    <div className="list">
      {list.length === 0 && <div className="lrow"><span><small>Sarge hasn&apos;t saved anything yet. When you mention your schedule or an injury, Sarge keeps it here.</small></span></div>}
      {list.map(m => <div key={m.id} className="lrow"><span><b style={{ fontWeight: 600 }}>{m.body}</b></span><button type="button" className="btn sm ghost" onClick={() => forget(m.id)}>Forget</button></div>)}
      {list.length > 1 && <button type="button" className="lrow danger" onClick={() => forget()}><span><b>Forget everything</b></span></button>}
    </div>
  );
}

type Theme = "system" | "light" | "dark";
const THEME_KEY = "clocked-theme";

/** Kept on this phone only, like Instagram's appearance setting. */
export function ThemeChoice() {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    try { const t = localStorage.getItem(THEME_KEY); if (t === "light" || t === "dark") setTheme(t); } catch { /* private mode */ }
  }, []);
  function pick(t: Theme) {
    setTheme(t);
    try { if (t === "system") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, t); } catch { /* private mode */ }
    if (t === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
  }
  return (
    <div className="seg" role="group" aria-label="Appearance">
      {(["system", "light", "dark"] as const).map(t => <button key={t} type="button" aria-pressed={theme === t} onClick={() => pick(t)}>{t === "system" ? "Match phone" : t === "light" ? "Light" : "Dark"}</button>)}
    </div>
  );
}
