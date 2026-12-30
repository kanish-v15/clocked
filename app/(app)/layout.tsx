import { redirect } from "next/navigation";
import TabBar from "@/components/TabBar";
import { currentUser, supabaseConfigured } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

// Every tab needs a signed-in person who has finished setup.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!supabaseConfigured()) redirect("/");
  const { user, profile } = await currentUser();
  if (!user || !profile) redirect("/");
  if (!profile.setup_done) redirect(profile.adult_at ? "/setup" : "/");
  return (
    <div className="shell">
      <main className="main">{children}</main>
      <TabBar name={profile.name} color={profile.color} />
    </div>
  );
}
