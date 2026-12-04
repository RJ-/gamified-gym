import { describe, expect, it } from "vitest";
import {
  checkInCodeMac,
  checkInUrl,
  codeFromScan,
  codeWindowAt,
  makeCheckInCode,
  secretDayFor,
} from "./code";

// Same vector as supabase/tests/schema_rules.sql: if one side changes the
// formula, both tests fail.
const SECRET = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0")).join("");
const WINDOW = 59_000_000;
const EXPECTED_MAC = "c92ed3e7619f";

describe("TV check-in code", () => {
  it("matches the Postgres formula (test vector)", async () => {
    expect(await checkInCodeMac(SECRET, WINDOW)).toBe(EXPECTED_MAC);
  });

  it("changes every 30 seconds", async () => {
    const t = Date.parse("2026-12-04T03:00:00Z");
    expect(codeWindowAt(t + 29_999)).toBe(codeWindowAt(t));
    expect(codeWindowAt(t + 30_000)).toBe(codeWindowAt(t) + 1);
    expect(await makeCheckInCode(SECRET, WINDOW)).not.toBe(await makeCheckInCode(SECRET, WINDOW + 1));
  });

  it.each([
    ["2026-12-03T15:59:30Z", "2026-12-03"], // 11:59:30 PM Manila
    ["2026-12-03T16:00:00Z", "2026-12-04"], // midnight Manila
  ])("a window starting at %s uses the secret of %s", (iso, day) => {
    expect(secretDayFor(codeWindowAt(Date.parse(iso)))).toBe(day);
  });

  it.each([
    ["https://gamified-gym.vercel.app/c#59000000.0123456789ab", "59000000.0123456789ab"],
    ["https://preview.vercel.app/c#59000000.0123456789ab", "59000000.0123456789ab"],
    ["59000000.0123456789ab", "59000000.0123456789ab"],
    ["  59000000.0123456789ab\n", "59000000.0123456789ab"],
    ["https://example.com/some-other-qr", null],
    ["59000000.0123456789AB", null],
    ["59000000.0123", null],
    ["", null],
  ])("reads %j as %j", (text, code) => {
    expect(codeFromScan(text)).toBe(code);
  });

  it("puts the code after # in the link", () => {
    expect(checkInUrl("https://x.app", "1.aaaaaaaaaaaa")).toBe("https://x.app/c#1.aaaaaaaaaaaa");
  });
});
