"use client";

import { useState } from "react";

const FILE_NAME = "my-gym-progress.png";

/**
 * Preview of the member's share card, with Share (the phone's share sheet:
 * Facebook, Messenger, Instagram...) and Save image. Nothing is posted by the
 * app; the member picks where it goes.
 */
export function ShareCardPanel({ caption, hasName }: { caption: string; hasName: boolean }) {
  const [showName, setShowName] = useState(hasName);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const src = `/api/share-card?name=${showName ? 1 : 0}`;

  async function getImage(): Promise<Blob> {
    const res = await fetch(src, { cache: "no-store" });
    if (!res.ok) throw new Error("image");
    return res.blob();
  }

  function save(blob: Blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = FILE_NAME;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function share() {
    setBusy(true);
    setMessage(null);
    try {
      const blob = await getImage();
      const file = new File([blob], FILE_NAME, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text: caption });
        } catch (e) {
          // Closing the share sheet is not an error.
          if ((e as DOMException)?.name !== "AbortError") throw e;
        }
      } else {
        save(blob);
        setMessage({ ok: true, text: "Saved to your phone. Post it from your gallery." });
      }
    } catch {
      setMessage({ ok: false, text: "Couldn't make the image. Check your data and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    setBusy(true);
    setMessage(null);
    try {
      save(await getImage());
      setMessage({ ok: true, text: "Saved. Post it from your gallery." });
    } catch {
      setMessage({ ok: false, text: "Couldn't make the image. Check your data and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" id="share">
      <p className="eyebrow">Share your progress</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- a private, per-member PNG */}
      <img className="share-preview" src={src} alt="Your share card: streak, level and XP" />
      <label className="check" style={{ marginBottom: 12 }}>
        <input
          type="checkbox"
          checked={showName}
          disabled={!hasName}
          onChange={(e) => setShowName(e.target.checked)}
        />
        <span>
          Put my name and photo on it
          <span className="muted"> (your nickname, or first name if you have none)</span>
        </span>
      </label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="button" type="button" onClick={share} disabled={busy}>
          {busy ? "Making it..." : "Share"}
        </button>
        <button className="button button-secondary" type="button" onClick={download} disabled={busy}>
          Save image
        </button>
      </div>
      {message && <p className={message.ok ? "success" : "error"}>{message.text}</p>}
      <p className="muted small" style={{ marginBottom: 0 }}>
        Only you can see this card until you share it. It shows your streak, level and XP, never
        your full name or your check-in days.
      </p>
    </div>
  );
}
