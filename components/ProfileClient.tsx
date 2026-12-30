"use client";

import { useState, useTransition } from "react";
import { deleteAccountAction, setToneAction, signOutAction } from "@/app/actions";
import { Icon } from "./ui";

export function ToneChoice({ tone }: { tone: "gentle" | "brutal" | null }) {
  const [current, setCurrent] = useState(tone);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const pick = (t: "gentle" | "brutal") => {
    const before = current;
    setCurrent(t);
    start(async () => { const r = await setToneAction(t); if (r.error) { setErr(r.error); setCurrent(before); } else setErr(""); });
  };
  return (
    <>
      <div className="choice">
        <button type="button" aria-pressed={current === "gentle"} onClick={() => pick("gentle")} disabled={pending}><b>Gentle</b><small>Kind, steady, no swearing</small></button>
        <button type="button" aria-pressed={current === "brutal"} onClick={() => pick("brutal")} disabled={pending}><b>Brutal</b><small>Swears. Lets nothing slide</small></button>
      </div>
      <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>Hard on effort, never on bodies or food, in both tones.</p>
      {err && <p className="err">{err}</p>}
    </>
  );
}

export function AccountActions({ email }: { email: string }) {
  const [ask, setAsk] = useState(false);
  const [typed, setTyped] = useState("");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="list">
      <div className="lrow"><span><b>Email</b><small>{email}</small></span></div>
      <button type="button" className="lrow" disabled={pending} onClick={() => start(() => signOutAction())}>
        <span><b>Sign out</b><small>Sign back in with a code any time</small></span><Icon name="out" size="s" />
      </button>
      {!ask ? (
        <button type="button" className="lrow danger" onClick={() => setAsk(true)}>
          <span><b>Delete my account</b><small>Removes your profile, habits, posts, photos and squad membership</small></span><Icon name="trash" size="s" />
        </button>
      ) : (
        <div className="lrow" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
          <b style={{ color: "var(--hot)" }}>Delete your account?</b>
          <small>Everything you&apos;ve set up is deleted, and your squad sees that you left. This can&apos;t be undone.</small>
          <label className="field"><span>Type DELETE to confirm</span><input id="confirm" autoCapitalize="characters" autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} /></label>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn danger" disabled={pending || typed.trim().toUpperCase() !== "DELETE"} onClick={() => start(async () => { const r = await deleteAccountAction(typed); if (r?.error) setErr(r.error); })}>Delete forever</button>
            <button type="button" className="btn ghost" onClick={() => { setAsk(false); setTyped(""); }}>Cancel</button>
          </div>
          {err && <p className="err">{err}</p>}
        </div>
      )}
    </div>
  );
}
