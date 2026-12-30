import { redirect } from "next/navigation";
import AuthFlow from "@/components/AuthFlow";
import { invitePreview } from "@/lib/invite";
import { currentUser, supabaseConfigured } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

// The front door. Signed-out people see sign-in. Signed-in people go to setup or Home.
export default async function Start({ searchParams }: { searchParams: Promise<{ deleted?: string; invite?: string }> }) {
  if (!supabaseConfigured()) {
    return (
      <div className="auth"><div className="authcard"><h2>Almost ready</h2><p className="lead">Clocked isn&apos;t connected to its database yet. Add the Supabase settings in Vercel, then redeploy. The notification test is at /push-test.</p></div></div>
    );
  }
  const params = await searchParams;
  const { user, profile } = await currentUser();
  const invite = await invitePreview();
  if (user) {
    if (profile?.setup_done) redirect("/home");
    if (profile?.adult_at) redirect("/setup");
    return <AuthFlow startAt="age" signedInEmail={user.email ?? ""} invite={invite} />;
  }
  const notice = params.deleted ? "Your account is deleted." : params.invite === "bad" ? "That invite link doesn't work. Ask for a new one." : undefined;
  return <AuthFlow startAt="welcome" invite={invite} notice={notice} />;
}
