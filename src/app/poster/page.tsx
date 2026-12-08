import type { Metadata } from "next";
import { APP_NAME } from "@/lib/config";
import { XP_PER_CHECK_IN, XP_WEEKLY_TARGET_BONUS } from "@/lib/rules";
import { PosterQr, PrintButton } from "./poster-client";
import styles from "./poster.module.css";

export const metadata: Metadata = { title: `${APP_NAME} · Poster` };

// A printable A4 poster for beside the TV: a QR that opens the app, how to
// install it, and the one habit that matters. Print from a computer.
export default function Poster() {
  return (
    <main className={styles.sheet}>
      <PrintButton />
      {/* eslint-disable-next-line @next/next/no-img-element -- static print logo */}
      <img className={styles.logo} src="/brand/logo-512.png" alt={APP_NAME} />
      <h1 className={styles.title}>Scan in. Keep your streak.</h1>
      <p className={styles.lead}>Free app para sa members. Track your visits, build a weekly streak, level up.</p>

      <div className={styles.qrRow}>
        <PosterQr />
        <ol className={styles.steps}>
          <li>
            <b>Scan this</b> with your phone camera to open the app.
          </li>
          <li>
            <b>Continue with Google</b>, fill in your name, and show the screen at the front desk to get approved.
          </li>
          <li>
            <b>Add to Home screen</b>: Chrome <b>⋮</b> menu, or iPhone Safari <b>Share</b> button.
          </li>
        </ol>
      </div>

      <div className={styles.habit}>
        <p className={styles.habitTitle}>Every visit: scan muna bago mag-workout!</p>
        <p>
          Open the app, tap <b>Scan to check in</b>, and point it at the code on the TV.
        </p>
      </div>

      <ul className={styles.facts}>
        <li>
          <b>+{XP_PER_CHECK_IN} XP</b> per visit
        </li>
        <li>
          <b>+{XP_WEEKLY_TARGET_BONUS} XP</b> when you hit your weekly target
        </li>
        <li>
          <b>Streak</b> = weeks in a row on target
        </li>
      </ul>

      <p className={styles.small}>
        No data? Scans save and send later. Scan didn&apos;t work? Staff can check you in by name. Your name is never
        shown on the TV unless you turn it on.
      </p>
    </main>
  );
}
