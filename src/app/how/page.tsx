import type { Metadata } from "next";
import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { Brand } from "@/components/brand";
import {
  DEFAULT_WEEKLY_TARGET,
  XP_PER_CHECK_IN,
  XP_PER_LEVEL,
  XP_WEEKLY_TARGET_BONUS,
} from "@/lib/rules";

export const metadata: Metadata = { title: `${APP_NAME} · How it works` };

// Numbers come from src/lib/rules, so this page can't drift from the real rules.
export default function HowItWorks() {
  return (
    <main className="page prose">
      <Brand />
      <h1>How it works</h1>

      <h2>1. Scan every visit</h2>
      <p>
        Open the app and tap <b>Scan to check in</b>, then point your phone at the QR code on the gym TV. Your phone
        camera works too. No data? The scan is saved and sends itself later.
      </p>
      <p className="muted small">One visit counts per day. Scanning twice is fine, it just won&apos;t count twice.</p>

      <h2>2. Hit your weekly target</h2>
      <p>
        Your target is <b>{DEFAULT_WEEKLY_TARGET} visits a week</b>, Monday to Sunday. The app shows how many you
        have left.
      </p>

      <h2>3. Grow your streak</h2>
      <p>
        Your streak is how many weeks <b>in a row</b> you hit your target. Miss a week and it starts again. Weeks the
        gym is closed (Holy Week, Christmas) don&apos;t count against you, and neither does your first week.
      </p>

      <h2>4. Earn XP, level up</h2>
      <ul>
        <li>
          <b>+{XP_PER_CHECK_IN} XP</b> for each day you check in
        </li>
        <li>
          <b>+{XP_WEEKLY_TARGET_BONUS} XP</b> bonus every week you hit your target (added Monday morning)
        </li>
        <li>A new level every {XP_PER_LEVEL} XP</li>
      </ul>
      <p className="muted small">XP and levels are for bragging rights. There are no prizes (for now).</p>

      <h2>5. Be on the TV (optional)</h2>
      <p>
        Turn on <b>Show me on the TV</b> in your <Link href="/profile">profile</Link> and your nickname shows when you
        check in, and on the top streaks list. It&apos;s off unless you turn it on.
      </p>

      <h2>6. Founding members and sharing</h2>
      <p>
        Everyone who joins during the soft launch gets a permanent <b>★ Founding member</b> badge on
        their profile and next to their nickname on the TV. Want to brag? Open your{" "}
        <Link href="/profile">profile</Link> and tap <b>Share</b> to post a picture of your streak and
        level to Facebook, Messenger or Instagram.
      </p>

      <h2>Tips</h2>
      <ul>
        <li>
          Add the app to your home screen: in Chrome tap <b>⋮ &gt; Add to Home screen</b>; on iPhone Safari tap{" "}
          <b>Share &gt; Add to Home Screen</b>.
        </li>
        <li>Scan didn&apos;t work? Tell the front desk, and staff can check you in by name.</li>
      </ul>

      <nav className="nav">
        <Link href="/">Back to the app</Link>
        <Link href="/privacy">Privacy</Link>
      </nav>
    </main>
  );
}
