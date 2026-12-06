import { describe, expect, it } from "vitest";
import { lastSevenDays, trialSummary, type TrialCheckIn } from "./trial";

const now = new Date("2026-12-06T23:30:00+08:00"); // Sunday night, Manila
const ci = (day_key: string, method: "qr" | "manual", extra: Partial<TrialCheckIn> = {}): TrialCheckIn => ({
  day_key,
  method,
  manual_reason: method === "manual" ? "Forgot to scan" : null,
  counted: true,
  voided_at: null,
  ...extra,
});

describe("lastSevenDays", () => {
  it("ends on today in Manila, even when it's still Saturday in UTC", () => {
    expect(lastSevenDays(now)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
  });
});

describe("trialSummary", () => {
  it("counts visits by QR and by staff, skipping extra scans, voids and older days", () => {
    const s = trialSummary({
      now,
      checkIns: [
        ci("2026-12-06", "qr"),
        ci("2026-12-06", "qr", { counted: false }),
        ci("2026-12-05", "qr", { voided_at: "2026-12-05T10:00:00Z" }),
        ci("2026-12-05", "manual", { manual_reason: "TV code not working" }),
        ci("2026-12-04", "manual", { manual_reason: "TV code not working" }),
        ci("2026-12-04", "manual"),
        ci("2026-11-29", "qr"), // 8 days ago
      ],
      failures: [{ outcome: "expired" }, { outcome: "invalid_code" }, { outcome: "invalid_code" }],
    });
    expect(s.qr).toBe(1);
    expect(s.manual).toBe(3);
    expect(s.scannedPercent).toBe(25);
    expect(s.manualReasons).toEqual([
      { reason: "TV code not working", count: 2 },
      { reason: "Forgot to scan", count: 1 },
    ]);
    expect(s.failures).toEqual({ invalid_code: 2, expired: 1, not_active: 0, total: 3 });
    expect(s.days.map((d) => d.label)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(s.days.at(-1)).toMatchObject({ day: "2026-12-06", qr: 1, manual: 0 });
  });

  it("has no percentage with no visits", () => {
    expect(trialSummary({ now, checkIns: [], failures: [] }).scannedPercent).toBeNull();
  });
});
