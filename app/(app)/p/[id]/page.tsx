import Link from "next/link";
import PostThread from "@/components/PostThread";
import { Icon } from "@/components/ui";
import { ago, loadFeed } from "@/lib/feed";
import { currentUser } from "@/lib/supabase-server";

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, profile } = await currentUser();
  if (!user || !profile) return null;
  const [post] = /^[0-9a-f-]{36}$/.test(id) ? await loadFeed(user.id, { postId: id, allComments: true, limit: 1 }) : [];
  return (
    <div className="center">
      <div className="tbar"><span className="ttl"><Link className="iconbtn" href="/home" aria-label="Back"><Icon name="back" /></Link><b>Post</b></span></div>
      {post ? <PostThread post={post} when={ago(post.createdAt)} myName={profile.handle ?? profile.name} /> : <div className="empty"><b>This post is gone</b><span>It was deleted, or it belongs to a squad you're not in.</span><Link className="btn" href="/home">Back to Home</Link></div>}
    </div>
  );
}
