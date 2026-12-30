"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { confirmAdult, declineUnder18, whereNext } from "@/app/actions";
import type { InvitePreview } from "@/lib/invite";
import { isIOS, isStandalone } from "@/lib/push-client";
import { browserClient } from "@/lib/supabase-browser";
import { Avatar, Icon } from "./ui";

type Step = "welcome" | "email" | "code" | "age" | "blocked";
const RESEND_WAIT_MS = 60_000; // Supabase allows one new code a minute per email
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const WALL: [string, string, string, string][] = [
  ["blue", "Pushups", "100", "Before 7 am"], ["sun", "Sleep", "7:40", "Hours slept"], ["ink", "Run", "5K", "Before sunrise"],
  ["flare", "Steps", "12K", "Walked it"], ["ink", "Focus", "4:10", "Deep work"], ["blue", "Read", "20", "Pages"],
  ["sun", "Gym", "DONE", "Leg day"], ["blue", "Water", "8/8", "Glasses"], ["flare", "Streak", "63", "Days in a row"],
];

export default function AuthFlow({ startAt, signedInEmail, invite, notice }: { startAt: Step; signedInEmail?: string; invite: InvitePreview | null; notice?: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(startAt);
  const [email, setEmail] = useState(signedInEmail ?? "");
  const [code, setCode] = useState("");
  const [err, setErr] = useState(notice ?? "");
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  const [tries, setTries] = useState(3);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [iosBrowser, setIosBrowser] = useState(false);

  // On iPhone, Home Screen apps keep their own sign-in, separate from Safari's. So people add Clocked first and sign in there.
  useEffect(() => { setIosBrowser(isIOS() && !isStandalone()); }, []);

  useEffect(() => {
    if (step !== "code") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [step]);

  async function sendCode(again = false) {
    const clean = email.trim().toLowerCase();
    if (!EMAIL.test(clean)) { setErr("That doesn't look like an email address."); return; }
    setBusy(true); setErr("");
    const { error } = await browserClient().auth.signInWithOtp({ email: clean, options: { shouldCreateUser: true } });
    setBusy(false);
    if (error) {
      setErr(error.status === 429 ? "Too many codes asked for. Wait a minute and try again." : "Couldn't send a code to that address. Check it and try again.");
      return;
    }
    setEmail(clean); setCode(""); setTries(3); setResendAt(Date.now() + RESEND_WAIT_MS); setStep("code");
    if (again) setErr("New code sent. The old one no longer works.");
  }

  async function verify(token: string) {
    if (tries <= 0) { setErr("Too many tries. Send a new code."); return; }
    setBusy(true); setErr("");
    const { error } = await browserClient().auth.verifyOtp({ email, token, type: "email" });
    if (error) {
      setBusy(false);
      const left = tries - 1;
      setTries(left); setCode(""); setBad(true); setTimeout(() => setBad(false), 400);
      setErr(left > 0 ? `That code doesn't match, or it has expired. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many tries. Send a new code.");
      return;
    }
    const next = await whereNext();
    setBusy(false);
    if (next === "home") router.replace("/home");
    else if (next === "setup") router.replace("/setup");
    else setStep("age");
  }

  async function adult(yes: boolean) {
    setBusy(true); setErr("");
    if (yes) {
      const r = await confirmAdult(); // moves on to setup when it works
      if (r?.error) { setErr(r.error); setBusy(false); }
      return;
    }
    await declineUnder18();
    setBusy(false); setEmail(""); setStep("blocked");
  }

  const back = (to: Step) => (
    <button type="button" className="back" onClick={() => { setErr(""); setStep(to); }} aria-label="Back"><Icon name="back" /></button>
  );

  if (step === "welcome") {
    return (
      <div className="welcome">
        <div className="wall" aria-hidden="true">
          {WALL.map(([s, l, b, w], i) => (
            <div key={i}><div className={`card-media ${s}`}><span className="cm-t">{l}</span><div><div className="cm-big">{b}</div><div className="cm-what">{w}</div></div></div></div>
          ))}
        </div>
        <div className="fade" />
        <div className="wbody">
          <div className="mark">Clocked</div>
          <p className="tag">Clock in your day. Skip it, and your friends&apos; coaches have you clocked.</p>
          {invite && (
            <div className="invite">
              <Avatar name={invite.captainName} color="#ffd23f" />
              <div><b>{invite.captainName} invited you</b>{invite.members >= 5 ? `${invite.squadName} is full right now. You can still sign up and start your own squad.` : `to ${invite.squadName} · ${invite.members} of 5`}</div>
            </div>
          )}
          {err && <p className="err" role="status" style={{ color: "#ffd23f" }}>{err}</p>}
          {iosBrowser ? (
            <>
              <div className="invite" style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}>
                <b>First, add Clocked to your Home Screen</b>
                <span>Tap Share in Safari, then Add to Home Screen. Open Clocked from there and sign in. Sarge can only reach you from the Home Screen.</span>
                {invite && <span>When setup asks, type your invite code: <b style={{ display: "inline", fontFamily: "var(--mono)" }}>{invite.code}</b></span>}
              </div>
              <button type="button" className="link" style={{ color: "#fff", alignSelf: "center" }} onClick={() => { setErr(""); setStep("email"); }}>Sign in here instead</button>
            </>
          ) : (
            <button type="button" className="btn block" onClick={() => { setErr(""); setStep("email"); }}>Continue with email</button>
          )}
          <p className="legal">For adults only. By continuing you agree to the Terms and the Privacy Policy.</p>
        </div>
      </div>
    );
  }

  if (step === "email") {
    return (
      <div className="auth">
        <form className="authcard" onSubmit={e => { e.preventDefault(); sendCode(); }}>
          {back("welcome")}
          <h2>What&apos;s your email?</h2>
          <p className="lead">We&apos;ll send you a 6-digit code. There&apos;s no password to forget.</p>
          <label className="field">
            <span className="sr-only">Email</span>
            <input id="email" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} autoFocus />
          </label>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="foot"><button type="submit" className="btn block" disabled={busy}>{busy ? "Sending…" : "Send my code"}</button></div>
        </form>
      </div>
    );
  }

  if (step === "code") {
    const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
    return (
      <div className="auth">
        <form className="authcard" onSubmit={e => { e.preventDefault(); if (code.length === 6) verify(code); }}>
          {back("email")}
          <h2>Enter your code</h2>
          <p className="lead">Sent to <b>{email}</b>. It works for 10 minutes. Check your spam folder if it isn&apos;t there.</p>
          <label className="codewrap">
            <span className="sr-only">6-digit code</span>
            <div className={`codeboxes${bad ? " bad" : ""}`} aria-hidden="true">
              {[0, 1, 2, 3, 4, 5].map(i => <span key={i} className={i === code.length ? "cur" : ""}>{code[i] ?? ""}</span>)}
            </div>
            <input
              id="code" className="codefill" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} autoFocus disabled={busy}
              onChange={e => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); setCode(v); if (v.length === 6) verify(v); }}
            />
          </label>
          {err && <p className={err.startsWith("New code") ? "lead" : "err"} role="alert">{err}</p>}
          <div className="foot">
            <button type="submit" className="btn block" disabled={code.length !== 6 || busy}>{busy ? "Checking…" : "Continue"}</button>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              {wait > 0 ? <span className="muted" style={{ fontSize: 13.5 }}>Send a new code in 0:{String(wait).padStart(2, "0")}</span> : <button type="button" className="link" onClick={() => sendCode(true)} disabled={busy}>Send a new code</button>}
              <button type="button" className="link muted" onClick={() => { setErr(""); setStep("email"); }}>Use a different email</button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  if (step === "age") {
    return (
      <div className="auth">
        <div className="authcard">
          <h2>Are you 18 or older?</h2>
          <p className="lead">Clocked is for adults. Sarge can swear, and some challenges get intense.</p>
          <div className="choice">
            <button type="button" onClick={() => adult(true)} disabled={busy}><b>Yes</b><small>I&apos;m 18 or older</small></button>
            <button type="button" onClick={() => adult(false)} disabled={busy}><b>No</b><small>I&apos;m under 18</small></button>
          </div>
          {err && <p className="err" role="alert">{err}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="auth">
      <div className="authcard blocked">
        <div className="big">18+</div>
        <h2>Clocked is for adults</h2>
        <p className="lead">Come back when you&apos;re 18. We&apos;ve deleted your email and your account.</p>
        <div className="foot" style={{ width: "100%" }}>
          <button type="button" className="btn block ghost" onClick={() => { setErr(""); setStep("email"); }}>Use a different email</button>
        </div>
      </div>
    </div>
  );
}
