"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { nudgeAction, sendDuelAction, startChallengeAction, type ChallengeInput } from "@/app/play-actions";
import { PACE_KG_PER_WEEK } from "@/lib/logic";
import { dmThread } from "@/lib/threads";
import { Sheet, useToast } from "./Sheet";
import { Icon } from "./ui";

/** Keeps the Board live: it re-reads every 30 seconds while the page is on screen. */
export function AutoRefresh({ ms = 30_000 }: { ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) router.refresh(); }, ms);
    return () => clearInterval(id);
  }, [router, ms]);
  return null;
}

export type CountHabit = { id: string; name: string; unit: string; goal: number; kind: string };
export type Proposal = { title: string; why: string; type: ChallengeInput["type"]; habit: string | null; target: number; length: number };

const TYPES: { type: ChallengeInput["type"]; label: string; hint: string }[] = [
  { type: "reps", label: "Daily number", hint: "Everyone hits the same number every day. Most days hit wins." },
  { type: "streak", label: "Streak race", hint: "Longest streak at the end wins." },
  { type: "kilos", label: "Kilos", hint: "Most kilos lost wins. Never faster than 1 kg a week." },
  { type: "custom", label: "Done every day", hint: "A habit that's done or not, every day." },
];

export function StartChallenge({ habits, members, proposal, label = "Start a challenge" }: { habits: CountHabit[]; members: number; proposal?: Proposal; label?: string }) {
  const [open, setOpen] = useState(false);
  if (members < 3) return <p className="muted" style={{ fontSize: 13.5 }}>A challenge needs 3 people. Invite {3 - members} more.</p>;
  return (
    <>
      <button type="button" className={proposal ? "btn sm" : "btn block"} onClick={() => setOpen(true)}>{label}</button>
      {open && <ChallengeSheet habits={habits} proposal={proposal} onClose={() => setOpen(false)} />}
    </>
  );
}

function ChallengeSheet({ habits, proposal, onClose }: { habits: CountHabit[]; proposal?: Proposal; onClose: () => void }) {
  const router = useRouter();
  const matched = proposal?.habit ? habits.find(h => h.name.toLowerCase() === proposal.habit!.toLowerCase()) : undefined;
  const [step, setStep] = useState(0);
  const [c, setC] = useState<ChallengeInput>({
    type: proposal?.type ?? "reps", habitId: matched?.id ?? habits.find(h => h.kind === "count")?.id,
    target: proposal?.target ?? 100, length: ([7, 30, 90].includes(proposal?.length ?? 0) ? proposal!.length : 30) as 7 | 30 | 90,
    proof: "trust", stakes: "coffee", heat: "spicy", debriefAt: 1320,
  });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<ChallengeInput>) => setC(x => ({ ...x, ...p }));
  const pick = habits.filter(h => (c.type === "custom" ? h.kind === "once" : h.kind === "count"));
  const habit = habits.find(h => h.id === c.habitId);
  const maxKg = Math.floor((c.length / 7) * PACE_KG_PER_WEEK);
  const needHabit = c.type === "reps" || c.type === "custom";

  function nextStep() {
    setErr("");
    if (step === 0 && needHabit && !pick.some(h => h.id === c.habitId)) return setErr(c.type === "custom" ? "Add a done-or-not habit first, like Gym." : "Pick one of your habits that counts something.");
    if (step === 1 && !(c.target > 0)) return setErr("Set a target above 0.");
    if (step === 1 && c.type === "kilos" && c.target > maxKg) return setErr(`${c.length} days allows up to ${maxKg} kg. Faster than 1 kg a week isn't safe.`);
    setStep(s => s + 1);
  }
  async function start() {
    setBusy(true); setErr("");
    const r = await startChallengeAction({ ...c, target: c.type === "custom" ? 1 : c.target }).catch(() => ({ error: "Couldn't start it. Check your connection." }));
    setBusy(false);
    if (r.error) return setErr(r.error);
    onClose();
    router.refresh();
  }
  return (
    <Sheet label="Start a challenge" onClose={onClose}>
      <div className="steps" aria-hidden="true">{[0, 1, 2, 3].map(i => <i key={i} className={i <= step ? "on" : ""} />)}</div>
      {step === 0 && (
        <>
          <h3>What kind?</h3>
          <div className="picks">{TYPES.map(t => (
            <button key={t.type} type="button" className="pick" aria-pressed={c.type === t.type} onClick={() => set({ type: t.type, habitId: habits.find(h => (t.type === "custom" ? h.kind === "once" : h.kind === "count"))?.id, target: t.type === "kilos" ? Math.min(4, maxKg) : t.type === "streak" ? 30 : c.target })}>
              <span className="pi">{t.label.charAt(0)}</span><span><b>{t.label}</b><small>{t.hint}</small></span><span className="ck">{c.type === t.type && <Icon name="check" />}</span>
            </button>
          ))}</div>
          {needHabit && (
            <label className="field"><span>Which habit</span>
              <select value={c.habitId ?? ""} onChange={e => { const h = habits.find(x => x.id === e.target.value); set({ habitId: e.target.value, target: h?.goal ?? c.target }); }}>
                {pick.length === 0 && <option value="">No habit fits yet</option>}
                {pick.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
              <span className="hint">Anyone in the squad without it gets it added. It's locked until the challenge ends.</span>
            </label>
          )}
        </>
      )}
      {step === 1 && (
        <>
          <h3>How far, how long?</h3>
          {c.type !== "custom" && (
            <label className="field"><span>{c.type === "reps" ? `${habit?.name ?? "Number"} a day` : c.type === "kilos" ? "Kilos to lose" : "Streak to reach"}</span>
              <input type="number" inputMode="decimal" min={c.type === "kilos" ? 0.5 : 1} step={c.type === "kilos" ? 0.5 : 1} value={c.target} onChange={e => set({ target: Number(e.target.value) })} />
              {c.type === "kilos" && <span className="hint">Up to {maxKg} kg in {c.length} days. Weigh-ins stay private.</span>}
            </label>
          )}
          <div className="field"><span>Length</span><div className="seg" role="group" aria-label="Length">{([7, 30, 90] as const).map(n => <button key={n} type="button" aria-pressed={c.length === n} onClick={() => set({ length: n })}>{n} days</button>)}</div></div>
        </>
      )}
      {step === 2 && (
        <>
          <h3>Proof and stakes</h3>
          <div className="field"><span>Proof</span><div className="seg" role="group" aria-label="Proof">{(["trust", "photo"] as const).map(p => <button key={p} type="button" aria-pressed={c.proof === p} onClick={() => set({ proof: p })}>{p === "trust" ? "Trust" : "Photo"}</button>)}</div><span className="hint">{c.proof === "photo" ? "Posts for this habit should carry a photo." : "Logs count on trust."}</span></div>
          <div className="field"><span>Loser</span><div className="seg" role="group" aria-label="Stakes">{(["none", "coffee", "dare"] as const).map(s => <button key={s} type="button" aria-pressed={c.stakes === s} onClick={() => set({ stakes: s })}>{s === "none" ? "No stakes" : s === "coffee" ? "Buys coffee" : "Does a dare"}</button>)}</div><span className="hint">The squad also pays this whenever squad health hits zero.</span></div>
        </>
      )}
      {step === 3 && (
        <>
          <h3>The debrief</h3>
          <div className="field"><span>Gossip heat</span><div className="seg" role="group" aria-label="Heat">{(["mild", "spicy", "savage"] as const).map(h => <button key={h} type="button" aria-pressed={c.heat === h} onClick={() => set({ heat: h })}>{h.charAt(0).toUpperCase() + h.slice(1)}</button>)}</div><span className="hint">{c.heat === "savage" ? "Roasts with swearing. Nobody on pause or having a hard day gets roasted." : c.heat === "mild" ? "Friendly ribbing only." : "Cheeky, with a little bite. No swearing."}</span></div>
          <div className="field"><span>Debrief time</span><div className="seg" role="group" aria-label="Debrief time">{([1260, 1320, 1380] as const).map(t => <button key={t} type="button" aria-pressed={c.debriefAt === t} onClick={() => set({ debriefAt: t })}>{t / 60 - 12} pm</button>)}</div><span className="hint">In the captain&apos;s time zone. Starts tomorrow.</span></div>
        </>
      )}
      {err && <span className="err">{err}</span>}
      <div className="actions">
        <button type="button" className="btn ghost" onClick={() => (step ? setStep(step - 1) : onClose())}>{step ? "Back" : "Cancel"}</button>
        {step < 3 ? <button type="button" className="btn" onClick={nextStep}>Next</button> : <button type="button" className="btn" disabled={busy} onClick={start}>{busy ? "Starting" : "Start tomorrow"}</button>}
      </div>
    </Sheet>
  );
}

export function MemberPlay({ myId, member, habits, dueled }: { myId: string; member: { id: string; name: string; pct: number; paused: boolean }; habits: CountHabit[]; dueled: boolean }) {
  const toast = useToast();
  const [duel, setDuel] = useState(false);
  const [habitId, setHabitId] = useState(habits.find(h => h.kind === "count")?.id ?? "");
  const [busy, setBusy] = useState(false);
  const counts = habits.filter(h => h.kind === "count");
  async function nudge() {
    const r = await nudgeAction(member.id).catch(() => ({ error: "Couldn't send. Check your connection." }));
    toast.show({ text: r.error ?? `Nudge sent. ${member.name} just got it on their phone.` });
  }
  async function sendDuel() {
    setBusy(true);
    const r = await sendDuelAction(member.id, habitId).catch(() => ({ error: "Couldn't send. Check your connection." }));
    setBusy(false);
    setDuel(false);
    toast.show({ text: r.error ?? `Duel sent to ${member.name}. They can say no, and the debrief will mention it.` });
  }
  return (
    <span style={{ display: "flex", gap: 4 }}>
      {!member.paused && member.pct < 100 && <button type="button" className="iconbtn" aria-label={`Nudge ${member.name}`} onClick={nudge}><Icon name="nudge" /></button>}
      {!dueled && counts.length > 0 && <button type="button" className="iconbtn" aria-label={`Duel ${member.name}`} onClick={() => setDuel(true)}><Icon name="swords" /></button>}
      <Link className="iconbtn" href={`/chat/${dmThread(myId, member.id)}`} aria-label={`Message ${member.name}`}><Icon name="comment" /></Link>
      {duel && (
        <Sheet label={`Duel ${member.name}`} onClose={() => setDuel(false)}>
          <h3>Duel {member.name}</h3>
          <p className="lead">Tomorrow, most by the debrief wins. {member.name} can say no.</p>
          <label className="field"><span>On</span><select value={habitId} onChange={e => setHabitId(e.target.value)}>{counts.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
          <div className="actions"><button type="button" className="btn ghost" onClick={() => setDuel(false)}>Cancel</button><button type="button" className="btn" disabled={busy || !habitId} onClick={sendDuel}>Send duel</button></div>
        </Sheet>
      )}
      {toast.view}
    </span>
  );
}
