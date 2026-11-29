"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase/server";

/**
 * This site's own address, for the sign-in return link. Next.js already
 * rejects Server Actions whose Origin doesn't match the Host, and Supabase
 * only accepts return links listed under Auth > URL Configuration.
 */
async function siteOrigin(): Promise<string | null> {
  const h = await headers();
  const origin = h.get("origin");
  if (origin && /^https?:\/\/[^/]+$/.test(origin)) return origin;
  return null;
}

/** Google is the only way to sign in (and sign up). */
export async function signInWithGoogle(): Promise<void> {
  const supabase = await createSupabaseServer();
  const origin = await siteOrigin();
  if (!supabase || !origin) redirect("/login?error=not_configured");

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback`,
      // Let people with several Google accounts pick the right one.
      queryParams: { prompt: "select_account" },
    },
  });
  if (error || !data.url) redirect("/login?error=google");
  redirect(data.url);
}

export async function signOut(): Promise<void> {
  const supabase = await createSupabaseServer();
  await supabase?.auth.signOut();
  redirect("/");
}
