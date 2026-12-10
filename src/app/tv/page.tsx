import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getViewer } from "@/lib/auth";
import { APP_NAME } from "@/lib/config";
import { ManilaClock } from "./manila-clock";
import { TvCode } from "./tv-code";
import { TvDashboard } from "./tv-dashboard";
import styles from "./tv.module.css";

export const metadata: Metadata = { title: `${APP_NAME} · TV` };

// The gym TV: rotating check-in code (week 3) beside the live dashboard
// (week 5): welcome banner, today's count, monthly goal, top streaks and
// top visitors this week.
export default function TvPage() {
  return (
    <main className={styles.tv}>
      <Suspense
        fallback={
          <>
            <QrPanel>
              <div className={styles.qrBox} />
            </QrPanel>
            <section className={styles.side}>
              <ManilaClock className={styles.clock} />
            </section>
          </>
        }
      >
        <Tv />
      </Suspense>
    </main>
  );
}

function QrPanel({ children }: { children: React.ReactNode }) {
  return (
    <section className={styles.qrPanel}>
      {/* eslint-disable-next-line @next/next/no-img-element -- static logo */}
      <img className={styles.tvLogo} src="/brand/logo-512.png" alt={APP_NAME} />
      {children}
      <p className={styles.scanHint}>
        Open the app and tap <b>Scan to check in</b>
        <br />
        <span className={styles.scanSub}>or scan with your phone camera</span>
      </p>
    </section>
  );
}

async function Tv() {
  const viewer = await getViewer();
  const m = viewer.kind === "signed_in" ? viewer.member : null;
  const allowed = m?.status === "active" && (m.role === "display" || m.role === "staff" || m.role === "admin");
  if (allowed) {
    return (
      <>
        <QrPanel>
          <TvCode />
        </QrPanel>
        <TvDashboard clock={<ManilaClock className={styles.clock} />} />
      </>
    );
  }
  return (
    <>
      <QrPanel>
        <SignIn signedIn={viewer.kind === "signed_in"} />
      </QrPanel>
      <section className={styles.side}>
        <ManilaClock className={styles.clock} />
      </section>
    </>
  );
}

function SignIn({ signedIn }: { signedIn: boolean }) {
  return (
    <div className={styles.qrBox}>
      <span>TV not signed in</span>
      <small style={{ padding: "0 2vw", textAlign: "center" }}>
        {signedIn
          ? "This account can't show the check-in code. Sign in with the gym's TV account."
          : "Sign in once with the gym's TV account to show the check-in code."}
      </small>
      <Link className="button" href="/login" style={{ width: "auto", marginTop: "2vh" }}>
        Sign in
      </Link>
    </div>
  );
}
