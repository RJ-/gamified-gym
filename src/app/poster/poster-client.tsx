"use client";

import { useSyncExternalStore } from "react";
import { QrSvg } from "@/components/qr-svg";
import styles from "./poster.module.css";

const noop = () => () => {};

/** The app's address, from wherever this page is open. */
function useOrigin(): string | null {
  return useSyncExternalStore(
    noop,
    () => location.origin,
    () => null,
  );
}

export function PosterQr() {
  const origin = useOrigin();
  // A Vercel preview address would stop working after the PR closes.
  const isPreview = !!origin && /-git-|localhost|127\.0\.0\.1/.test(origin);
  return (
    <div className={styles.qrBlock}>
      <div className={styles.qr}>{origin && <QrSvg text={`${origin}/`} label="QR code that opens the app" />}</div>
      <p className={styles.url}>{origin?.replace(/^https?:\/\//, "")}</p>
      {isPreview && (
        <p className={`${styles.warning} ${styles.noPrint}`}>
          This is a preview address. Print the poster from the main site instead, or the QR will stop working.
        </p>
      )}
    </div>
  );
}

export function PrintButton() {
  return (
    <button className={`button ${styles.noPrint}`} style={{ width: "auto" }} onClick={() => window.print()}>
      Print poster (A4)
    </button>
  );
}
