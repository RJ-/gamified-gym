import { dayKey, type DayKey } from "@/lib/rules/time";

/**
 * The rotating check-in code on the gym TV.
 *
 * Every 30 seconds the TV shows `<window>.<mac>`:
 *   window = floor(unix seconds / 30)
 *   mac    = first 12 hex characters of sha256(daySecret || String(window))
 *
 * The day secret comes from get_tv_secrets() (one per Manila calendar day), so
 * the TV keeps drawing codes when its Wi-Fi drops. Postgres checks the same
 * formula in tv_code_mac() (supabase/migrations/20261204000000_tv_check_in.sql);
 * the test vector in code.test.ts and schema_rules.sql pins both sides.
 */

export const CODE_WINDOW_SECONDS = 30;
const CODE_RE = /^\d{1,12}\.[0-9a-f]{12}$/;

export function codeWindowAt(ms: number): number {
  return Math.floor(ms / 1000 / CODE_WINDOW_SECONDS);
}

/** When a window starts. */
export function codeWindowStart(window: number): Date {
  return new Date(window * CODE_WINDOW_SECONDS * 1000);
}

/** Which day's secret a window uses: the Manila day it starts on. */
export function secretDayFor(window: number): DayKey {
  return dayKey(codeWindowStart(window));
}

function hexToBytes(hex: string): Uint8Array {
  if (!/^([0-9a-f]{2})+$/i.test(hex)) throw new Error("Bad secret");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function checkInCodeMac(secretHex: string, window: number): Promise<string> {
  const secret = hexToBytes(secretHex);
  const tail = new TextEncoder().encode(String(window));
  const msg = new Uint8Array(secret.length + tail.length);
  msg.set(secret);
  msg.set(tail, secret.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", msg));
  return Array.from(digest.slice(0, 6), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function makeCheckInCode(secretHex: string, window: number): Promise<string> {
  return `${window}.${await checkInCodeMac(secretHex, window)}`;
}

/**
 * What the QR holds: a link to this app's /c page with the code after `#`.
 * A phone's own camera app opens it too, and the code after `#` never reaches
 * any server log.
 */
export function checkInUrl(origin: string, code: string): string {
  return `${origin}/c#${code}`;
}

/** Pulls the code out of whatever the camera read; null if it isn't ours. */
export function codeFromScan(text: string): string | null {
  const trimmed = text.trim();
  const hash = trimmed.lastIndexOf("#");
  const candidate = hash >= 0 ? trimmed.slice(hash + 1) : trimmed;
  return CODE_RE.test(candidate) ? candidate : null;
}
