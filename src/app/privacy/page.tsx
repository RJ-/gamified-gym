import type { Metadata } from "next";
import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";
import { Brand } from "@/components/brand";

export const metadata: Metadata = { title: `${APP_NAME} · Privacy notice` };

// Plain-language notice under the Philippine Data Privacy Act (RA 10173).
// If you change what it says, bump PRIVACY_NOTICE_VERSION in src/lib/privacy.ts.
export default function PrivacyPage() {
  return (
    <main className="page prose">
      <Brand />
      <h1>Privacy notice</h1>
      <p className="muted small">Version {PRIVACY_NOTICE_VERSION}</p>

      <h2>What we collect</h2>
      <ul>
        <li>Your Google account email address (to sign you in). From Google we only get your email, name and profile picture link, never your password or contacts.</li>
        <li>Your full name, so staff can match you with the gym logbook.</li>
        <li>An optional nickname, and whether you want it shown on the gym TV.</li>
        <li>
          An optional profile photo, if you add one. Your phone shrinks it to a small square
          before it is sent. You can change or remove it any time.
        </li>
        <li>Your check-ins (date and time) and the XP, streak and level worked out from them.</li>
      </ul>
      <p>
        We don&apos;t collect your phone number, location, other photos or payment details. Your
        Google profile picture is only shown to you, on your own screens, until you add a photo.
      </p>

      <h2>Why</h2>
      <p>
        Only to run this app: sign you in, record your gym visits, and show your streak, XP and
        level. There are no ads, no tracking tools, and we never sell or share your data.
      </p>

      <h2>Who can see it</h2>
      <ul>
        <li>You can see your own data.</li>
        <li>
          Gym staff can see members&apos; names, photos and check-ins to approve accounts and fix
          mistakes.
        </li>
        <li>
          Other members see nothing about you, unless you turn on &quot;Show me on the TV&quot;. Then
          your nickname (never your full name) and your photo, if you added one, can appear on the
          gym TV.
        </li>
        <li>
          The share card on your profile is made only for you. Nobody else sees it unless you share
          it yourself. It shows your streak, level and XP, and your nickname or first name and photo
          only if you leave that on.
        </li>
      </ul>

      <h2>Where it is kept</h2>
      <p>
        On Supabase (database and sign-in) and Vercel (website hosting). Both
        protect data in transit with encryption.
      </p>

      <h2>Your rights</h2>
      <p>
        You can see and change your nickname, photo and TV setting on your{" "}
        <Link href="/profile">profile</Link>, and delete your account there at any time. Deleting
        removes your profile, photo, check-ins, streak and XP from the app right away. A copy stays in
        the gym&apos;s encrypted weekly backups for up to 90 days, then is gone for good. For anything else, including a copy of your data or a
        complaint, talk to the gym owner at the front desk. You can also contact the National
        Privacy Commission (privacy.gov.ph).
      </p>

      <h2>How long</h2>
      <p>
        Until you delete your account, or the gym stops using this app. Encrypted backups are kept
        for 90 days, and so is the record of a scan that didn&apos;t work (who and when, so staff can
        fix the TV code).
      </p>

      <nav className="nav">
        <Link href="/">Home</Link>
      </nav>
    </main>
  );
}
