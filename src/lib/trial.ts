import { dayKey, type DayKey } from "@/lib/rules/time";

/** The week 6 staff trial: how check-ins went over the last 7 days. */

export interface TrialCheckIn {
  day_key: DayKey;
  method: "qr" | "manual";
  manual_reason: string | null;
  counted: boolean;
  voided_at: string | null;
}

export type FailureOutcome = "invalid_code" | "expired" | "not_active";

export interface TrialSummary {
  days: { day: DayKey; label: string; qr: number; manual: number }[];
  qr: number;
  manual: number;
  /** Share of visits members scanned themselves (0 to 100), null with no visits. */
  scannedPercent: number | null;
  manualReasons: { reason: string; count: number }[];
  failures: Record<FailureOutcome, number> & { total: number };
}

const DAY_MS = 86_400_000;
const LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The 7 Manila days ending today, oldest first. */
export function lastSevenDays(now: Date): DayKey[] {
  return Array.from({ length: 7 }, (_, i) => dayKey(new Date(now.getTime() - (6 - i) * DAY_MS)));
}

/**
 * Visits are counted, non-voided check-ins (one per member per day). Extra
 * scans and voided rows don't count as visits; manual ones are visits staff
 * had to enter by hand.
 */
export function trialSummary(input: {
  checkIns: readonly TrialCheckIn[];
  failures: readonly { outcome: FailureOutcome }[];
  now: Date;
}): TrialSummary {
  const days = lastSevenDays(input.now).map((day) => ({
    day,
    label: LABELS[new Date(`${day}T00:00:00Z`).getUTCDay()],
    qr: 0,
    manual: 0,
  }));
  const byDay = new Map(days.map((d) => [d.day, d]));
  const reasons = new Map<string, number>();

  for (const c of input.checkIns) {
    const d = byDay.get(c.day_key);
    if (!d || !c.counted || c.voided_at !== null) continue;
    if (c.method === "qr") {
      d.qr += 1;
    } else {
      d.manual += 1;
      const r = c.manual_reason?.trim() || "No reason";
      reasons.set(r, (reasons.get(r) ?? 0) + 1);
    }
  }

  const qr = days.reduce((n, d) => n + d.qr, 0);
  const manual = days.reduce((n, d) => n + d.manual, 0);
  const failures = { invalid_code: 0, expired: 0, not_active: 0, total: 0 };
  for (const f of input.failures) {
    if (f.outcome in failures) {
      failures[f.outcome] += 1;
      failures.total += 1;
    }
  }

  return {
    days,
    qr,
    manual,
    scannedPercent: qr + manual > 0 ? Math.round((qr / (qr + manual)) * 100) : null,
    manualReasons: [...reasons]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    failures,
  };
}
