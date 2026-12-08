/** Display name until the gym picks a real one. */
export const APP_NAME = "Fitness Lab";
/** The gym's Facebook username, on the share card so posts can tag it. */
export const GYM_FB_HANDLE = "@fitnesslabgoa";

/**
 * Public Supabase settings. Both are safe in the browser (RLS protects the
 * data); they come from Vercel / .env.local, never from the repo.
 */
export function supabasePublicEnv(): { url: string; anonKey: string } | null {
  const url = supabaseOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  return url && anonKey ? { url, anonKey } : null;
}

/**
 * The project address only, e.g. https://abc.supabase.co. Forgives a pasted
 * "/rest/v1", a trailing slash or spaces, which otherwise send Google sign-in
 * to a Supabase page that answers "No API key found in request".
 */
export function supabaseOrigin(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/**
 * Sign-in cookies. The app only talks to Supabase from the server, so the
 * browser's JavaScript never needs the tokens: httpOnly keeps them away from
 * any injected script. Secure (HTTPS only) everywhere except local dev.
 */
export const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};
