import { friendlyDbError } from "@/lib/auth";
import { photoIdOrNull } from "@/lib/photo";
import { monthlyGoalProgress, topStreaks, topVisitorsThisWeek, type TvStreaker } from "@/lib/rules/streak";
import { createSupabaseServer } from "@/lib/supabase/server";

export interface TvDashboardResponse {
  gymName: string;
  todayCount: number;
  monthCount: number;
  monthlyGoal: number;
  goalPercent: number;
  goalMet: boolean;
  topStreaks: { name: string; weeks: number; founding: boolean; photo: string | null }[];
  /** Most visits in the current Monday-to-Sunday week (opted-in members only). */
  topVisitors: { name: string; visits: number; founding: boolean; photo: string | null; xp: number | null }[];
}

const TOP_STREAKS = 5;
const TOP_VISITORS = 5;

interface DashboardRow {
  gym_name: string;
  today_count: number;
  month_count: number;
  monthly_goal: number;
  closure_weeks: string[];
  streakers: { name: string; founding?: boolean; photo?: string | null; xp?: number; weekly_target: number; joined_at: string; days: string[] }[];
}

/**
 * Everything the TV shows besides the QR code. get_tv_dashboard() lets only
 * the TV account and active staff in; the check-in days of opted-in members
 * stay on the server and only the top streaks and top weekly visitors go to
 * the TV.
 */
export async function GET() {
  const noStore = { "Cache-Control": "no-store" };
  const supabase = await createSupabaseServer();
  if (!supabase) return Response.json({ error: "App not set up." }, { status: 503, headers: noStore });

  const { data, error } = await supabase.rpc("get_tv_dashboard");
  if (error || !data) {
    return Response.json({ error: friendlyDbError(error) }, { status: 403, headers: noStore });
  }
  const d = data as DashboardRow;
  const members: TvStreaker[] = d.streakers.map((s) => ({
    name: s.name,
    founding: s.founding === true,
    photo: photoIdOrNull(s.photo),
    // Missing until the 20261210 migration runs; the TV then just hides XP.
    xp: typeof s.xp === "number" ? s.xp : null,
    weeklyTarget: s.weekly_target,
    joinedAt: new Date(s.joined_at),
    days: s.days,
  }));
  const now = new Date();
  const goal = monthlyGoalProgress(d.month_count, d.monthly_goal);
  const body: TvDashboardResponse = {
    gymName: d.gym_name,
    todayCount: d.today_count,
    monthCount: d.month_count,
    monthlyGoal: d.monthly_goal,
    goalPercent: goal.percent,
    goalMet: goal.met,
    topStreaks: topStreaks({ members, closureWeeks: d.closure_weeks, now, limit: TOP_STREAKS }),
    topVisitors: topVisitorsThisWeek({ members, now, limit: TOP_VISITORS }),
  };
  return Response.json(body, { headers: noStore });
}
