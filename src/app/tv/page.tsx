import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getViewer } from "@/lib/auth";
import { APP_NAME } from "@/lib/config";
import { ManilaClock } from "./manila-clock";
import { TvCode } from "./tv-code";
import styles from "./tv.module.css";

export const metadata: Metadata = { title: `${APP_NAME} · TV` };

// The gym TV: rotating check-in code (week 3). The live welcome banner,
// counts and top streaks arrive in week 5.
export default function TvPage() {
  return (
    <main className={styles.tv}>
      <section className={styles.qrPanel}>
        <Suspense fallback={<div className={styles.qrBox} />}>
          <CodeOrSignIn />
        </Suspense>
        <p className={styles.scanHint}>
          Open the app and tap <b>Scan to check in</b>
          <br />
          <span className={styles.scanSub}>or scan with your phone camera</span>
        </p>
      </section>

      <section className={styles.side}>
        <ManilaClock className={styles.clock} />
        <div className={styles.panel}>
          <p className={styles.label}>Today</p>
          <p className={styles.big}>0</p>
          <p className={styles.label}>check-ins</p>
        </div>
        <div className={styles.panel}>
          <p className={styles.label}>Monthly visits goal</p>
          <div className="bar" style={{ height: 18 }}>
            <div style={{ width: "0%" }} />
          </div>
        </div>
        <div className={styles.panel}>
          <p className={styles.label}>Top streaks</p>
          <p className="muted">Shown here from week 5 (opted-in members only)</p>
        </div>
      </section>
    </main>
  );
}

async function CodeOrSignIn() {
  const viewer = await getViewer();
  const m = viewer.kind === "signed_in" ? viewer.member : null;
  const allowed = m?.status === "active" && (m.role === "display" || m.role === "staff" || m.role === "admin");
  if (allowed) return <TvCode />;

  return (
    <div className={styles.qrBox}>
      <span>TV not signed in</span>
      <small style={{ padding: "0 2vw", textAlign: "center" }}>
        {viewer.kind === "signed_in"
          ? "This account can't show the check-in code. Sign in with the gym's TV account."
          : "Sign in once with the gym's TV account to show the check-in code."}
      </small>
      <Link className="button" href="/login" style={{ width: "auto", marginTop: "2vh" }}>
        Sign in
      </Link>
    </div>
  );
}
