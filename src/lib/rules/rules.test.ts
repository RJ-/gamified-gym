import { describe, expect, it } from "vitest";
import {
  addWeeks,
  checkInXp,
  clampTarget,
  countedDays,
  currentStreak,
  dayKey,
  decideCheckIn,
  levelFor,
  monthlyGoalProgress,
  topStreaks,
  topVisitorsThisWeek,
  voidAdjustments,
  monthKey,
  totalXp,
  weekKey,
  weeklyBonusesDue,
  weeklyProgress,
  weekStrip,
  type CheckInRecord,
} from "./index";

/** An instant written as Manila wall-clock time. */
const mnl = (local: string) => new Date(`${local}+08:00`);
const at = (...locals: string[]): CheckInRecord[] =>
  locals.map((l) => ({ at: mnl(l) }));

// Reference calendar (Manila): Mon 2026-11-23 .. Sun 2026-11-29.
const MON = "2026-11-23";

describe("time helpers (Asia/Manila)", () => {
  it.each([
    ["2026-11-23T00:00:00", "2026-11-23"],
    ["2026-11-23T07:59:59", "2026-11-23"], // still the 22nd in UTC
    ["2026-11-22T23:59:59", "2026-11-22"],
    ["2026-12-31T23:59:59", "2026-12-31"],
    ["2027-01-01T00:00:00", "2027-01-01"],
  ])("dayKey(%s) = %s", (local, expected) => {
    expect(dayKey(mnl(local))).toBe(expected);
  });

  it("agrees with Intl for the Asia/Manila zone", () => {
    const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" });
    for (let h = 0; h < 48; h += 1) {
      const d = new Date(Date.UTC(2026, 10, 22, h, 30));
      expect(dayKey(d)).toBe(fmt.format(d));
    }
  });

  it.each([
    ["2026-11-23T00:00:00", MON], // Monday midnight starts the week
    ["2026-11-29T23:59:59", MON], // Sunday 11:59 PM is still the same week
    ["2026-11-30T00:00:00", "2026-11-30"], // next Monday
    ["2026-11-22T23:59:59", "2026-11-16"], // previous Sunday
    ["2027-01-01T12:00:00", "2026-12-28"], // week spanning the new year
  ])("weekKey(%s) = %s", (local, expected) => {
    expect(weekKey(mnl(local))).toBe(expected);
  });

  it("addWeeks moves by whole weeks across months and years", () => {
    expect(addWeeks(MON, 1)).toBe("2026-11-30");
    expect(addWeeks(MON, -1)).toBe("2026-11-16");
    expect(addWeeks("2026-12-28", 1)).toBe("2027-01-04");
  });

  it("monthKey uses Manila time", () => {
    expect(monthKey(mnl("2026-12-01T00:30:00"))).toBe("2026-12");
  });
});

describe("decideCheckIn: one counted session per calendar day", () => {
  it("counts the first check-in of the day", () => {
    expect(
      decideCheckIn({ status: "active", at: mnl(`${MON}T06:00:00`), existing: [] }),
    ).toEqual({ outcome: "counted", day: MON });
  });

  it("records but does not count a second scan the same day", () => {
    const existing = at(`${MON}T06:00:00`);
    expect(
      decideCheckIn({ status: "active", at: mnl(`${MON}T19:00:00`), existing }),
    ).toEqual({ outcome: "already_counted_today", day: MON });
  });

  it("allows 6 PM then 5 AM next day (the old 12-hour rule would block it)", () => {
    const existing = at(`${MON}T18:00:00`);
    expect(
      decideCheckIn({ status: "active", at: mnl("2026-11-24T05:00:00"), existing })
        .outcome,
    ).toBe("counted");
  });

  it("splits days at Manila midnight, not UTC midnight", () => {
    const existing = at(`${MON}T23:59:00`);
    expect(
      decideCheckIn({ status: "active", at: mnl("2026-11-24T00:01:00"), existing })
        .outcome,
    ).toBe("counted");
    // 07:00 and 09:00 Manila straddle UTC midnight but are the same Manila day.
    expect(
      decideCheckIn({
        status: "active",
        at: mnl(`${MON}T09:00:00`),
        existing: at(`${MON}T07:00:00`),
      }).outcome,
    ).toBe("already_counted_today");
  });

  it("frees the day again when the earlier check-in was voided", () => {
    const existing = [{ at: mnl(`${MON}T06:00:00`), voided: true }];
    expect(
      decideCheckIn({ status: "active", at: mnl(`${MON}T08:00:00`), existing })
        .outcome,
    ).toBe("counted");
  });

  it.each(["pending", "deactivated"] as const)("rejects %s members", (status) => {
    expect(
      decideCheckIn({ status, at: mnl(`${MON}T06:00:00`), existing: [] }),
    ).toEqual({ outcome: "not_active", status });
  });

  it("countedDays de-duplicates per day and ignores voided rows", () => {
    expect(
      countedDays([
        ...at(`${MON}T06:00:00`, `${MON}T20:00:00`, "2026-11-25T07:00:00"),
        { at: mnl("2026-11-26T07:00:00"), voided: true },
      ]),
    ).toEqual([MON, "2026-11-25"]);
  });
});

describe("weeklyProgress", () => {
  it('shows "2 of 3 this week"', () => {
    const checkIns = at(`${MON}T06:00:00`, "2026-11-25T06:00:00", "2026-11-25T18:00:00");
    expect(
      weeklyProgress({ checkIns, weeklyTarget: 3, now: mnl("2026-11-26T10:00:00") }),
    ).toEqual({ done: 2, target: 3, met: false });
  });

  it("counts a Sunday 11:59 PM check-in in that week, not the next", () => {
    const checkIns = at(`${MON}T06:00:00`, "2026-11-25T06:00:00", "2026-11-29T23:59:00");
    expect(
      weeklyProgress({ checkIns, weeklyTarget: 3, now: mnl("2026-11-29T23:59:30") }),
    ).toEqual({ done: 3, target: 3, met: true });
    expect(
      weeklyProgress({ checkIns, weeklyTarget: 3, now: mnl("2026-11-30T00:00:00") })
        .done,
    ).toBe(0);
  });

  it("keeps the target between 2 and 4", () => {
    expect(clampTarget(1)).toBe(2);
    expect(clampTarget(7)).toBe(4);
    expect(clampTarget(Number.NaN)).toBe(3);
  });
});

/** Three counted sessions (Mon, Wed, Fri) in the week starting `monday`. */
const fullWeek = (monday: string): CheckInRecord[] => {
  const d = new Date(`${monday}T00:00:00Z`);
  return [0, 2, 4].map((offset) => {
    const day = new Date(d.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    return { at: mnl(`${day}T07:00:00`) };
  });
};

describe("currentStreak: consecutive weeks with the target met", () => {
  const joinedAt = mnl("2026-10-01T09:00:00"); // a Thursday, weeks before

  it("is 0 with no check-ins", () => {
    expect(
      currentStreak({ checkIns: [], weeklyTarget: 3, joinedAt, now: mnl(`${MON}T09:00:00`) }),
    ).toBe(0);
  });

  it("counts finished weeks and doesn't break on an in-progress week", () => {
    const checkIns = [...fullWeek("2026-11-09"), ...fullWeek("2026-11-16")];
    // Wednesday of the current week, nothing yet this week: streak holds at 2.
    expect(
      currentStreak({ checkIns, weeklyTarget: 3, joinedAt, now: mnl("2026-11-25T09:00:00") }),
    ).toBe(2);
    // Meeting this week's target adds it immediately.
    expect(
      currentStreak({
        checkIns: [...checkIns, ...fullWeek(MON)],
        weeklyTarget: 3,
        joinedAt,
        now: mnl("2026-11-27T09:00:00"),
      }),
    ).toBe(3);
  });

  it("breaks on a missed finished week", () => {
    const checkIns = [...fullWeek("2026-11-02"), ...fullWeek("2026-11-16")];
    expect(
      currentStreak({ checkIns, weeklyTarget: 3, joinedAt, now: mnl("2026-11-25T09:00:00") }),
    ).toBe(1);
  });

  it("breaks once the week ends below target (Monday 00:00)", () => {
    const checkIns = [...fullWeek("2026-11-16"), ...at(`${MON}T07:00:00`)];
    expect(
      currentStreak({ checkIns, weeklyTarget: 3, joinedAt, now: mnl("2026-11-29T23:59:00") }),
    ).toBe(1);
    expect(
      currentStreak({ checkIns, weeklyTarget: 3, joinedAt, now: mnl("2026-11-30T00:00:00") }),
    ).toBe(0);
  });

  it("skips closure weeks without breaking or adding", () => {
    const checkIns = [...fullWeek("2026-11-02"), ...fullWeek("2026-11-16")];
    expect(
      currentStreak({
        checkIns,
        weeklyTarget: 3,
        closureWeeks: ["2026-11-09"],
        joinedAt,
        now: mnl("2026-11-25T09:00:00"),
      }),
    ).toBe(2);
  });

  it("still counts a closure week if the member met the target anyway", () => {
    const checkIns = [...fullWeek("2026-11-09"), ...fullWeek("2026-11-16")];
    expect(
      currentStreak({
        checkIns,
        weeklyTarget: 3,
        closureWeeks: ["2026-11-09"],
        joinedAt,
        now: mnl("2026-11-25T09:00:00"),
      }),
    ).toBe(2);
  });

  it("doesn't let a partial first week break the streak", () => {
    // Joined Saturday 2026-11-14: one session that week, then a full week.
    const checkIns = [...at("2026-11-14T08:00:00"), ...fullWeek("2026-11-16")];
    expect(
      currentStreak({
        checkIns,
        weeklyTarget: 3,
        joinedAt: mnl("2026-11-14T07:00:00"),
        now: mnl("2026-11-25T09:00:00"),
      }),
    ).toBe(1);
  });

  it("uses the member's own target", () => {
    const twoAWeek = [
      ...at("2026-11-10T07:00:00", "2026-11-12T07:00:00"),
      ...at("2026-11-17T07:00:00", "2026-11-19T07:00:00"),
    ];
    const now = mnl("2026-11-25T09:00:00");
    expect(currentStreak({ checkIns: twoAWeek, weeklyTarget: 2, joinedAt, now })).toBe(2);
    expect(currentStreak({ checkIns: twoAWeek, weeklyTarget: 3, joinedAt, now })).toBe(0);
  });

  it("ignores voided check-ins", () => {
    const week = fullWeek("2026-11-16");
    week[0] = { ...week[0], voided: true };
    expect(
      currentStreak({ checkIns: week, weeklyTarget: 3, joinedAt, now: mnl("2026-11-25T09:00:00") }),
    ).toBe(0);
  });
});

describe("XP", () => {
  it("gives +50 per counted day, not per scan", () => {
    const entries = checkInXp([
      ...at(`${MON}T06:00:00`, `${MON}T19:00:00`, "2026-11-24T06:00:00"),
      { at: mnl("2026-11-25T06:00:00"), voided: true },
    ]);
    expect(entries).toEqual([
      { kind: "check_in", ref: MON, amount: 50 },
      { kind: "check_in", ref: "2026-11-24", amount: 50 },
    ]);
  });

  it("grants the weekly bonus only for finished weeks that met the target", () => {
    const checkIns = [
      ...fullWeek("2026-11-09"),
      ...at("2026-11-17T07:00:00"), // missed week
      ...fullWeek(MON), // current week, already met
    ];
    expect(
      weeklyBonusesDue({
        checkIns,
        weeklyTarget: 3,
        alreadyGranted: [],
        now: mnl("2026-11-27T09:00:00"),
      }),
    ).toEqual([{ kind: "weekly_bonus", ref: "2026-11-09", amount: 150 }]);
  });

  it("Monday 00:05 job is safe to run twice", () => {
    const checkIns = fullWeek(MON);
    const now = mnl("2026-11-30T00:05:00");
    const first = weeklyBonusesDue({ checkIns, weeklyTarget: 3, alreadyGranted: [], now });
    expect(first).toEqual([{ kind: "weekly_bonus", ref: MON, amount: 150 }]);
    const second = weeklyBonusesDue({
      checkIns,
      weeklyTarget: 3,
      alreadyGranted: first.map((e) => e.ref),
      now,
    });
    expect(second).toEqual([]);
  });

  it("includes a Sunday 11:59 PM check-in in that week's bonus", () => {
    const checkIns = at(`${MON}T07:00:00`, "2026-11-25T07:00:00", "2026-11-29T23:59:00");
    expect(
      weeklyBonusesDue({
        checkIns,
        weeklyTarget: 3,
        alreadyGranted: [],
        now: mnl("2026-11-30T00:05:00"),
      }),
    ).toHaveLength(1);
  });

  it.each([
    [0, 1, 0, 500],
    [499, 1, 499, 1],
    [500, 2, 0, 500],
    [1234, 3, 234, 266],
    [-50, 1, 0, 500],
  ])("levelFor(%i) = level %i", (xp, level, into, next) => {
    expect(levelFor(xp)).toEqual({ level, xpIntoLevel: into, xpForNextLevel: next });
  });

  it("totalXp sums the ledger including negative adjustments", () => {
    expect(totalXp([{ amount: 50 }, { amount: 150 }, { amount: -50 }])).toBe(150);
  });
});

describe("weekStrip: the member's Monday to Sunday", () => {
  it("marks visited days, today and future days in Manila time", () => {
    // Wednesday 2026-12-02 00:30 Manila is still Tuesday in UTC.
    const now = new Date("2026-12-01T16:30:00Z");
    const strip = weekStrip({
      checkIns: [
        { at: new Date("2026-11-30T23:00:00Z") }, // Tue 7 AM Manila
        { at: new Date("2026-11-29T15:59:00Z") }, // Sun 11:59 PM Manila, last week
        { at: new Date("2026-12-01T16:10:00Z") }, // Wed 00:10 Manila
        { at: new Date("2026-11-30T01:00:00Z"), voided: true }, // Mon, voided
      ],
      now,
    });
    expect(strip.map((d) => d.day)).toEqual([
      "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06",
    ]);
    expect(strip.filter((d) => d.visited).map((d) => d.label)).toEqual(["Tue", "Wed"]);
    expect(strip.find((d) => d.today)?.label).toBe("Wed");
    expect(strip.filter((d) => d.future).map((d) => d.label)).toEqual(["Thu", "Fri", "Sat", "Sun"]);
  });

  it("starts a new strip at Monday 00:00 Manila", () => {
    const strip = weekStrip({ checkIns: [], now: new Date("2026-12-06T16:00:00Z") });
    expect(strip[0]).toMatchObject({ day: "2026-12-07", today: true });
  });
});

describe("voidAdjustments: XP taken back when staff void a check-in", () => {
  // Week of Mon 2026-11-16, target 3: met on Tue, Thu, Sat.
  const week = at("2026-11-17T07:00:00", "2026-11-19T07:00:00", "2026-11-21T07:00:00");
  const base = { weeklyTarget: 3, dayXpHeld: 50, weekBonusHeld: 150 };

  it("an extra (uncounted) scan changes nothing", () => {
    expect(
      voidAdjustments({ ...base, voidedDay: "2026-11-19", wasCounted: false, remaining: week }),
    ).toEqual([]);
  });

  it("a counted day loses +50, and a finished week that drops below target loses +150", () => {
    expect(
      voidAdjustments({ ...base, voidedDay: "2026-11-19", wasCounted: true, remaining: [week[0], week[2]] }),
    ).toEqual([
      { ref: "check_in:2026-11-19", amount: -50 },
      { ref: "weekly_bonus:2026-11-16", amount: -150 },
    ]);
  });

  it("keeps the bonus if the week still meets the target", () => {
    const four = [...week, ...at("2026-11-22T23:59:00")]; // Sunday 11:59 PM
    expect(
      voidAdjustments({ ...base, voidedDay: "2026-11-19", wasCounted: true, remaining: [four[0], four[2], four[3]] }),
    ).toEqual([{ ref: "check_in:2026-11-19", amount: -50 }]);
  });

  it("takes nothing twice: XP already taken back stays taken", () => {
    expect(
      voidAdjustments({
        voidedDay: "2026-11-19",
        wasCounted: true,
        remaining: [week[0], week[2]],
        weeklyTarget: 3,
        dayXpHeld: 0,
        weekBonusHeld: 0,
      }),
    ).toEqual([]);
  });

  it("no bonus to take in a week that wasn't granted one (the current week)", () => {
    expect(
      voidAdjustments({ ...base, weekBonusHeld: 0, voidedDay: "2026-11-19", wasCounted: true, remaining: [week[0]] }),
    ).toEqual([{ ref: "check_in:2026-11-19", amount: -50 }]);
  });
});

describe("topStreaks: the TV's top streaks list", () => {
  const now = mnl("2026-11-25T18:00:00"); // Wed of the week of MON
  const joined = mnl("2026-10-01T09:00:00");
  // Two finished weeks met (Nov 9 and Nov 16), target 2.
  const twoWeeks = ["2026-11-10", "2026-11-12", "2026-11-17", "2026-11-19"];

  it("ranks by streak, then name, leaves out zero streaks, and keeps the founding badge and photo", () => {
    expect(
      topStreaks({
        now,
        limit: 5,
        closureWeeks: [],
        members: [
          { name: "Zed", weeklyTarget: 2, joinedAt: joined, days: twoWeeks },
          { name: "Amy", photo: "p-amy", weeklyTarget: 2, joinedAt: joined, days: twoWeeks },
          { name: "Bo", founding: true, weeklyTarget: 2, joinedAt: joined, days: [...twoWeeks, "2026-11-23", "2026-11-24"] },
          { name: "Cy", weeklyTarget: 3, joinedAt: joined, days: twoWeeks },
        ],
      }),
    ).toEqual([
      { name: "Bo", weeks: 3, founding: true, photo: null },
      { name: "Amy", weeks: 2, founding: false, photo: "p-amy" },
      { name: "Zed", weeks: 2, founding: false, photo: null },
    ]);
  });

  it("skips closure weeks, same as the member home", () => {
    const days = ["2026-11-03", "2026-11-05", "2026-11-17", "2026-11-19"]; // gap: week of Nov 9
    const members = [{ name: "Amy", weeklyTarget: 2, joinedAt: joined, days }];
    expect(topStreaks({ now, limit: 5, closureWeeks: [], members })).toEqual([{ name: "Amy", weeks: 1, founding: false, photo: null }]);
    expect(topStreaks({ now, limit: 5, closureWeeks: ["2026-11-09"], members })).toEqual([
      { name: "Amy", weeks: 2, founding: false, photo: null },
    ]);
  });

  it("keeps only the top few", () => {
    const members = ["A", "B", "C"].map((name) => ({ name, weeklyTarget: 2, joinedAt: joined, days: twoWeeks }));
    expect(topStreaks({ now, limit: 2, closureWeeks: [], members }).map((s) => s.name)).toEqual(["A", "B"]);
  });
});

describe("monthlyGoalProgress", () => {
  it.each([
    [0, 0, 0, false],
    [50, 0, 0, false],
    [0, 400, 0, false],
    [199, 400, 49, false],
    [400, 400, 100, true],
    [520, 400, 100, true],
  ])("%i of %i visits = %i%%", (visits, goal, percent, met) => {
    expect(monthlyGoalProgress(visits, goal)).toEqual({ percent, met });
  });
});

describe("topVisitorsThisWeek: the TV's weekly visitors list", () => {
  const now = mnl("2026-11-27T18:00:00"); // Fri of the week of MON

  it("counts only this Manila week, ranks by visits, then most recent, then name", () => {
    expect(
      topVisitorsThisWeek({
        now,
        limit: 5,
        members: [
          { name: "Old", days: ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-22"] }, // last week, Sunday included
          { name: "Amy", photo: "p-amy", xp: 1250, days: ["2026-11-23", "2026-11-24"] },
          { name: "Bo", founding: true, days: ["2026-11-20", "2026-11-23", "2026-11-25", "2026-11-27"] },
          { name: "Cy", days: ["2026-11-24", "2026-11-26"] },
          { name: "Al", days: ["2026-11-23", "2026-11-24"] },
        ],
      }),
    ).toEqual([
      { name: "Bo", visits: 3, founding: true, photo: null, xp: null },
      { name: "Cy", visits: 2, founding: false, photo: null, xp: null }, // came Thu
      { name: "Al", visits: 2, founding: false, photo: null, xp: null }, // Tue, then by name
      { name: "Amy", visits: 2, founding: false, photo: "p-amy", xp: 1250 },
    ]);
  });

  it("starts fresh at Monday 00:00 Manila and keeps Sunday 11:59 PM in the old week", () => {
    const members = [{ name: "Amy", days: ["2026-11-29"] }];
    expect(topVisitorsThisWeek({ now: mnl("2026-11-29T23:59:59"), limit: 5, members })).toHaveLength(1);
    expect(topVisitorsThisWeek({ now: mnl("2026-11-30T00:00:00"), limit: 5, members })).toEqual([]);
  });

  it("counts a day once and keeps to the limit", () => {
    const members = Array.from({ length: 7 }, (_, i) => ({ name: `M${i}`, days: ["2026-11-23", "2026-11-23"] }));
    const top = topVisitorsThisWeek({ now, limit: 5, members });
    expect(top).toHaveLength(5);
    expect(top[0].visits).toBe(1);
  });
});
