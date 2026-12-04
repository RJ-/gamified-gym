"use client";

import qrcode from "qrcode-generator";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  CODE_WINDOW_SECONDS,
  checkInUrl,
  codeWindowAt,
  makeCheckInCode,
  secretDayFor,
} from "@/lib/checkin/code";
import { dayKey } from "@/lib/rules/time";
import type { TvSecretsResponse } from "@/app/api/tv/secrets/route";
import styles from "./tv.module.css";

const STORE_KEY = "gg.tv.v1";
const SYNC_EVERY_MS = 10 * 60 * 1000;

interface Stored {
  secrets: Record<string, string>;
  /** server clock minus this TV's clock, ms */
  offset: number;
}

function load(): Stored {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? "");
    if (s && typeof s.offset === "number" && s.secrets) return s;
  } catch {}
  return { secrets: {}, offset: 0 };
}

/** One SVG path for the whole code: sharp at any TV size. */
function QrSvg({ text }: { text: string }) {
  const { d, size } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const margin = 3;
    let path = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) path += `M${c + margin} ${r + margin}h1v1h-1z`;
      }
    }
    return { d: path, size: n + margin * 2 };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="Check-in QR code">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}

/**
 * The rotating check-in code. Fetches the day secrets when it can and draws a
 * new code every 30 seconds on its own, so a Wi-Fi drop doesn't stop it.
 */
export function TvCode() {
  const [store, setStore] = useState<Stored>({ secrets: {}, offset: 0 });
  const [online, setOnline] = useState(true);
  const [problem, setProblem] = useState("");
  const [now, setNow] = useState<number | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const storeRef = useRef(store);

  // Fetch secrets now and every 10 minutes.
  useEffect(() => {
    const cached = load();
    storeRef.current = cached;
    const first = setTimeout(() => setStore(cached), 0);

    async function sync() {
      const sentAt = Date.now();
      try {
        const res = await fetch("/api/tv/secrets", { cache: "no-store" });
        const body = (await res.json()) as TvSecretsResponse & { error?: string };
        if (!res.ok) {
          setProblem(body.error ?? "Couldn't load the check-in code.");
          return;
        }
        const receivedAt = Date.now();
        const offset = Date.parse(body.serverNow) - (sentAt + receivedAt) / 2;
        const today = dayKey(new Date(receivedAt + offset));
        const secrets: Record<string, string> = {};
        // Keep yesterday's too, harmless, and drop anything older.
        for (const [day, s] of Object.entries(storeRef.current.secrets)) if (day >= today) secrets[day] = s;
        for (const s of body.secrets) secrets[s.day] = s.secret;
        const next = { secrets, offset };
        storeRef.current = next;
        localStorage.setItem(STORE_KEY, JSON.stringify(next));
        setStore(next);
        setProblem("");
        setOnline(true);
      } catch {
        setOnline(false);
      }
    }
    void sync();
    const id = setInterval(sync, SYNC_EVERY_MS);
    const onOnline = () => void sync();
    window.addEventListener("online", onOnline);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  // Tick every second: countdown, new code each window, nightly reload.
  useEffect(() => {
    const tick = () => setNow(Date.now() + store.offset);
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [store.offset]);

  const window_ = now === null ? null : codeWindowAt(now);
  const secret = window_ === null ? undefined : store.secrets[secretDayFor(window_)];

  useEffect(() => {
    if (window_ === null || !secret) return;
    let live = true;
    makeCheckInCode(secret, window_).then((c) => live && setCode(c));
    return () => {
      live = false;
    };
  }, [window_, secret]);

  // Reload once a night (3 AM Manila) to pick up app updates, only if online.
  useEffect(() => {
    if (now === null) return;
    const manila = new Date(now + 8 * 3600 * 1000);
    if (manila.getUTCHours() === 3 && manila.getUTCMinutes() === 0 && manila.getUTCSeconds() < 2) {
      fetch("/api/health", { cache: "no-store" })
        .then((r) => r.ok && location.reload())
        .catch(() => {});
    }
  }, [now]);

  const secondsLeft =
    now === null ? CODE_WINDOW_SECONDS : CODE_WINDOW_SECONDS - (Math.floor(now / 1000) % CODE_WINDOW_SECONDS);
  const ready = code !== null && secret !== undefined;

  return (
    <>
      <div className={styles.qrBox}>
        {ready ? (
          <QrSvg text={checkInUrl(location.origin, code)} />
        ) : (
          <>
            <span>{problem ? "No code" : "Loading code..."}</span>
            <small>{problem || "Needs internet once to start"}</small>
          </>
        )}
      </div>
      <div className={styles.countdown} aria-hidden>
        <div style={{ width: `${(secondsLeft / CODE_WINDOW_SECONDS) * 100}%` }} />
      </div>
      {!online && <p className={styles.offline}>Offline: codes still work, scans send later</p>}
    </>
  );
}
