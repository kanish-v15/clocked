"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { setToneAction } from "@/app/actions";
import { threadAction, type ChatMsg } from "@/app/feed-actions";
import { markReadAction, raiseGoalAction, sargeAction, sendMessageAction, setMinimumAction } from "@/app/play-actions";
import type { SargeCard } from "@/lib/sarge";
import { HelpCard } from "./ClockIn";
import { useToast } from "./Sheet";
import { Avatar, Icon } from "./ui";

type Person = { name: string; color: string };
const POLL_MS = 4000;
const cardsOf = (c: unknown): SargeCard[] => (Array.isArray(c) ? c : c ? [c] : []) as SargeCard[];

export default function Chat({ thread, kind, myId, people, initial, tone }: { thread: string; kind: "sarge" | "squad" | "dm"; myId: string; people: Record<string, Person>; initial: ChatMsg[]; tone?: "gentle" | "brutal" | null }) {
  const router = useRouter();
  const toast = useToast();
  const [msgs, setMsgs] = useState(initial);
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const [mine, setMine] = useState<string | null>(null);
  const [t, setT] = useState(tone ?? "gentle");
  const end = useRef<HTMLDivElement>(null);

  const pull = useCallback(async () => {
    const all = await threadAction(thread).catch(() => null);
    if (all) setMsgs(all);
  }, [thread]);
  useEffect(() => {
    markReadAction(thread);
    const id = setInterval(() => { if (!document.hidden) pull(); }, POLL_MS);
    return () => clearInterval(id);
  }, [thread, pull]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); markReadAction(thread); }, [msgs.length, typing, thread]);

  async function send(body: string) {
    const v = body.trim();
    if (!v) return;
    setText(""); setMine(v);
    if (kind === "sarge") {
      setTyping(true);
      const r = await sargeAction(v).catch(() => null);
      setTyping(false);
      if (!r) toast.show({ text: "Sarge didn't get that. Check your connection. Taps on Clock in still log." });
      else if (r.error) toast.show({ text: r.error });
      if (r?.logged) router.refresh();
    } else {
      const r = await sendMessageAction(thread, v).catch(() => ({ error: "Couldn't send. Check your connection." }));
      if (r.error) { toast.show({ text: r.error }); setText(v); }
    }
    await pull();
    setMine(null);
  }

  let lastDay = "";
  return (
    <div className="chatpage">
      {kind === "sarge" && (
        <div className="seg" role="group" aria-label="How Sarge talks to you" style={{ margin: "0 14px" }}>
          {(["gentle", "brutal"] as const).map(x => <button key={x} type="button" aria-pressed={t === x} onClick={async () => { setT(x); const r = await setToneAction(x); if (r.error) toast.show({ text: r.error }); else toast.show({ text: x === "brutal" ? "Brutal. Sarge swears now." : "Gentle. Sarge goes easy." }); }}>{x === "gentle" ? "Gentle" : "Brutal"}</button>)}
        </div>
      )}
      <div className="chat" aria-live="polite">
        {msgs.length === 0 && <div className="empty"><b>{kind === "sarge" ? "Tell Sarge what you did" : "Say something"}</b><span>{kind === "sarge" ? 'Try "40 pushups and 2 glasses". Sarge logs it for you.' : "Everyone in this chat gets a notification."}</span></div>}
        {msgs.map(m => {
          const d = new Date(m.at).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
          const sep = d !== lastDay ? <span className="daysep">{d}</span> : null;
          lastDay = d;
          const me = m.kind === "person" && m.sender === myId;
          const who = m.kind === "person" && !me && kind !== "dm" ? people[m.sender ?? ""]?.name ?? "Someone" : m.kind === "coach" ? "Coach" : null;
          const cards = cardsOf(m.card);
          return (
            <div key={m.id} style={{ display: "contents" }}>
              {sep}
              {cards.filter(c => c.type === "logs").flatMap(c => (c as { lines: string[] }).lines).map((l, i) => <span key={i} className="logline">{l}</span>)}
              {who && <span className="msgwho">{who}</span>}
              <div className={`msg ${me ? "me" : m.kind === "person" ? "them" : "sarge"}`}>{m.body}<time>{new Date(m.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</time></div>
              {cards.map((c, i) => c.type === "help" ? <HelpCard key={i} /> : c.type === "minimum" ? (
                <div key={i} className="agent"><span className="lab"><Icon name="sarge" size="xs" />Smallest version</span><p>Make {c.half} {c.unit} of {c.name.toLowerCase()} count as done today.</p><div className="row"><button type="button" className="btn sm" onClick={async () => { const r = await setMinimumAction(c.habitId); toast.show({ text: r.error ?? `Done. ${c.half} ${c.unit} counts today.` }); }}>Do the minimum</button></div></div>
              ) : c.type === "raise" ? (
                <div key={i} className="agent"><span className="lab"><Icon name="sarge" size="xs" />Raise the goal</span><p>{c.name}: {c.to.toLocaleString("en-US")} {c.unit} a day, starting Monday.</p><div className="row"><button type="button" className="btn sm" onClick={async () => { const r = await raiseGoalAction(c.habitId, c.to); toast.show({ text: r.error ?? `Done. ${c.name} goes to ${c.to.toLocaleString("en-US")} a day on Monday.` }); }}>Raise it</button></div></div>
              ) : null)}
            </div>
          );
        })}
        {mine && <div className="msg me pending">{mine}</div>}
        {typing && <div className="typing" aria-label="Sarge is typing"><i /><i /><i /></div>}
        <div ref={end} />
      </div>
      {kind === "sarge" && <div className="qr">{["What's left today?", "Log 20 pushups", "I'm tired", "Give me a plan for tonight"].map(q => <button key={q} type="button" onClick={() => send(q)}>{q}</button>)}</div>}
      <form className="composer" onSubmit={e => { e.preventDefault(); send(text); }}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder={kind === "sarge" ? "Message Sarge" : "Message"} aria-label="Message" maxLength={kind === "sarge" ? 600 : 1200} />
        <button type="submit" className="roundbtn" aria-label="Send" disabled={!text.trim() || typing}><Icon name="msg" /></button>
      </form>
      {toast.view}
    </div>
  );
}

export function ChatAvatar({ p }: { p: Person }) { return <Avatar name={p.name} color={p.color} />; }
