/**
 * Scans saved on the phone until they reach the server.
 *
 * Every scan is saved here FIRST, then sent. If the phone has no data, it stays
 * saved and is sent the next time the app opens or the phone comes back online.
 * The clientRef makes sending twice harmless (the server answers the same).
 *
 * public/offline.html (served by the service worker when there is no data)
 * writes the same key and format, without React. Keep the two in step.
 */
import type { CheckInResponse } from "./outcome";

export const QUEUE_KEY = "gg.pendingScans.v1";
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

export interface PendingScan {
  code: string;
  clientRef: string;
  /** Phone time of the scan, ms. Only for showing and tidying up. */
  scannedAt: number;
}

export type SendResult = CheckInResponse | { ok: false; reason: "offline"; message: string };

function read(): PendingScan[] {
  try {
    const raw = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]");
    return Array.isArray(raw)
      ? raw.filter((p) => p && typeof p.code === "string" && typeof p.clientRef === "string")
      : [];
  } catch {
    return [];
  }
}

function write(list: PendingScan[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
  } catch {
    // Storage full or blocked: the scan is still sent if online.
  }
}

export function newClientRef(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Saves a scan (once per code) and returns it. */
export function savePending(code: string, now = Date.now()): PendingScan {
  const list = read().filter((p) => now - p.scannedAt < MAX_AGE_MS);
  const existing = list.find((p) => p.code === code);
  if (existing) return existing;
  const scan = { code, clientRef: newClientRef(), scannedAt: now };
  write([...list, scan]);
  return scan;
}

export function listPending(): PendingScan[] {
  return read();
}

export function removePending(clientRef: string) {
  write(read().filter((p) => p.clientRef !== clientRef));
}

export async function sendScan(scan: PendingScan, timeoutMs = 8000): Promise<SendResult> {
  // Flaky gym Wi-Fi can hang a request: give up after a few seconds, the scan
  // stays saved.
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const res = await fetch("/api/check-in", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: scan.code, clientRef: scan.clientRef }),
      cache: "no-store",
      signal: abort.signal,
    });
    const body = (await res.json()) as CheckInResponse;
    // A server answer about the scan itself ends it; sign-in or server
    // trouble keeps it saved for later.
    if (body.ok) removePending(scan.clientRef);
    return body;
  } catch {
    return { ok: false, reason: "offline", message: "No connection. Saved for later." };
  } finally {
    clearTimeout(timer);
  }
}

/** Sends every saved scan, oldest first. */
export async function flushPending(): Promise<{ scan: PendingScan; result: SendResult }[]> {
  const out: { scan: PendingScan; result: SendResult }[] = [];
  for (const scan of read().sort((a, b) => a.scannedAt - b.scannedAt)) {
    const result = await sendScan(scan);
    out.push({ scan, result });
    if (!result.ok && result.reason !== "error") break; // offline or signed out: stop for now
  }
  return out;
}
