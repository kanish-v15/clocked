"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { commentAction } from "@/app/play-actions";
import type { FeedPost } from "@/lib/feed";
import PostCard from "./PostCard";
import { useToast } from "./Sheet";
import { Icon } from "./ui";

export default function PostThread({ post, when, myName }: { post: FeedPost; when: string; myName: string }) {
  const router = useRouter();
  const toast = useToast();
  const [list, setList] = useState(post.comments);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    const r = await commentAction(post.id, body).catch(() => ({ error: "Couldn't send. Check your connection." }));
    setBusy(false);
    if (r.error) return toast.show({ text: r.error });
    setList(l => [...l, { id: "id" in r && r.id ? r.id : String(Date.now()), name: myName, body, coach: false }]);
    setText("");
    router.refresh();
  }
  return (
    <>
      <PostCard post={{ ...post, comments: [], commentCount: 0 }} when={when} onToast={t => toast.show({ text: t })} />
      <div className="p-body" style={{ gap: 10, paddingBottom: 12 }}>
        {list.length === 0 && <span className="muted">No comments yet. Say something.</span>}
        {list.map(c => c.coach
          ? <span key={c.id} className="coachline"><span className="cs"><Icon name="sarge" /></span><span><b>{c.name}</b> {c.body}</span></span>
          : <span key={c.id} className="cmt"><b>{c.name}</b>{c.body}</span>)}
      </div>
      <form className="composer" onSubmit={send}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder="Add a comment" aria-label="Add a comment" maxLength={300} />
        <button type="submit" className="roundbtn" aria-label="Send" disabled={!text.trim() || busy}><Icon name="msg" /></button>
      </form>
      {toast.view}
    </>
  );
}
