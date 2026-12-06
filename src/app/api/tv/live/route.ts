import { getViewer } from "@/lib/auth";
import { supabasePublicEnv } from "@/lib/config";

export interface TvLiveResponse {
  url: string;
  anonKey: string;
  /** Private Realtime channel for this gym's TV events. */
  topic: string;
  accessToken: string;
}

/**
 * Lets the TV listen to its gym's live check-in channel. Realtime runs in the
 * browser, so this hands the TV (or staff) account its own short-lived access
 * token; nobody else gets one. The token can only do what that account can
 * already do, and the Realtime policy only lets it hear tv:<its gym>.
 */
export async function GET() {
  const noStore = { "Cache-Control": "no-store" };
  const env = supabasePublicEnv();
  const viewer = await getViewer();
  if (!env || viewer.kind !== "signed_in") {
    return Response.json({ error: "Sign in with the TV account." }, { status: 401, headers: noStore });
  }
  const m = viewer.member;
  const allowed = m?.status === "active" && (m.role === "display" || m.role === "staff" || m.role === "admin");
  if (!allowed || !m) {
    return Response.json({ error: "Only the TV account or staff." }, { status: 403, headers: noStore });
  }
  // The proxy has just validated and refreshed this session.
  const { data } = await viewer.supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return Response.json({ error: "Sign in again." }, { status: 401, headers: noStore });

  const body: TvLiveResponse = { url: env.url, anonKey: env.anonKey, topic: `tv:${m.gym_id}`, accessToken: token };
  return Response.json(body, { headers: noStore });
}
