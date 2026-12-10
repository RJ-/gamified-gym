import { countedDays, type CheckInRecord } from "./checkin";
import { addWeeks, dayKey, weekKey, weekKeyOfDay, type WeekKey } from "./time";

export const DEFAULT_WEEKLY_TARGET = 3;
export const MIN_WEEKLY_TARGET = 2;
export const MAX_WEEKLY_TARGET = 4;

export interface StreakInput {
  checkIns: readonly CheckInRecord[];
  /** Sessions per week the member aims for (2 to 4, default 3). */
  weeklyTarget: number;
  /** Mondays of weeks the gym marked as closed (Holy Week, Christmas). */
  closureWeeks?: readonly WeekKey[];
  /** When the member joined; their first week can't break the streak. */
  joinedAt: Date;
  now: Date;
}

/** Counted sessions per week, keyed by the week's Monday. */
export function sessionsByWeek(
  checkIns: readonly CheckInRecord[],
): Map<WeekKey, number> {
  const weeks = new Map<WeekKey, number>();
  for (const day of countedDays(checkIns)) {
    const w = weekKeyOfDay(day);
    weeks.set(w, (weeks.get(w) ?? 0) + 1);
  }
  return weeks;
}

/** "2 of 3 this week" for the member home screen. */
export function weeklyProgress(input: {
  checkIns: readonly CheckInRecord[];
  weeklyTarget: number;
  now: Date;
}): { done: number; target: number; met: boolean } {
  const done = sessionsByWeek(input.checkIns).get(weekKey(input.now)) ?? 0;
  const target = clampTarget(input.weeklyTarget);
  return { done, target, met: done >= target };
}

/**
 * Streak = consecutive weeks (Monday to Sunday, Manila time) with the weekly
 * target met. Computed from check-ins every time; never stored.
 *
 * Walking back from the current week:
 * - The current week adds 1 once the target is met, and never breaks the
 *   streak while it is still in progress.
 * - A closure week is skipped: it neither adds to nor breaks the streak.
 * - The member's first (usually partial) week adds 1 if met and is skipped
 *   if not, so joining on a Friday doesn't cost anything.
 * - Any other week below target ends the streak.
 */
export function currentStreak(input: StreakInput): number {
  const target = clampTarget(input.weeklyTarget);
  const perWeek = sessionsByWeek(input.checkIns);
  const closed = new Set(input.closureWeeks ?? []);
  const thisWeek = weekKey(input.now);
  const firstWeek = weekKey(input.joinedAt);

  let streak = 0;
  for (let w = thisWeek; w >= firstWeek; w = addWeeks(w, -1)) {
    const met = (perWeek.get(w) ?? 0) >= target;
    if (met) {
      streak += 1;
    } else if (w === thisWeek || w === firstWeek || closed.has(w)) {
      continue;
    } else {
      break;
    }
  }
  return streak;
}

/** Keeps a stored weekly target inside the allowed 2 to 4 range. */
export function clampTarget(target: number): number {
  if (!Number.isFinite(target)) return DEFAULT_WEEKLY_TARGET;
  return Math.min(MAX_WEEKLY_TARGET, Math.max(MIN_WEEKLY_TARGET, Math.round(target)));
}

export interface WeekStripDay {
  day: string;
  /** Mon, Tue, ... */
  label: string;
  visited: boolean;
  today: boolean;
  future: boolean;
}

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Monday to Sunday of the current Manila week, with the days the member came. */
export function weekStrip(input: { checkIns: readonly CheckInRecord[]; now: Date }): WeekStripDay[] {
  const visited = new Set(countedDays(input.checkIns));
  const today = dayKey(input.now);
  const monday = Date.parse(`${weekKey(input.now)}T00:00:00Z`);
  return WEEKDAY_LABELS.map((label, i) => {
    const day = new Date(monday + i * 86_400_000).toISOString().slice(0, 10);
    return { day, label, visited: visited.has(day), today: day === today, future: day > today };
  });
}

/** A member who opted in to the TV, with what their streak needs. */
export interface TvStreaker {
  name: string;
  /** Founding Member badge (joined before the founding cutoff). */
  founding?: boolean;
  /** Their profile photo id, if they added one. */
  photo?: string | null;
  /** Their total XP, when the database sent it. */
  xp?: number | null;
  weeklyTarget: number;
  joinedAt: Date;
  /** Counted, non-voided check-in days (YYYY-MM-DD, Manila). */
  days: readonly string[];
}

/**
 * Top streaks for the TV: the same streak rule as the member home, highest
 * first, ties by name. Members with no streak are left out.
 */
export function topStreaks(input: {
  members: readonly TvStreaker[];
  closureWeeks: readonly WeekKey[];
  now: Date;
  limit: number;
}): { name: string; weeks: number; founding: boolean; photo: string | null }[] {
  return input.members
    .map((m) => ({
      name: m.name,
      founding: m.founding === true,
      photo: m.photo ?? null,
      weeks: currentStreak({
        // Noon Manila: the day's instant, safely inside the right day.
        checkIns: m.days.map((d) => ({ at: new Date(`${d}T12:00:00+08:00`) })),
        weeklyTarget: m.weeklyTarget,
        closureWeeks: input.closureWeeks,
        joinedAt: m.joinedAt,
        now: input.now,
      }),
    }))
    .filter((s) => s.weeks > 0)
    .sort((a, b) => b.weeks - a.weeks || a.name.localeCompare(b.name))
    .slice(0, Math.max(0, input.limit));
}

/**
 * Top visitors this week for the TV: counted days in the current Manila week
 * (Monday to Sunday), most first. Ties go to whoever came most recently, then
 * by name. Members with no visit this week are left out.
 */
export function topVisitorsThisWeek(input: {
  members: readonly Pick<TvStreaker, "name" | "founding" | "photo" | "xp" | "days">[];
  now: Date;
  limit: number;
}): { name: string; visits: number; founding: boolean; photo: string | null; xp: number | null }[] {
  const week = weekKey(input.now);
  return input.members
    .map((m) => {
      const days = [...new Set(m.days.filter((d) => weekKeyOfDay(d) === week))].sort();
      return {
        name: m.name,
        founding: m.founding === true,
        photo: m.photo ?? null,
        xp: typeof m.xp === "number" ? m.xp : null,
        visits: days.length,
        last: days.at(-1) ?? "",
      };
    })
    .filter((v) => v.visits > 0)
    .sort((a, b) => b.visits - a.visits || b.last.localeCompare(a.last) || a.name.localeCompare(b.name))
    .slice(0, Math.max(0, input.limit))
    .map(({ name, visits, founding, photo, xp }) => ({ name, visits, founding, photo, xp }));
}

/** The shared monthly goal bar: percent filled (0 to 100) and whether it's met. */
export function monthlyGoalProgress(visits: number, goal: number): { percent: number; met: boolean } {
  if (!(goal > 0)) return { percent: 0, met: false };
  const v = Math.max(0, visits);
  return { percent: Math.min(100, Math.floor((v / goal) * 100)), met: v >= goal };
}
