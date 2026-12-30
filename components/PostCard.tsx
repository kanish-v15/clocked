"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { deletePostAction, respectAction, saveAction } from "@/app/play-actions";
import type { FeedPost } from "@/lib/feed";
import { rankName } from "@/lib/logic";
import { shareCard } from "@/lib/story-image";
import CardMedia from "./CardMedia";
import { Sheet } from "./Sheet";
import { Avatar, Icon } from "./ui";

export default function PostCard({ post, when, onToast, join }: { post: FeedPost; when: string; onToast: (t: string) => void; join?: string }) {
  const [respected, setRespected] = useState(post.respected);
  const [count, setCount] = useState(post.respect);
  const [saved, setSaved] = useState(post.saved);
  const [pop, setPop] = useState(0);
  const [menu, setMenu] = useState(false);
  const [gone, setGone] = useState(false);
  const [, start] = useTransition();
  const lastTap = useRef(0);

  if (gone) return null;
  if (post.kind === "debrief" && post.debrief) return <DebriefPost post={post} when={when} />;
  if (!post.user || !post.card) return null;

  function toggle(on: boolean) {
    if (on === respected) return;
    setRespected(on);
    setCount(c => c + (on ? 1 : -1));
    start(async () => {
      const r = await respectAction(post.id, on);
      if (r.error) { setRespected(!on); setCount(c => c + (on ? -1 : 1)); onToast(r.error); }
      else if (r.count != null) setCount(r.count);
    });
  }
  function tapMedia() {
    const now = Date.now();
    if (now - lastTap.current < 320) { toggle(true); setPop(p => p + 1); }
    lastTap.current = now;
  }
  async function share() {
    const r = await shareCard(post.card!, join);
    if (r === "saved") onToast("Saved the story picture. Post it from Instagram.");
  }

  const coach = post.comments.find(c => c.coach);
  const others = post.comments.filter(c => !c.coach);
  return (
    <article className="post" aria-label={`${post.user.name}'s post`}>
      <div className="p-h">
        <Link href={post.own ? "/profile" : `/u/${post.user.id}`} aria-label={post.user.name}><Avatar name={post.user.name} color={post.user.color} /></Link>
        <Link className="who" href={post.own ? "/profile" : `/u/${post.user.id}`}>
          <b>{post.user.handle ?? post.user.name}</b>
          <small>{post.card.label} · {rankName(post.user.rank)} · {when}</small>
        </Link>
        <button type="button" className="iconbtn" aria-label="More" onClick={() => setMenu(true)}><Icon name="more" /></button>
      </div>
      <div className="media" onClick={tapMedia} role="img" aria-label={`${post.card.label}: ${post.card.big} ${post.card.what}`}>
        {post.photoUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={post.photoUrl} alt="" />
            <span className="ptag"><Icon name="clock" size="xs" />{post.card.big} {post.card.what.toUpperCase()}</span>
          </>
        ) : <CardMedia card={post.card} />}
        {pop > 0 && <div className="pop" key={pop}><Icon name="respectF" /></div>}
      </div>
      <div className="p-acts">
        <button type="button" className={`iconbtn${respected ? " on" : ""}`} aria-pressed={respected} aria-label="Respect" onClick={() => toggle(!respected)}><Icon name={respected ? "respectF" : "respect"} /></button>
        <Link className="iconbtn" href={`/p/${post.id}`} aria-label="Comments"><Icon name="comment" /></Link>
        <button type="button" className="iconbtn" aria-label="Share to your story" onClick={share}><Icon name="share" /></button>
        <span />
        <button type="button" className="iconbtn" aria-pressed={saved} aria-label={saved ? "Saved" : "Save"} onClick={async () => { setSaved(!saved); const r = await saveAction(post.id, !saved); if (r.error) { setSaved(saved); onToast(r.error); } else onToast(saved ? "Removed from saved." : "Saved. Find it on your profile."); }}><Icon name={saved ? "saveF" : "save"} /></button>
      </div>
      <div className="p-body">
        {count > 0 && <span className="likes">{count} respect</span>}
        {post.caption && <span className="cap"><b>{post.user.handle ?? post.user.name}</b>{post.caption}</span>}
        {coach && <span className="coachline"><span className="cs"><Icon name="sarge" /></span><span><b>{coach.name}</b> {coach.body}</span></span>}
        {others.map(c => <span key={c.id} className="cmt"><b>{c.name}</b>{c.body}</span>)}
        {post.commentCount > post.comments.length && <Link className="more" href={`/p/${post.id}`}>View all {post.commentCount} comments</Link>}
        {post.commentCount === 0 && <Link className="more" href={`/p/${post.id}`}>Add a comment</Link>}
      </div>
      {menu && (
        <Sheet label="Post options" onClose={() => setMenu(false)}>
          <div className="list">
            <button type="button" className="lrow" onClick={() => { setMenu(false); share(); }}><span><b>Share to Instagram story</b><small>Only the card goes out, never a photo</small></span></button>
            <Link className="lrow" href={`/p/${post.id}`}><span><b>Open post</b></span></Link>
            {post.own && <button type="button" className="lrow danger" onClick={() => { setMenu(false); start(async () => { const r = await deletePostAction(post.id); if (r.error) onToast(r.error); else { setGone(true); onToast("Post deleted."); } }); }}><span><b>Delete post</b><small>The habit stays clocked</small></span></button>}
          </div>
          <button type="button" className="textbtn" onClick={() => setMenu(false)}>Cancel</button>
        </Sheet>
      )}
    </article>
  );
}

function DebriefPost({ post, when }: { post: FeedPost; when: string }) {
  const d = post.debrief!;
  return (
    <Link className="spost" href={`/debrief/${d.id}`}>
      <div className="debriefpost">
        <span className="lab">The debrief · {when}{d.chal ? ` · ${d.chal}` : ""}</span>
        <h4>{d.headline}</h4>
        <div className="row"><span className="faces">{d.faces.map((f, i) => <Avatar key={i} name={f.name} color={f.color} />)}</span></div>
        <span style={{ fontSize: 13.5 }}>{d.mvp ? `MVP: ${d.mvp}. ` : ""}{d.slack ? `Slacker: ${d.slack}. ` : ""}Health {d.health} ({d.delta > 0 ? "+" : ""}{d.delta}).</span>
        <span className="btn sun sm" style={{ alignSelf: "flex-start" }}>Watch the debrief</span>
      </div>
    </Link>
  );
}
