"use client";

import { useEffect, useState } from "react";
import { enablePush, pushState, type PushState } from "@/lib/push-client";
import { Icon } from "./ui";

const TEXT: Record<Exclude<PushState, "on">, string> = {
  off: "Turn on notifications so you get the morning plan, the 8:30 pm call-out and the debrief.",
  blocked: "Notifications for Clocked are blocked in your phone's settings. Turn them on there.",
  "needs-home-screen": "On iPhone, Sarge can only reach you once Clocked is on your Home Screen. Tap Share, then Add to Home Screen.",
  unsupported: "This browser can't show notifications. Use Safari on iPhone or Chrome on Android.",
};

// Shows only when this device can't receive Sarge's messages yet.
export default function NotifCard({ name }: { name: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { pushState().then(setState).catch(() => setState("unsupported")); }, []);
  if (!state || state === "on") return null;
  async function turnOn() {
    setBusy(true); setErr("");
    const r = await enablePush(name);
    setBusy(false);
    if (!r.ok) setErr(r.error ?? "Couldn't turn them on.");
    setState(await pushState().catch(() => "unsupported" as const));
  }
  return (
    <div className="hcard">
      <span className="hi"><Icon name="info" /></span>
      <div>
        <b>Sarge can&apos;t reach you yet</b>
        <p>{TEXT[state]}</p>
        {state === "off" && <div className="row"><button type="button" className="btn sm" onClick={turnOn} disabled={busy}>{busy ? "Turning on…" : "Turn on"}</button></div>}
        {err && <p className="err" style={{ marginTop: 6 }}>{err}</p>}
      </div>
    </div>
  );
}
