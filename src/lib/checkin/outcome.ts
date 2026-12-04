/** What the server says about a scan (check_in_with_code / manual_check_in). */
export type CheckInOutcome =
  | "counted"
  | "already_counted"
  | "invalid_code"
  | "expired"
  | "not_active";

/** POST /api/check-in answers with this. */
export type CheckInResponse =
  | { ok: true; outcome: CheckInOutcome; day?: string }
  /** signed_out: keep the scan and send it after sign-in. error: try later. */
  | { ok: false; reason: "signed_out" | "not_joined" | "error"; message: string };


export function outcomeMessage(outcome: CheckInOutcome): { title: string; body: string; good: boolean } {
  switch (outcome) {
    case "counted":
      return { title: "You're checked in!", body: "+50 XP. See you next session.", good: true };
    case "already_counted":
      return {
        title: "Already checked in today",
        body: "Today's visit is already counted. One per day.",
        good: true,
      };
    case "expired":
      return {
        title: "That code is too old",
        body: "Codes work for 24 hours. Ask the front desk to check you in.",
        good: false,
      };
    case "not_active":
      return {
        title: "Not approved yet",
        body: "Show your app at the front desk so staff can approve you.",
        good: false,
      };
    case "invalid_code":
    default:
      return {
        title: "That code didn't work",
        body: "Scan the code on the gym TV again, or ask the front desk.",
        good: false,
      };
  }
}
