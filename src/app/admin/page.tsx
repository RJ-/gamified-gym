import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getViewer, isStaff, type Member } from "@/lib/auth";
import { APP_NAME } from "@/lib/config";
import { addWeeks, dayKey, monthKey, weekKey } from "@/lib/rules/time";
import { CheckInList, ClosureWeeks, FoundingCutoff, MonthlyGoalForm, type CheckInRow, type ClosureRow } from "./admin-tools";
import { foundingWindow } from "@/lib/founding";
import { lastSevenDays, trialSummary, type FailureOutcome, type TrialCheckIn } from "@/lib/trial";
import { MemberList } from "./member-list";
import { TrialCard } from "./trial-card";
import { Brand } from "@/components/brand";

export const metadata: Metadata = { title: `${APP_NAME} · Admin` };

export default function AdminPage() {
  return (
    <main className="page page-wide">
      <Brand />
      <h1>Staff admin</h1>
      <Suspense fallback={<div className="card muted">Loading...</div>}>
        <Admin />
      </Suspense>
      <nav className="nav">
        <Link href="/">Member app</Link>
        <Link href="/tv">TV screen</Link>
        <Link href="/poster">Poster</Link>
        <Link href="/how">How it works</Link>
        <Link href="/api/health">Setup check</Link>
      </nav>
    </main>
  );
}

async function Admin() {
  const viewer = await getViewer();
  if (viewer.kind !== "signed_in") {
    return (
      <div className="card">
        Staff only. <Link href="/login">Sign in</Link> with your staff account.
      </div>
    );
  }
  if (!isStaff(viewer.member)) {
    return <div className="card">Staff only. Ask the gym owner to give your account staff access.</div>;
  }

  // RLS: active staff see every member and check-in of their own gym, nobody else's.
  const now = new Date();
  const today = dayKey(now);
  const since = dayKey(new Date(now.getTime() - 2 * 86_400_000));
  const me = viewer.member!; // isStaff() checked it
  const isAdmin = me.role === "admin";
  const week = lastSevenDays(now);
  const [{ data, error }, todayRes, recentRes, gymRes, monthRes, closuresRes, weekRes, failRes] = await Promise.all([
    viewer.supabase
      .from("members")
      .select("id, full_name, nickname, role, status, founding_member, photo_id, created_at")
      .order("created_at", { ascending: false }),
    viewer.supabase
      .from("check_ins")
      .select("member_id")
      .eq("day_key", today)
      .eq("counted", true)
      .is("voided_at", null),
    viewer.supabase
      .from("check_ins")
      .select("id, member_id, checked_in_at, day_key, counted, method, manual_reason, voided_at, void_reason")
      .gte("day_key", since)
      .order("checked_in_at", { ascending: false })
      .limit(200),
    viewer.supabase.from("gyms").select("monthly_visit_goal, founding_until").eq("id", me.gym_id).maybeSingle(),
    viewer.supabase
      .from("check_ins")
      .select("id", { count: "exact", head: true })
      .gte("day_key", `${monthKey(now)}-01`)
      .eq("counted", true)
      .is("voided_at", null),
    viewer.supabase
      .from("closure_weeks")
      .select("week_start, reason")
      .gte("week_start", addWeeks(weekKey(now), -8))
      .order("week_start"),
    viewer.supabase
      .from("check_ins")
      .select("day_key, method, manual_reason, counted, voided_at")
      .gte("day_key", week[0])
      .limit(5000),
    viewer.supabase
      .from("scan_failures")
      .select("outcome")
      .gte("created_at", `${week[0]}T00:00:00+08:00`)
      .limit(5000),
  ]);
  if (error) return <div className="card error">Couldn&apos;t load members. Please refresh.</div>;

  const rows = (data ?? []) as Pick<
    Member,
    "id" | "full_name" | "nickname" | "role" | "status" | "founding_member" | "photo_id" | "created_at"
  >[];
  const founding = foundingWindow((gymRes.data?.founding_until as string | null) ?? null, now);
  const founders = rows.filter((m) => m.founding_member && m.role !== "display").length;
  const names = new Map(rows.map((m) => [m.id, m.full_name || m.nickname || "(no name)"]));
  const recent = (recentRes.data ?? []).map((c) => ({ ...c, name: names.get(c.member_id) ?? "(deleted)" })) as CheckInRow[];
  const inToday = (todayRes.data ?? []).map((r) => r.member_id as string);
  return (
    <>
      <p className="muted small">
        {inToday.length} checked in today. No phone or data? Tap <b>Check in</b> next to the member.
      </p>
      <MemberList members={rows} myId={viewer.userId} isAdmin={isAdmin} inToday={inToday} />
      <CheckInList rows={recent} />
      <TrialCard
        s={trialSummary({
          checkIns: (weekRes.data ?? []) as TrialCheckIn[],
          failures: (failRes.data ?? []) as { outcome: FailureOutcome }[],
          now,
        })}
      />
      <MonthlyGoalForm goal={gymRes.data?.monthly_visit_goal ?? 0} monthCount={monthRes.count ?? 0} />
      {isAdmin && <ClosureWeeks rows={(closuresRes.data ?? []) as ClosureRow[]} />}
      {isAdmin && <FoundingCutoff lastDay={founding.lastDay} open={founding.open} founders={founders} />}
    </>
  );
}
