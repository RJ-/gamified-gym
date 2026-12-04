"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { outcomeMessage } from "@/lib/checkin/outcome";
import { flushPending, savePending, sendScan, type SendResult } from "@/lib/checkin/queue";
import { QrScanner } from "./qr-scanner";

type Tone = "good" | "bad" | "saved";
interface Shown {
  title: string;
  body: string;
  tone: Tone;
  signIn?: boolean;
}

function describe(result: SendResult): Shown {
  if (result.ok) {
    const m = outcomeMessage(result.outcome);
    return { title: m.title, body: m.body, tone: m.good ? "good" : "bad" };
  }
  switch (result.reason) {
    case "offline":
      return {
        title: "Saved! No connection right now",
        body: "Your check-in sends by itself when you're back online. It still counts for today.",
        tone: "saved",
      };
    case "signed_out":
      return {
        title: "Saved. Sign in to finish",
        body: "Your scan is kept on this phone. It sends after you sign in.",
        tone: "saved",
        signIn: true,
      };
    case "not_joined":
      return { title: "Finish joining first", body: "Your scan is kept. Fill in the Join form.", tone: "saved" };
    default:
      return {
        title: "Saved. We'll try again",
        body: "The server didn't answer. Your scan is kept and sends later.",
        tone: "saved",
      };
  }
}

/**
 * Scan to check in, plus sending any scans saved while offline.
 * `codeFromLink` is set on /c, when the phone's camera app opened our link.
 */
export function CheckIn({ codeFromLink, showButton = true }: { codeFromLink?: string; showButton?: boolean }) {
  const router = useRouter();
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);

  const afterSend = useCallback(
    (result: SendResult) => {
      setShown(describe(result));
      if (result.ok) router.refresh();
    },
    [router],
  );

  const submit = useCallback(
    async (code: string) => {
      setScanning(false);
      setBusy(true);
      setShown(null);
      if ("vibrate" in navigator) navigator.vibrate?.(60);
      const result = await sendScan(savePending(code));
      setBusy(false);
      afterSend(result);
    },
    [afterSend],
  );

  // Send scans saved earlier (offline, or before signing in).
  const flush = useCallback(async () => {
    const results = await flushPending();
    const sent = results.filter((r) => r.result.ok);
    if (sent.length > 0) {
      const last = describe(sent[sent.length - 1].result);
      setShown((cur) =>
        cur ?? {
          ...last,
          title: sent.length === 1 ? `Saved scan sent: ${last.title}` : `${sent.length} saved scans sent`,
        },
      );
      router.refresh();
    }
  }, [router]);

  useEffect(() => {
    // Defer so state updates land after the first paint.
    const id = setTimeout(() => {
      if (codeFromLink) void submit(codeFromLink);
      else void flush();
    }, 0);
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    return () => {
      clearTimeout(id);
      window.removeEventListener("online", onOnline);
    };
  }, [codeFromLink, flush, submit]);

  return (
    <div style={{ marginBottom: 12 }}>
      {shown && (
        <div className={`card result result-${shown.tone}`} role="status">
          <strong>{shown.title}</strong>
          <p className="small" style={{ margin: "4px 0 0" }}>
            {shown.body}
          </p>
          {shown.signIn && (
            <Link className="button" href="/login" style={{ marginTop: 12 }}>
              Sign in
            </Link>
          )}
        </div>
      )}
      {busy && <div className="card muted">Checking in...</div>}
      {scanning ? (
        <div className="card">
          <QrScanner onCode={submit} onCancel={() => setScanning(false)} />
        </div>
      ) : (
        showButton && (
          <button className="button" disabled={busy} onClick={() => setScanning(true)}>
            Scan to check in
          </button>
        )
      )}
    </div>
  );
}
