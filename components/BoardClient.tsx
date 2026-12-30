"use client";

import { useState, useTransition } from "react";
import { createSquadAction, joinByCodeAction, leaveSquadAction, removeMemberAction } from "@/app/actions";
import { Icon } from "./ui";

export function NoSquad() {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="bsec">
      <div className="h"><b>Start a squad</b></div>
      <p className="muted" style={{ fontSize: 13.5 }}>3 to 5 friends, one shared challenge. Your coaches post a debrief about all of you every night.</p>
      <form style={{ display: "flex", flexDirection: "column", gap: 8 }} onSubmit={e => { e.preventDefault(); start(async () => { const r = await createSquadAction(name || "The Grind Squad"); setErr(r.error ?? ""); }); }}>
        <input className="input" id="sqname" placeholder="Name it, like The Grind Squad" maxLength={40} value={name} onChange={e => setName(e.target.value)} />
        <button type="submit" className="btn block" disabled={pending}>Start it and get the link</button>
      </form>
      <div className="h" style={{ marginTop: 6 }}><b>Got an invite?</b></div>
      <form style={{ display: "flex", gap: 8 }} onSubmit={e => { e.preventDefault(); start(async () => { const r = await joinByCodeAction(code); setErr(r.error ?? ""); }); }}>
        <input className="input" id="joincode" placeholder="Invite code" autoCapitalize="none" maxLength={16} value={code} onChange={e => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ""))} />
        <button type="submit" className="btn" disabled={pending || code.length < 6}>Join</button>
      </form>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}

export function InviteLink({ url, full }: { url: string; full: boolean }) {
  const [copied, setCopied] = useState("");
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied("Invite link copied."); }
    catch { setCopied("Couldn't copy. Press and hold the link to copy it."); }
    setTimeout(() => setCopied(""), 2600);
  }
  async function share() {
    if (navigator.share) { try { await navigator.share({ title: "Join my squad on Clocked", url }); return; } catch { return; } }
    copy();
  }
  if (full) return <p className="muted" style={{ fontSize: 13.5 }}>Your squad is full. Squads stop at 5.</p>;
  return (
    <>
      <div className="linkbox"><span id="invite">{url}</span><button type="button" className="btn sm" onClick={share}>Share</button></div>
      <button type="button" className="link" style={{ alignSelf: "flex-start", fontSize: 13 }} onClick={copy}><Icon name="link" size="xs" /> Copy the link</button>
      {copied && <div className="toast" role="status">{copied}</div>}
    </>
  );
}

export function MemberActions({ memberId, memberName, isCaptain }: { memberId: string; memberName: string; isCaptain: boolean }) {
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  if (!isCaptain) return null;
  if (!ask) return <button type="button" className="btn sm ghost" onClick={() => setAsk(true)}>Remove</button>;
  return (
    <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
      <button type="button" className="btn sm danger" disabled={pending} onClick={() => start(async () => { const r = await removeMemberAction(memberId); setErr(r.error ?? ""); if (!r.error) setAsk(false); })}>Remove {memberName}</button>
      <button type="button" className="btn sm ghost" onClick={() => setAsk(false)}>Keep</button>
      {err && <span className="err">{err}</span>}
    </span>
  );
}

export function LeaveSquad({ squadName }: { squadName: string }) {
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="bsec" style={{ marginBottom: 24 }}>
      {!ask ? (
        <button type="button" className="lrow danger" style={{ padding: "4px 0" }} onClick={() => setAsk(true)}>
          <span><b>Leave {squadName}</b><small>Your streak and posts stay yours.</small></span><Icon name="out" size="s" />
        </button>
      ) : (
        <>
          <b>Leave {squadName}?</b>
          <p className="muted" style={{ fontSize: 13.5 }}>You&apos;ll drop off the board and out of the squad. If you&apos;re the captain, the longest-standing member takes over.</p>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn danger" disabled={pending} onClick={() => start(async () => { const r = await leaveSquadAction(); setErr(r.error ?? ""); })}>Leave squad</button>
            <button type="button" className="btn ghost" onClick={() => setAsk(false)}>Stay</button>
          </div>
          {err && <p className="err">{err}</p>}
        </>
      )}
    </div>
  );
}
