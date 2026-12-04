import { friendlyDbError } from "@/lib/auth";
import type { CheckInOutcome, CheckInResponse } from "@/lib/checkin/outcome";
import { createSupabaseServer } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OUTCOMES: CheckInOutcome[] = ["counted", "already_counted", "invalid_code", "expired", "not_active"];

/**
 * A member's phone sends a scanned TV code here, right away or later from its
 * offline queue. A plain route (not a Server Action) so a page saved hours ago
 * can still call it after a new deploy. Postgres does every check.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return reply({ ok: false, reason: "error", message: "Wrong site." }, 403);
  }

  let body: { code?: unknown; clientRef?: unknown };
  try {
    body = await request.json();
  } catch {
    return reply({ ok: false, reason: "error", message: "Bad request." }, 400);
  }
  const code = typeof body.code === "string" ? body.code.slice(0, 40) : "";
  const clientRef = typeof body.clientRef === "string" ? body.clientRef : "";
  if (!UUID_RE.test(clientRef)) {
    return reply({ ok: false, reason: "error", message: "Bad request." }, 400);
  }

  const supabase = await createSupabaseServer();
  if (!supabase) return reply({ ok: false, reason: "error", message: "App not set up." }, 503);
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) {
    return reply({ ok: false, reason: "signed_out", message: "Sign in to send your check-in." }, 401);
  }

  const { data, error } = await supabase.rpc("check_in_with_code", {
    p_code: code,
    p_client_ref: clientRef,
  });
  if (error) {
    const notJoined = error.code === "P0001" && /join the gym/i.test(error.message);
    return reply(
      { ok: false, reason: notJoined ? "not_joined" : "error", message: friendlyDbError(error) },
      notJoined ? 403 : 500,
    );
  }
  const outcome = (data as { outcome?: string; day?: string } | null)?.outcome as CheckInOutcome;
  if (!OUTCOMES.includes(outcome)) {
    return reply({ ok: false, reason: "error", message: "Something went wrong." }, 500);
  }
  return reply({ ok: true, outcome, day: (data as { day?: string }).day });
}

function reply(body: CheckInResponse, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
