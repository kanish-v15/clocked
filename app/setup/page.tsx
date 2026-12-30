import { redirect } from "next/navigation";
import Setup from "@/components/Setup";
import { invitePreview } from "@/lib/invite";
import { currentUser, supabaseConfigured } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  if (!supabaseConfigured()) redirect("/");
  const { user, profile } = await currentUser();
  if (!user) redirect("/");
  if (profile?.setup_done) redirect("/home");
  if (!profile?.adult_at) redirect("/");
  return <Setup invite={await invitePreview()} initialName={profile.name} />;
}
