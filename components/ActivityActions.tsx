"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { answerDuelAction, nudgeAction, readActivityAction } from "@/app/play-actions";
import { useToast } from "./Sheet";

export function MarkRead() {
  useEffect(() => { readActivityAction(); }, []);
  return null;
}

export function DuelAnswer({ duelId }: { duelId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const go = async (accept: boolean) => {
    setBusy(true);
    const r = await answerDuelAction(duelId, accept).catch(() => ({ error: "Couldn't answer. Check your connection." }));
    setBusy(false);
    toast.show({ text: r.error ?? (accept ? "Duel on. Most by the debrief wins." : "Turned down. The debrief will mention it.") });
    router.refresh();
  };
  return <span className="row" style={{ display: "flex", gap: 6 }}><button type="button" className="btn sm" disabled={busy} onClick={() => go(true)}>Accept</button><button type="button" className="btn sm ghost" disabled={busy} onClick={() => go(false)}>Decline</button>{toast.view}</span>;
}

export function NudgeButton({ userId, label = "Nudge" }: { userId: string; label?: string }) {
  const toast = useToast();
  const [sent, setSent] = useState(false);
  return (
    <>
      <button type="button" className="btn sm" disabled={sent} onClick={async () => { const r = await nudgeAction(userId).catch(() => ({ error: "Couldn't send. Check your connection." })); if (!r.error) setSent(true); toast.show({ text: r.error ?? "Nudge sent. It just landed on their phone." }); }}>{sent ? "Sent" : label}</button>
      {toast.view}
    </>
  );
}
