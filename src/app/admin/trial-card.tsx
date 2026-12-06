import type { TrialSummary } from "@/lib/trial";

const FAILURE_LABELS = {
  invalid_code: "code not from this TV (or a wrong clock)",
  expired: "code older than 24 hours",
  not_active: "member not approved yet",
} as const;

/** Soft launch goal (week 7): this share of visits scanned by members themselves. */
export const SCANNED_GOAL_PERCENT = 70;

/** Staff trial (week 6) and soft launch (week 7): did scanning work this week? */
export function TrialCard({ s }: { s: TrialSummary }) {
  const goalMet = s.scannedPercent !== null && s.scannedPercent >= SCANNED_GOAL_PERCENT;
  const failureParts = (Object.keys(FAILURE_LABELS) as (keyof typeof FAILURE_LABELS)[])
    .filter((k) => s.failures[k] > 0)
    .map((k) => `${s.failures[k]} ${FAILURE_LABELS[k]}`);
  return (
    <div className="card">
      <p className="eyebrow">Last 7 days: how scanning went</p>
      <p style={{ margin: "0 0 6px" }}>
        <b>{s.qr}</b> scanned by members · <b>{s.manual}</b> checked in by staff
        {s.scannedPercent !== null && <span className="muted"> · {s.scannedPercent}% scanned</span>}
      </p>
      <p className={s.failures.total === 0 ? "success small" : "error small"} style={{ margin: "0 0 10px" }}>
        {s.failures.total === 0
          ? "No failed scans. 🎉"
          : `${s.failures.total} failed ${s.failures.total === 1 ? "scan" : "scans"}: ${failureParts.join(", ")}.`}
      </p>
      <div className="trial-days" role="table" aria-label="Visits per day">
        {s.days.map((d) => (
          <div key={d.day} role="row">
            <span role="cell" className="muted small">{d.label}</span>
            <span role="cell"><b>{d.qr + d.manual}</b></span>
            <span role="cell" className="muted small">{d.manual > 0 ? `${d.manual} by staff` : " "}</span>
          </div>
        ))}
      </div>
      {s.manualReasons.length > 0 && (
        <p className="muted small" style={{ margin: "10px 0 0" }}>
          Why staff checked people in: {s.manualReasons.map((r) => `${r.reason} (${r.count})`).join(", ")}
        </p>
      )}
      <p className={goalMet ? "success small" : "muted small"} style={{ margin: "10px 0 0" }}>
        Soft launch goal: {SCANNED_GOAL_PERCENT}%+ of visits scanned{goalMet ? " ✓" : ""}.
      </p>
      <p className="muted small" style={{ margin: "6px 0 0" }}>
        For an honest number, check in by hand every app member you see in the logbook who didn&apos;t scan (reason
        &quot;Forgot to scan&quot;). Camera couldn&apos;t read the TV? Use &quot;TV code not working&quot;.
      </p>
    </div>
  );
}
