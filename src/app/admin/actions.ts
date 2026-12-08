"use server";

import { refresh } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { friendlyDbError, getViewer, isStaff } from "@/lib/auth";
import { isDayKey } from "@/lib/founding";
import { weekKeyOfDay } from "@/lib/rules/time";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The real permission checks live in the Postgres functions
// set_member_status / set_member_role (staff only, same gym, not yourself,
// staff can't change staff). These early checks only give nicer messages.

export async function setMemberStatus(
  memberId: string,
  status: "active" | "deactivated",
): Promise<ActionResult> {
  const viewer = await getViewer();
  if (viewer.kind !== "signed_in" || !isStaff(viewer.member)) {
    return { ok: false, message: "Staff only." };
  }
  if (!UUID_RE.test(memberId) || (status !== "active" && status !== "deactivated")) {
    return { ok: false, message: "Something went wrong. Please refresh." };
  }
  const { error } = await viewer.supabase.rpc("set_member_status", {
    p_member_id: memberId,
    p_status: status,
  });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh();
  return { ok: true, message: "" };
}

export async function setMemberRole(
  memberId: string,
  role: "member" | "staff",
): Promise<ActionResult> {
  const viewer = await getViewer();
  if (viewer.kind !== "signed_in" || viewer.member?.role !== "admin" || !isStaff(viewer.member)) {
    return { ok: false, message: "Admins only." };
  }
  if (!UUID_RE.test(memberId) || (role !== "member" && role !== "staff")) {
    return { ok: false, message: "Something went wrong. Please refresh." };
  }
  const { error } = await viewer.supabase.rpc("set_member_role", {
    p_member_id: memberId,
    p_role: role,
  });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh();
  return { ok: true, message: "" };
}


export async function manualCheckIn(memberId: string, reason: string): Promise<ActionResult> {
  const viewer = await getViewer();
  if (viewer.kind !== "signed_in" || !isStaff(viewer.member)) {
    return { ok: false, message: "Staff only." };
  }
  const why = typeof reason === "string" ? reason.trim().slice(0, 120) : "";
  if (!UUID_RE.test(memberId) || !why) {
    return { ok: false, message: "Pick a reason first." };
  }
  const { data, error } = await viewer.supabase.rpc("manual_check_in", {
    p_member_id: memberId,
    p_reason: why,
  });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh();
  const outcome = (data as { outcome?: string } | null)?.outcome;
  return {
    ok: true,
    message: outcome === "counted" ? "Checked in." : "Already checked in today (saved, not counted twice).",
  };
}

export async function voidCheckIn(checkInId: string, reason: string): Promise<ActionResult> {
  const viewer = await getViewer();
  if (viewer.kind !== "signed_in" || !isStaff(viewer.member)) {
    return { ok: false, message: "Staff only." };
  }
  const why = typeof reason === "string" ? reason.trim().slice(0, 120) : "";
  if (!UUID_RE.test(checkInId) || !why) {
    return { ok: false, message: "Pick a reason first." };
  }
  const { data, error } = await viewer.supabase.rpc("void_check_in", {
    p_check_in_id: checkInId,
    p_reason: why,
  });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh();
  const removed = (data as { xp_removed?: number } | null)?.xp_removed ?? 0;
  return { ok: true, message: removed > 0 ? `Voided. ${removed} XP taken back.` : "Voided." };
}

export async function setMonthlyGoal(goal: number): Promise<ActionResult> {
  const viewer = await getViewer();
  if (viewer.kind !== "signed_in" || !isStaff(viewer.member)) {
    return { ok: false, message: "Staff only." };
  }
  if (!Number.isInteger(goal) || goal < 0 || goal > 100_000) {
    return { ok: false, message: "Enter a whole number from 0 to 100,000." };
  }
  const { error } = await viewer.supabase.rpc("set_monthly_goal", { p_goal: goal });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh();
  return { ok: true, message: "Saved. The TV shows it within a few seconds." };
}

/** Mark (or unmark) the Monday-to-Sunday week that contains `day`. */
export async function setClosureWeek(day: string, closed: boolean, reason: string): Promise<ActionResult> {
  const viewer = await getViewer();
  if (viewer.kind !== "signed_in" || viewer.member?.role !== "admin" || !isStaff(viewer.member)) {
    return { ok: false, message: "Admins only." };
  }
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) {
    return { ok: false, message: "Pick a date." };
  }
  const why = typeof reason === "string" ? reason.trim().slice(0, 80) : "";
  const { error } = await viewer.supabase.rpc("set_closure_week", {
    p_week_start: weekKeyOfDay(day),
    p_closed: closed === true,
    p_reason: why,
  });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh();
  return { ok: true, message: closed ? "Week marked as closed." : "Removed." };
}

/** Admin: the last day (Manila) that new sign-ups still become founding members. */
export async function setFoundingCutoff(lastDay: string): Promise<ActionResult> {
  const viewer = await getViewer();
  if (viewer.kind !== "signed_in" || viewer.member?.role !== "admin" || !isStaff(viewer.member)) {
    return { ok: false, message: "Admins only." };
  }
  if (!isDayKey(lastDay)) return { ok: false, message: "Pick a date." };
  const { error } = await viewer.supabase.rpc("set_founding_cutoff", { p_last_day: lastDay });
  if (error) return { ok: false, message: friendlyDbError(error) };
  refresh();
  return { ok: true, message: "Saved. People who already have the badge keep it." };
}
