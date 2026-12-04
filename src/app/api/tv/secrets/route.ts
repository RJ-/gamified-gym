import { friendlyDbError } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase/server";

export interface TvSecretsResponse {
  serverNow: string;
  secrets: { day: string; secret: string }[];
}

/**
 * The TV's day secrets (today and tomorrow). Only the TV's display account and
 * active staff/admin get them; get_tv_secrets() checks. Never cached.
 */
export async function GET() {
  const noStore = { "Cache-Control": "no-store" };
  const supabase = await createSupabaseServer();
  if (!supabase) return Response.json({ error: "App not set up." }, { status: 503, headers: noStore });

  const { data, error } = await supabase.rpc("get_tv_secrets");
  if (error) {
    return Response.json({ error: friendlyDbError(error) }, { status: 403, headers: noStore });
  }
  const rows = (data ?? []) as { day_key: string; secret: string; server_now: string }[];
  const body: TvSecretsResponse = {
    serverNow: rows[0]?.server_now ?? new Date().toISOString(),
    secrets: rows.map((r) => ({ day: r.day_key, secret: r.secret })),
  };
  return Response.json(body, { headers: noStore });
}
