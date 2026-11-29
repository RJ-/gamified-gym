import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/validation";

/**
 * Where Google sign-in lands. Supabase sends `?code=` (PKCE), which only
 * works in the browser that started the sign-in, so a stolen link is useless.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const next = safeNextPath(url.searchParams.get("next"));
  const fail = (reason: string) =>
    NextResponse.redirect(new URL(`/login?error=${reason}`, url.origin));

  const supabase = await createSupabaseServer();
  if (!supabase) return fail("not_configured");

  const code = url.searchParams.get("code");
  if (!code) return fail(url.searchParams.get("error") ? "cancelled" : "link");

  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return fail("link");

  return NextResponse.redirect(new URL(next, url.origin));
}
