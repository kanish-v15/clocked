import { NextResponse, type NextRequest } from "next/server";
import { INVITE_CODE, INVITE_COOKIE } from "@/lib/invite";
import { currentUser, supabaseConfigured } from "@/lib/supabase-server";

// An invite link: clocked.kanishv.in/j/<code>.
// Signed-in people join straight away. Everyone else keeps the code while they sign up.
export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const clean = code.trim().toLowerCase();
  if (!INVITE_CODE.test(clean) || !supabaseConfigured()) return NextResponse.redirect(new URL("/?invite=bad", req.url));

  const { sb, user, profile } = await currentUser();
  if (user && profile?.setup_done) {
    const { error } = await sb.rpc("join_squad", { p_code: clean });
    const result = !error ? "joined" : error.message.includes("squad_full") ? "full" : "error";
    return NextResponse.redirect(new URL(`/board?invite=${result}`, req.url));
  }

  const res = NextResponse.redirect(new URL("/", req.url));
  res.cookies.set(INVITE_COOKIE, clean, { path: "/", maxAge: 7 * 24 * 60 * 60, sameSite: "lax", httpOnly: true, secure: req.nextUrl.protocol === "https:" });
  return res;
}
