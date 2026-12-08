import type { getViewer, Member } from "@/lib/auth";
import {
  currentStreak,
  levelFor,
  totalXp,
  weeklyProgress,
  type CheckInRecord,
} from "@/lib/rules";

type SignedInSupabase = Extract<Awaited<ReturnType<typeof getViewer>>, { kind: "signed_in" }>["supabase"];

export interface XpRow {
  amount: number;
  kind: "check_in" | "weekly_bonus" | "adjustment";
  ref: string | null;
  reason: string | null;
  created_at: string;
}

/**
 * A member's own numbers, read through RLS (only their rows come back): the
 * home page and the share card show the same streak, XP and level.
 */
export async function loadMemberStats(supabase: SignedInSupabase, member: Member, now = new Date()) {
  const [checkInsRes, xpRes, closuresRes] = await Promise.all([
    supabase
      .from("check_ins")
      .select("checked_in_at")
      .eq("counted", true)
      .is("voided_at", null)
      .order("checked_in_at", { ascending: false })
      .limit(800),
    supabase
      .from("xp_ledger")
      .select("amount, kind, ref, reason, created_at")
      .order("created_at", { ascending: false }),
    supabase.from("closure_weeks").select("week_start"),
  ]);

  const checkIns: CheckInRecord[] = (checkInsRes.data ?? []).map((r) => ({
    at: new Date(r.checked_in_at as string),
  }));
  const progress = weeklyProgress({ checkIns, weeklyTarget: member.weekly_target, now });
  const streak = currentStreak({
    checkIns,
    weeklyTarget: member.weekly_target,
    closureWeeks: (closuresRes.data ?? []).map((r) => r.week_start as string),
    joinedAt: new Date(member.created_at),
    now,
  });
  const ledger = (xpRes.data ?? []) as XpRow[];
  const xp = totalXp(ledger);
  return { checkIns, progress, streak, ledger, xp, level: levelFor(xp) };
}
