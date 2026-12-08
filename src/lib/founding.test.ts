import { describe, expect, it } from "vitest";
import { foundingWindow, isDayKey, shareCaption, shareCardName } from "./founding";

describe("foundingWindow", () => {
  const until = "2027-01-01T00:00:00+08:00"; // last day: Dec 31, Manila

  it.each([
    ["Dec 31, 11:59 PM Manila", "2026-12-31T23:59:59+08:00", true],
    ["Jan 1, midnight Manila", "2027-01-01T00:00:00+08:00", false],
    ["Dec 31, 4 PM UTC (= midnight Manila)", "2026-12-31T16:00:00Z", false],
    ["Dec 31, 3:59 PM UTC (still Dec 31 Manila)", "2026-12-31T15:59:00Z", true],
  ])("%s", (_label, now, open) => {
    expect(foundingWindow(until, new Date(now))).toEqual({ open, lastDay: "2026-12-31" });
  });

  it("reads the database's UTC form the same way", () => {
    expect(foundingWindow("2026-12-31T16:00:00+00:00", new Date("2026-12-10T00:00:00Z"))).toEqual({
      open: true,
      lastDay: "2026-12-31",
    });
  });

  it("is closed with no cutoff or a broken one", () => {
    expect(foundingWindow(null, new Date())).toEqual({ open: false, lastDay: null });
    expect(foundingWindow("nope", new Date())).toEqual({ open: false, lastDay: null });
  });
});

describe("isDayKey", () => {
  it.each([
    ["2026-12-31", true],
    ["2028-02-29", true],
    ["2027-02-29", false],
    ["2026-13-01", false],
    ["31/12/2026", false],
    ["", false],
    [null, false],
  ])("%s -> %s", (v, ok) => expect(isDayKey(v)).toBe(ok));
});

describe("shareCardName", () => {
  it("uses the nickname first", () => {
    expect(shareCardName({ nickname: "Bee", full_name: "Bea Santos" }, true)).toBe("Bee");
  });
  it("falls back to the first name, never the full name", () => {
    expect(shareCardName({ nickname: null, full_name: "  Juan  Dela Cruz " }, true)).toBe("Juan");
    expect(shareCardName({ nickname: "  ", full_name: "Juan Dela Cruz" }, true)).toBe("Juan");
  });
  it("shows nothing when hidden or empty", () => {
    expect(shareCardName({ nickname: "Bee", full_name: "Bea" }, false)).toBeNull();
    expect(shareCardName({ nickname: null, full_name: "" }, true)).toBeNull();
  });
});

describe("shareCaption", () => {
  it("lists level, streak and the founding badge", () => {
    expect(shareCaption({ gymName: "Fitness Lab", level: 3, streak: 5, founding: true })).toBe(
      "Level 3 · 5-week streak · Founding member at Fitness Lab 💪",
    );
  });
  it("leaves out a zero streak and a missing gym name", () => {
    expect(shareCaption({ gymName: null, level: 1, streak: 0, founding: false })).toBe("Level 1 💪");
  });
});
