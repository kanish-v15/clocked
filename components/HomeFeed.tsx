"use client";

import type { FeedPost } from "@/lib/feed";
import PostCard from "./PostCard";
import { useToast } from "./Sheet";

export default function HomeFeed({ posts, when, join }: { posts: FeedPost[]; when: Record<string, string>; join?: string }) {
  const toast = useToast();
  return (
    <div className="feed">
      {posts.map(p => <PostCard key={p.id} post={p} when={when[p.id] ?? ""} onToast={t => toast.show({ text: t })} join={join} />)}
      {toast.view}
    </div>
  );
}
