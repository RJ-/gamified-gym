import { createClient } from "@supabase/supabase-js";
import { connection } from "next/server";
import { supabasePublicEnv } from "@/lib/config";

/**
 * Setup check: open /api/health on a deployment to see whether the Supabase
 * keys are set, the schema is there and signed-out visitors can't read it.
 * Reveals no data.
 */
export async function GET() {
  await connection();
  const env = supabasePublicEnv();
  if (!env) {
    return Response.json({
      ok: false,
      supabase: "not_configured",
      hint: "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel, then redeploy.",
    });
  }

  const supabase = createClient(env.url, env.anonKey, {
    auth: { persistSession: false },
  });
  // Signed out (the anon key) may not read gyms at all, so "permission denied"
  // (42501) is the healthy answer: the table exists and is locked down.
  const { error } = await supabase.from("gyms").select("id").limit(1);
  if (!error) {
    return Response.json({
      ok: false,
      supabase: "anon_can_read",
      hint: "The signed-out key can read the gyms table. Run every file in supabase/migrations/ in order.",
    });
  }
  if (error.code !== "42501") {
    return Response.json({
      ok: false,
      supabase: "schema_missing_or_unreachable",
      hint: "Run supabase/migrations/*.sql in the Supabase SQL editor.",
    });
  }
  return Response.json({ ok: true, supabase: "connected" });
}
