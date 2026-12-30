"use client";

import { useEffect, useState } from "react";
import { checkHandle, finishSetup, type SetupInput } from "@/app/actions";
import { COLORS, STARTERS, type HabitDraft } from "@/lib/habits";
import type { InvitePreview } from "@/lib/invite";
import { planFrom, type Plan } from "@/lib/plan";
import { enablePush, isIOS, isStandalone, pushState, type PushState } from "@/lib/push-client";
import { Avatar, Icon } from "./ui";

const DRAFT_KEY = "clocked-setup-draft";
type Draft = SetupInput & { step: number };

function loadDraft(fallback: Draft): Draft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) return { ...fallback, ...JSON.parse(raw) };
  } catch {}
  return fallback;
}

export default function Setup({ invite, initialName }: { invite: InvitePreview | null; initialName: string }) {
  const fresh: Draft = { step: 0, name: initialName, handle: "", color: COLORS[0], oath: "", picks: invite ? ["push", "sleep"] : ["push", "water", "sleep"], extra: [], tone: null, backupMe: null, backupHelp: null, squadName: "", inviteCode: "" };
  const [d, setD] = useState<Draft>(fresh);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [planText, setPlanText] = useState("");
  const [plan, setPlan] = useState<Plan | null | false>(null);
  const [push, setPush] = useState<PushState | "loading">("loading");

  // The draft is kept on the phone, so a refresh halfway through doesn't lose anything.
  useEffect(() => { setD(loadDraft(fresh)); setLoaded(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (loaded) try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch {} }, [d, loaded]);
  useEffect(() => { if (d.step === 4) pushState().then(setPush).catch(() => setPush("unsupported")); }, [d.step]);

  const set = (patch: Partial<Draft>) => setD(prev => ({ ...prev, ...patch }));

  async function next() {
    setErr("");
    if (d.step === 0) {
      if (!d.name.trim()) return setErr("Add your name.");
      setBusy(true);
      const r = await checkHandle(d.handle);
      setBusy(false);
      if (!r.ok) return setErr(r.reason ?? "Pick another username.");
    }
    if (d.step === 1 && !d.oath.trim()) return setErr("Write one sentence, or tap one of the examples.");
    if (d.step === 2 && !d.picks.length && !d.extra.length) return setErr("Pick at least one habit.");
    if (d.step === 3 && !d.tone) return setErr("Pick how Sarge talks to you.");
    if (d.step === 4 && (d.backupMe === null || d.backupHelp === null)) return setErr("Answer both questions to go on.");
    set({ step: d.step + 1 });
  }

  async function finish() {
    setErr(""); setBusy(true);
    try {
      const r = await finishSetup({ ...d, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }); // moves on to Home when it works
      if (r?.error) setErr(r.error);
      else try { localStorage.removeItem(DRAFT_KEY); } catch {}
    } catch (e) {
      // A successful finish redirects, which shows up here as a navigation, not an error.
      if (!(e instanceof Error) || !/NEXT_REDIRECT/.test(e.message)) setErr("Couldn't finish setup. Try again.");
      else try { localStorage.removeItem(DRAFT_KEY); } catch {}
    } finally {
      setBusy(false);
    }
  }

  async function turnOnPush() {
    setErr(""); setBusy(true);
    const r = await enablePush(d.name);
    setBusy(false);
    if (!r.ok) setErr(r.error ?? "Couldn't turn on notifications.");
    setPush(await pushState().catch(() => "unsupported" as const));
  }

  function usePlan(p: Plan) {
    const extra = [...d.extra.filter(x => !p.habits.some(h => h.id === x.id)), ...p.habits];
    const picks = d.picks.filter(id => !p.habits.some(h => h.id === id));
    set({ extra, picks });
  }

  const steps = <div className="steps">{[0, 1, 2, 3, 4, 5].map(i => <i key={i} className={i <= d.step ? "on" : ""} />)}</div>;
  const back = d.step > 0 && <button type="button" className="back" onClick={() => { setErr(""); set({ step: d.step - 1 }); }} aria-label="Back"><Icon name="back" /></button>;
  const nextBtn = (label = "Next", disabled = false) => <button type="button" className="btn block" onClick={next} disabled={busy || disabled}>{busy ? "Checking…" : label}</button>;
  let body: React.ReactNode = null, foot: React.ReactNode = null;

  if (d.step === 0) {
    body = (<>
      <h2>Make your profile</h2>
      <p className="lead">This is what your squad sees.</p>
      <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
        <span className="ring full" style={{ width: 76, height: 76 }}><Avatar name={d.name || "?"} color={d.color} /></span>
        <div className="colors" role="group" aria-label="Colour">
          {COLORS.map(c => <button key={c} type="button" style={{ background: c }} aria-pressed={d.color === c} aria-label={`Colour ${c}`} onClick={() => set({ color: c })} />)}
        </div>
      </div>
      <label className="field"><span>Name</span><input id="name" autoComplete="given-name" placeholder="Your first name" maxLength={40} value={d.name} onChange={e => set({ name: e.target.value })} /></label>
      <label className="field"><span>Username</span><input id="handle" autoComplete="username" autoCapitalize="none" placeholder="letters, numbers, dots" maxLength={20} value={d.handle} onChange={e => set({ handle: e.target.value.toLowerCase().replace(/\s/g, "") })} /><span className="hint">People find you with this. Lowercase, numbers, dots and underscores.</span></label>
    </>);
    foot = nextBtn();
  } else if (d.step === 1) {
    body = (<>
      <h2>Write your oath</h2>
      <p className="lead">One sentence you&apos;ll be held to. It sits on your profile, and Sarge reads it back to you when you slip.</p>
      <div className="oathcard"><span className="lab">{d.name || "Your"}&apos;s oath</span><p className={d.oath ? "" : "ph"}>{d.oath || "No zero days."}</p></div>
      <label className="field"><span className="sr-only">Your oath</span><textarea id="oath" maxLength={80} placeholder="Write it in your own words" value={d.oath} onChange={e => set({ oath: e.target.value })} /></label>
      <div className="chipsrow">{["No zero days.", "Before 7, every day.", "Finish what I start.", "Show up tired."].map(o => <button key={o} type="button" className="chip" onClick={() => set({ oath: o })}>{o}</button>)}</div>
    </>);
    foot = nextBtn();
  } else if (d.step === 2) {
    body = (<>
      <h2>What are you tracking?</h2>
      <p className="lead">Pick two or three to start. You can add any habit later, in any unit.{invite ? " Pushups is on, because your squad's challenge counts it." : ""}</p>
      <div className="picks">
        {STARTERS.map(s => { const on = d.picks.includes(s.id); return (
          <button key={s.id} type="button" className="pick" aria-pressed={on} onClick={() => set({ picks: on ? d.picks.filter(x => x !== s.id) : [...d.picks, s.id] })}>
            <span className="pi">{s.emb}</span><span><b>{s.name}</b><small>{s.sub}</small></span><span className="ck">{on && <Icon name="check" />}</span>
          </button>
        ); })}
        {d.extra.map((h: HabitDraft) => (
          <button key={h.id} type="button" className="pick" aria-pressed="true" onClick={() => set({ extra: d.extra.filter(x => x.id !== h.id) })}>
            <span className="pi"><Icon name="spark" size="s" /></span><span><b>{h.name}</b><small>From your plan · {h.goal} {h.unit}{h.ramp ? `, rising to ${h.ramp.to}` : ""}</small></span><span className="ck"><Icon name="check" /></span>
          </button>
        ))}
      </div>
      <form className="field" style={{ marginTop: 6 }} onSubmit={e => { e.preventDefault(); setPlan(planFrom(planText) ?? false); }}>
        <span>Or tell Sarge your goal</span>
        <div className="typebar"><input id="plan" placeholder="Run 10k by March" value={planText} onChange={e => setPlanText(e.target.value)} /><button type="submit" className="btn sm">Build plan</button></div>
      </form>
      {plan === false && <p className="warnbox">Give Sarge a number and a date, like &quot;run 10k by March&quot; or &quot;lose 4 kg in 8 weeks&quot;.</p>}
      {plan && (
        <div className="agent">
          <span className="lab"><Icon name="spark" size="xs" /> Sarge&apos;s plan</span>
          <p>{plan.title}</p>
          {plan.capped && <p style={{ fontWeight: 500 }}>{plan.capped}</p>}
          <div className="plan">{plan.lines.map(([a, b]) => <div key={a}><b>{a}</b><span>{b}</span></div>)}</div>
          <button type="button" className="btn sm" onClick={() => usePlan(plan)} disabled={plan.habits.every(h => d.extra.some(x => x.id === h.id))}>{plan.habits.every(h => d.extra.some(x => x.id === h.id)) ? "Added" : "Use this plan"}</button>
        </div>
      )}
    </>);
    foot = nextBtn("Next", !d.picks.length && !d.extra.length);
  } else if (d.step === 3) {
    body = (<>
      <h2>How should Sarge talk to you?</h2>
      <p className="lead">You can switch any time from your profile.</p>
      <div className="choice" style={{ gridTemplateColumns: "1fr" }}>
        <button type="button" aria-pressed={d.tone === "gentle"} onClick={() => set({ tone: "gentle" })}><b>Gentle</b><small>&quot;It&apos;s 8:30. 40 pushups left. A small set now makes bedtime easy.&quot;</small></button>
        <button type="button" aria-pressed={d.tone === "brutal"} onClick={() => set({ tone: "brutal" })}><b>Brutal</b><small>&quot;8:30. 40 pushups left. Get your ass on the floor.&quot; Swears. Doesn&apos;t let anything slide.</small></button>
      </div>
      <p className="lead">Either way he&apos;s hard on effort, never on bodies or food. He drops the act if you sound like you&apos;re struggling.</p>
    </>);
    foot = nextBtn(d.tone ? "Next" : "Pick one to go on", !d.tone);
  } else if (d.step === 4) {
    const yn = (k: "backupMe" | "backupHelp") => (
      <span className="yn">{[true, false].map(v => <button key={String(v)} type="button" className="chip" aria-pressed={d[k] === v} onClick={() => set({ [k]: v } as Partial<Draft>)}>{v ? "Yes" : "No"}</button>)}</span>
    );
    const needsHome = typeof window !== "undefined" && isIOS() && !isStandalone();
    const pushText = { loading: "Checking…", on: "On", off: "Off", blocked: "Blocked in your phone's settings", "needs-home-screen": "Add Clocked to your Home Screen first", unsupported: "This browser can't show them" }[push];
    body = (<>
      <h2>Let Sarge reach you</h2>
      <p className="lead">He sends your morning plan, the 8:30 pm call-out and the 10 pm debrief.{needsHome ? " On iPhone that only works once Clocked is on your Home Screen." : ""}</p>
      {needsHome && (
        <div className="howto"><div><b>1</b><span>Tap Share in Safari&apos;s toolbar</span></div><div><b>2</b><span>Choose Add to Home Screen</span></div><div><b>3</b><span>Open Clocked from your Home Screen and sign in there. Notifications can be turned on from your profile</span></div></div>
      )}
      <div className="list">
        <div className="lrow"><span><b>Notifications</b><small>{pushText}</small></span>
          {push === "on" ? <span className="btn sm ghost">Allowed</span> : <button type="button" className="btn sm" onClick={turnOnPush} disabled={busy || push === "needs-home-screen" || push === "unsupported" || push === "loading"}>Allow</button>}
        </div>
      </div>
      <p className="field" style={{ marginTop: 4 }}><span>When you&apos;re about to miss</span></p>
      <div className="list">
        <div className="lrow"><span><b>Let Sarge send a friend after me</b><small>A friend who&apos;s done for the day gets asked to nudge you</small></span>{yn("backupMe")}</div>
        <div className="lrow"><span><b>Sarge can ask me to nudge friends</b><small>At most once a day for each friend</small></span>{yn("backupHelp")}</div>
      </div>
    </>);
    const answered = d.backupMe !== null && d.backupHelp !== null;
    foot = nextBtn(!answered ? "Answer both to go on" : push === "on" ? "Next" : "Next without notifications", !answered);
  } else {
    body = invite ? (<>
      <h2>You&apos;re joining {invite.squadName}</h2>
      <p className="lead">{invite.captainName} invited you. {invite.members} of 5 are in.</p>
    </>) : (<>
      <h2>Find your people</h2>
      <p className="lead">People who start with friends finish far more often than people who go alone. A squad is 3 to 5 friends.</p>
      <label className="field"><span>Start a squad</span><input id="squad" placeholder="Name it, like The Grind Squad" maxLength={40} value={d.squadName} onChange={e => set({ squadName: e.target.value, inviteCode: "" })} /><span className="hint">You&apos;ll get an invite link to send from the Board tab. Leave it empty to do this later.</span></label>
      <label className="field"><span>Or join with an invite code</span><input id="invitecode" placeholder="The code from your friend's invite" autoCapitalize="none" maxLength={16} value={d.inviteCode ?? ""} onChange={e => set({ inviteCode: e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ""), squadName: "" })} /></label>
    </>);
    foot = <button type="button" className="btn block" onClick={finish} disabled={busy}>{busy ? "Setting you up…" : "Start clocking"}</button>;
  }

  return (
    <div className="auth">
      <div className="authcard">
        {steps}
        {back}
        {body}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="foot">{foot}</div>
      </div>
    </div>
  );
}
