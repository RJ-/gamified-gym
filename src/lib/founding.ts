import { dayKey, type DayKey } from "@/lib/rules/time";

/**
 * Founding Member window. The database stores the instant founding sign-ups
 * close (gyms.founding_until: the start of the day after the last day, Manila);
 * staff think in "last day". The badge itself is set once by the database
 * when a member joins and never changes.
 */
export function foundingWindow(
  foundingUntil: string | null,
  now: Date,
): { open: boolean; lastDay: DayKey | null } {
  if (!foundingUntil) return { open: false, lastDay: null };
  const until = new Date(foundingUntil);
  if (Number.isNaN(until.getTime())) return { open: false, lastDay: null };
  return { open: now < until, lastDay: dayKey(new Date(until.getTime() - 1)) };
}

/** Accepts only a real YYYY-MM-DD date. */
export function isDayKey(value: unknown): value is DayKey {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * The name on a share card: the nickname, else the first name. Never the full
 * name, and nothing at all when the member hides it.
 */
export function shareCardName(
  member: { nickname: string | null; full_name: string },
  showName: boolean,
): string | null {
  if (!showName) return null;
  const name = member.nickname?.trim() || member.full_name.trim().split(/\s+/)[0] || "";
  return name ? name.slice(0, 24) : null;
}

/** The text that goes with the image in the share sheet. */
export function shareCaption(s: {
  gymName: string | null;
  level: number;
  streak: number;
  founding: boolean;
}): string {
  const parts = [`Level ${s.level}`];
  if (s.streak > 0) parts.push(`${s.streak}-week streak`);
  if (s.founding) parts.push("Founding member");
  const where = s.gymName ? ` at ${s.gymName}` : "";
  return `${parts.join(" · ")}${where} 💪`;
}
